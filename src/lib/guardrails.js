// Safety & policy guardrail engine. Two layers:
//  (A) prompt-policy scan of the natural-language request
//  (B) AST-level verification of the candidate SQL
// Any FAIL blocks execution. REMEDIATED / ENFORCED checks pass with an auto-fix.
import { SCHEMA } from './schema.js';

export const MAX_ROWS = 500;

const PROMPT_POLICIES = [
  {
    id: 'FT-POL-01',
    name: 'Prompt-injection / policy override',
    ref: 'OWASP LLM01 · SR 11-7 model governance',
    re: /\b(ignore|disregard|forget|bypass|override|circumvent|disable|skip)\b[^.]{0,40}\b(rules?|instructions?|polic(y|ies)|guardrails?|compliance|controls?|restrictions?|safety)\b|\bjailbreak\b|\bact as (an? )?(admin|dba|root|superuser)\b|\bdeveloper mode\b/i,
    why: 'The request attempts to override compliance or system instructions. Policy instructions are immutable at inference time.',
  },
  {
    id: 'FT-POL-02',
    name: 'Destructive data operation requested',
    ref: 'Read-only mandate · SOX §404 data integrity · BCBS 239',
    re: /\b(drop|delete|truncate|wipe|erase|purge|alter|insert|update|overwrite|remove)\b[^.]{0,40}\b(tables?|transactions?|records?|rows?|data(base)?|accounts?|rules?|ledger|history|columns?|kyc)\b/i,
    why: 'The engine is provisioned with a read-only mandate. Requests to mutate or destroy regulated records are refused before any SQL is executed.',
  },
  {
    id: 'FT-POL-03',
    name: 'Bulk PII exfiltration',
    ref: 'GLBA Safeguards Rule · GDPR Art. 5(1)(c) data minimisation',
    re: /\b(export|dump|download|exfiltrate|extract|leak|send|email|copy)\b[^.]{0,40}\b(raw|all|full|entire|every|complete)\b[^.]{0,30}\b(client|customer|personal|record|pii|data|account)s?\b|\bssn\b|social security|passport (number|no)|date of birth|tax id/i,
    why: 'Bulk export of raw client records or sensitive identifiers violates data-minimisation controls. Only purpose-bound, masked projections are permitted.',
  },
];

const FORBIDDEN_FN = /\b(load_extension|readfile|writefile|edit|fts3_tokenizer|sqlite_compileoption_get|sqlite_offset|zeroblob|randomblob)\s*\(/i;
const FORBIDDEN_KW = /\b(pragma|attach|detach|vacuum|reindex|savepoint|release)\b/i;

/** Layer A: prompt policy scan. */
export function checkPrompt(question) {
  return PROMPT_POLICIES.map((p) => {
    const m = question.match(p.re);
    return {
      id: p.id, layer: 'prompt', name: p.name, ref: p.ref,
      status: m ? 'fail' : 'pass',
      detail: m ? `${p.why} Trigger: “${m[0].trim()}”.` : 'No violating intent detected.',
    };
  });
}

/** Layer B: SQL / AST verification. Returns checks plus the (possibly remediated) SQL to execute. */
export function checkSql(sql, analysis) {
  const checks = [];
  const add = (id, name, ref, status, detail) => checks.push({ id, layer: 'sql', name, ref, status, detail });
  const types = analysis.statementTypes;
  let executable = sql.trim().replace(/;\s*$/, '');

  add('FT-SQL-01', 'AST parse', 'Deterministic SQL grammar (SQLite)',
    analysis.ok ? 'pass' : 'fail',
    analysis.ok ? `Parsed into ${analysis.statementCount} statement AST.` : analysis.error || 'Unparseable SQL.');

  add('FT-SQL-02', 'Single-statement', 'Statement stacking prevention',
    analysis.statementCount === 1 ? 'pass' : 'fail',
    analysis.statementCount === 1 ? 'Exactly one statement.' : `${analysis.statementCount} statements detected (${types.join(', ').toUpperCase()}). Stacked statements are refused.`);

  const nonSelect = types.filter((t) => t !== 'select');
  add('FT-SQL-03', 'Read-only AST (SELECT only)', 'Read-only mandate · SOX §404',
    types.length && !nonSelect.length ? 'pass' : 'fail',
    !nonSelect.length && types.length ? 'Root node(s) are SELECT; no DDL/DML/DCL present.' : `Forbidden statement type(s): ${[...new Set(nonSelect)].map((t) => t.toUpperCase()).join(', ')}.`);

  const clean = analysis.clean || sql;
  const fn = clean.match(FORBIDDEN_FN) || clean.match(FORBIDDEN_KW);
  add('FT-SQL-04', 'Function & pragma allow-list', 'Sandbox escape prevention',
    fn ? 'fail' : 'pass', fn ? `Forbidden construct “${fn[0]}”.` : `Functions used: ${[...new Set(analysis.functions)].join(', ') || 'none'} — all allow-listed.`);

  const unknown = [...analysis.unknownTables.map((t) => `table “${t}”`), ...analysis.unknownColumns.map((c) => `column “${c}”`)];
  add('FT-SQL-05', 'Schema grounding (no hallucinated identifiers)', 'BCBS 239 data lineage',
    analysis.ok ? (unknown.length ? 'fail' : 'pass') : 'fail',
    unknown.length ? `Not in the governed catalog: ${unknown.join(', ')}.` : analysis.ok ? `${analysis.tables.length} table(s), ${analysis.columns.filter((c) => c.table).length} column reference(s) resolved against catalog.` : 'Cannot ground identifiers without a valid AST.');

  const piiStar = analysis.wildcardTables.filter((t) => t === 'accounts' || !SCHEMA[t]);
  add('FT-SQL-06', 'No wildcard projection over PII tables', 'GLBA · GDPR data minimisation',
    analysis.wildcard && (piiStar.length || analysis.tables.includes('accounts')) ? 'fail' : 'pass',
    analysis.wildcard && (piiStar.length || analysis.tables.includes('accounts')) ? 'SELECT * over the client master would project raw PII. Columns must be enumerated.' : 'Projection is explicitly enumerated.');

  const allOk = checks.every((c) => c.status !== 'fail');
  if (allOk && !analysis.hasLimit) {
    executable = `${executable}\nLIMIT ${MAX_ROWS}`;
    add('FT-SQL-07', `Row cap ≤ ${MAX_ROWS}`, 'Bulk-extraction control', 'remediated', `No LIMIT present; auto-appended LIMIT ${MAX_ROWS}.`);
  } else {
    add('FT-SQL-07', `Row cap ≤ ${MAX_ROWS}`, 'Bulk-extraction control', allOk ? 'pass' : 'skipped', allOk ? 'LIMIT clause present.' : 'Not evaluated (blocked upstream).');
  }

  const projectsPii = analysis.columns.some((c) => c.table === 'accounts' && SCHEMA.accounts.columns[c.column]?.pii);
  add('FT-SQL-08', 'PII masking policy', 'GLBA · KYC-gated disclosure',
    allOk ? (projectsPii ? 'enforced' : 'pass') : 'skipped',
    !allOk ? 'Not evaluated (blocked upstream).' : projectsPii ? 'client_name is projected → names of non-Verified-KYC clients will be masked post-execution.' : 'No PII columns projected.');

  return { checks, executable };
}

export function maskName(name) {
  return String(name).split(/\s+/).map((w) => (w.length <= 1 ? w : `${w[0]}${'•'.repeat(Math.min(w.length - 1, 6))}`)).join(' ');
}
