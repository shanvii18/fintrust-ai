// The 4-step verifiable Text-to-SQL pipeline.
import { linkEntities, generateSQL } from './parser.js';
import { analyzeSql } from './sqlast.js';
import { checkPrompt, checkSql, maskName } from './guardrails.js';
import { runQuery } from './db.js';
import { joinIntegrity, scoreTrust } from './trust.js';
import { SCHEMA, RELATIONS } from './schema.js';
import { resolveModel } from './models.js';

export const ENGINE_VERSION = 'fintrust-engine/1.0.0';
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

function bindCitations(columns, rows) {
  const idx = (n) => columns.indexOf(n);
  const keyCols = [
    ['txn_id', 'transactions'], ['account_id', 'accounts'], ['rule_id', 'compliance_rules'], ['aml_rule_id', 'compliance_rules'],
  ].filter(([c]) => idx(c) >= 0);
  const evi = idx('evidence_ids');
  return rows.map((r) => {
    const cites = [];
    keyCols.forEach(([c, table]) => { if (r[idx(c)] != null) cites.push({ table, id: String(r[idx(c)]) }); });
    if (evi >= 0 && r[evi]) {
      String(r[evi]).split(',').forEach((id) => {
        const t = id.startsWith('TXN-') ? 'transactions' : id.startsWith('ACC-') ? 'accounts' : 'compliance_rules';
        if (!cites.some((x) => x.id === id)) cites.push({ table: t, id });
      });
    }
    return cites;
  });
}

function applyMasking(ctx, columns, rows) {
  const ni = columns.indexOf('client_name');
  if (ni < 0) return { rows, masked: 0 };
  const ai = columns.indexOf('account_id');
  let masked = 0;
  const out = rows.map((r) => {
    const kyc = ai >= 0 ? ctx.kycById[r[ai]] : ctx.kycByName[r[ni]];
    if (kyc !== 'Verified' && r[ni] != null) { masked++; const c = [...r]; c[ni] = maskName(r[ni]); return c; }
    return r;
  });
  return { rows: out, masked };
}

function lineage(analysis, linking, ruleIds, sql) {
  const tables = analysis.tables.filter((t) => SCHEMA[t]);
  const columns = [...new Map(analysis.columns.filter((c) => c.table).map((c) => [`${c.table}.${c.column}`, c])).values()]
    .map((c) => ({ id: `${c.table}.${c.column}`, table: c.table, column: c.column, pii: Boolean(SCHEMA[c.table].columns[c.column]?.pii), desc: SCHEMA[c.table].columns[c.column]?.desc }));
  const values = linking.entities.filter((e) => ['value', 'time', 'threshold', 'concept', 'dimension', 'measure'].includes(e.kind));
  const literalRules = [...(sql.match(/'(AML|MIF|BAS)-\d{3}'/g) || [])].map((x) => x.replace(/'/g, ''));
  const rules = [...new Set([...literalRules, ...ruleIds])];
  const relations = RELATIONS.filter((r) => tables.includes(r.from.split('.')[0]) && tables.includes(r.to.split('.')[0]));
  return { tables, columns, values, rules, relations, unknown: [...analysis.unknownTables, ...analysis.unknownColumns] };
}

/**
 * Run the full pipeline. ctx = { db, kycById, kycByName, rulesById }.
 * opts = { question, mode: 'deterministic' | 'llm', apiKey, model, sqlOverride }
 */
export async function runPipeline(ctx, { question, mode = 'deterministic', apiKey, model, sqlOverride }) {
  const trace = { id: `run-${Date.now().toString(36)}`, question, mode, model: null, startedAt: new Date().toISOString(), steps: [], notices: [] };

  // STEP 1 — intent & entity linking (knowledge-graph schema mapping)
  let t0 = now();
  const linking = linkEntities(question);
  const plan = generateSQL(question, linking);
  trace.steps.push({
    key: 'link', title: 'Intent & Entity Linking', subtitle: 'Knowledge-graph schema mapping', status: 'done', ms: now() - t0,
    detail: { intent: plan.intent, intentLabel: plan.label, confidence: plan.confidence, entities: linking.entities },
  });

  // STEP 2 — read-only SQL generation (AST-validated)
  t0 = now();
  let sql = plan.sql;
  let generator = 'Deterministic KG-template compiler';
  let rationale = plan.notes?.join(' ') || '';
  let confidence = plan.confidence;
  if (sqlOverride) {
    sql = sqlOverride; generator = 'Analyst-edited SQL (re-verified)'; confidence = Math.min(confidence, 0.8);
  } else if (mode === 'llm' && apiKey) {
    try {
      const { llmGenerateSQL } = await import('./llm.js');
      const llmModel = resolveModel(model);
      const out = await llmGenerateSQL({ apiKey, question, model: llmModel });
      sql = out.sql; rationale = out.rationale; generator = `Claude (${llmModel}) → same guardrails`; trace.model = llmModel;
      confidence = Math.max(0.5, Math.min(0.97, plan.confidence));
      if (out.compliance_rules?.length) plan.ruleIds = [...new Set([...plan.ruleIds, ...out.compliance_rules])];
    } catch (e) {
      trace.notices.push(`LLM unavailable (${e.message}). Fell back to the deterministic compiler.`);
    }
  }
  const analysis = analyzeSql(sql);
  trace.steps.push({
    key: 'generate', title: 'Read-only SQL Generation', subtitle: 'AST-validated', status: analysis.ok ? 'done' : 'failed', ms: now() - t0,
    detail: {
      generator, rationale, statementTypes: analysis.statementTypes, tables: analysis.tables, joins: analysis.joins,
      functions: [...new Set(analysis.functions)], parseError: analysis.error,
    },
  });

  // STEP 3 — safety & policy guardrails
  t0 = now();
  const promptChecks = sqlOverride ? [] : checkPrompt(question);
  const { checks: sqlChecks, executable } = checkSql(sql, analysis);
  const checks = [...promptChecks, ...sqlChecks];
  const blockers = checks.filter((c) => c.status === 'fail');
  const blocked = blockers.length > 0;
  trace.steps.push({ key: 'guard', title: 'Safety & Policy Guardrail Check', subtitle: `${checks.length} policies evaluated`, status: blocked ? 'blocked' : 'done', ms: now() - t0, detail: { checks, blockers } });

  // STEP 4 — deterministic execution & citation binding
  t0 = now();
  let result = null; let citations = []; let edges = []; let masked = 0; let execError = null;
  if (!blocked) {
    try {
      const raw = runQuery(ctx.db, executable);
      const m = applyMasking(ctx, raw.columns, raw.rows);
      masked = m.masked;
      result = { columns: raw.columns, rows: m.rows };
      citations = bindCitations(raw.columns, raw.rows);
      edges = joinIntegrity(ctx.db, analysis.joins);
    } catch (e) {
      execError = String(e.message || e);
    }
  }
  const execMs = now() - t0;
  trace.steps.push({
    key: 'execute', title: 'Deterministic Execution & Citation Binding', subtitle: 'In-browser SQLite (WASM)',
    status: blocked ? 'skipped' : execError ? 'failed' : 'done', ms: execMs,
    detail: blocked ? { reason: 'Execution withheld by guardrail engine.' } : execError ? { error: execError } : {
      rows: result.rows.length, masked, citations: citations.reduce((n, c) => n + c.length, 0), edges,
    },
  });

  const trust = scoreTrust({ analysis, checks, blocked: blocked || Boolean(execError), confidence, edges, result, citations });
  const rules = lineage(analysis, linking, plan.ruleIds, sql).rules.map((id) => ctx.rulesById[id]).filter(Boolean);

  return {
    ...trace,
    plan: { intent: plan.intent, label: plan.label, confidence, highlight: plan.highlight },
    sql: { candidate: sql, executed: blocked ? null : executable, generator, rationale },
    analysis: { ok: analysis.ok, statementTypes: analysis.statementTypes, tables: analysis.tables, joins: analysis.joins, unknownTables: analysis.unknownTables, unknownColumns: analysis.unknownColumns, hasLimit: analysis.hasLimit },
    guardrails: { checks, blockers, blocked },
    result, citations, masked, execError, execMs,
    lineage: lineage(analysis, linking, plan.ruleIds, sql),
    rules, trust,
  };
}

async function sha256(text) {
  const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function buildAuditRecord(run) {
  const resultDigest = run.result ? await sha256(JSON.stringify(run.result.rows)) : null;
  const record = {
    schema: 'fintrust.audit/v1',
    engine: ENGINE_VERSION,
    run_id: run.id,
    generated_at: new Date().toISOString(),
    executed_at: run.startedAt,
    mode: run.mode,
    model: run.model,
    request: { question: run.question },
    step1_entity_linking: { intent: run.plan.intent, label: run.plan.label, confidence: run.plan.confidence, entities: run.steps[0].detail.entities },
    step2_sql: { generator: run.sql.generator, candidate_sql: run.sql.candidate, executed_sql: run.sql.executed, sql_sha256: await sha256(run.sql.candidate), ast: run.analysis },
    step3_guardrails: { blocked: run.guardrails.blocked, checks: run.guardrails.checks },
    step4_execution: run.result ? {
      row_count: run.result.rows.length, columns: run.result.columns, pii_cells_masked: run.masked, duration_ms: +run.execMs.toFixed(2),
      result_sha256: resultDigest, join_integrity: run.steps[3].detail.edges,
      citations: run.citations.map((c, i) => ({ row: i, sources: c })),
    } : { executed: false, reason: run.execError || 'Blocked by guardrails' },
    lineage: run.lineage,
    compliance_rules: run.rules,
    trust: run.trust,
    notices: run.notices,
  };
  record.record_sha256 = await sha256(JSON.stringify(record));
  return record;
}
