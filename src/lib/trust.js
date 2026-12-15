// Deterministic Trust & Audit Score. Every component is computed from
// verifiable artefacts (AST, catalog, database state, result rows): no model self-rating.
import { SCHEMA } from './schema.js';
import { runQuery } from './db.js';

export const TRUST_WEIGHTS = [
  { key: 'grounding', label: 'Schema grounding', weight: 30, hint: 'Share of table/column references that resolve to the governed catalog.' },
  { key: 'readonly', label: 'Read-only AST verification', weight: 25, hint: 'Single SELECT root, no DDL/DML, allow-listed functions only.' },
  { key: 'integrity', label: 'Zero-null join integrity', weight: 20, hint: 'Orphaned/NULL foreign keys on every equi-join + NULL cells in the result.' },
  { key: 'provenance', label: 'Row-level provenance', weight: 15, hint: 'Share of result rows bound to at least one source primary key.' },
  { key: 'intent', label: 'Intent-linking confidence', weight: 10, hint: 'Confidence of the NL → knowledge-graph mapping.' },
];

export function joinIntegrity(db, joins) {
  const edges = [];
  const seen = new Set();
  for (const j of joins) {
    const [lt, lc] = j.left.split('.');
    const [rt, rc] = j.right.split('.');
    if (lt === rt) { edges.push({ ...j, kind: 'self-join', orphans: 0, nulls: 0, total: 0 }); continue; }
    // The referencing side is the one whose column is not its table's primary key.
    const [ft, fc, pt, pc] = SCHEMA[lt].primaryKey === lc ? [rt, rc, lt, lc] : [lt, lc, rt, rc];
    const key = `${ft}.${fc}->${pt}.${pc}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const { rows } = runQuery(db, `SELECT COUNT(*), SUM(CASE WHEN p.${pc} IS NULL THEN 1 ELSE 0 END), SUM(CASE WHEN f.${fc} IS NULL THEN 1 ELSE 0 END) FROM ${ft} f LEFT JOIN ${pt} p ON f.${fc} = p.${pc}`);
    const [total, orphans, nulls] = rows[0].map((v) => Number(v || 0));
    edges.push({ left: `${ft}.${fc}`, right: `${pt}.${pc}`, kind: 'foreign-key', total, orphans, nulls });
  }
  return edges;
}

export function scoreTrust({ analysis, checks, blocked, confidence, edges, result, citations }) {
  const comp = {};
  const resolved = analysis.ok ? analysis.columns.filter((c) => c.table || c.alias).length + analysis.tables.filter((t) => SCHEMA[t]).length : 0;
  const unknown = analysis.unknownColumns.length + analysis.unknownTables.length;
  comp.grounding = analysis.ok && resolved + unknown > 0 ? resolved / (resolved + unknown) : 0;
  comp.grounding_detail = analysis.ok ? `${resolved} resolved · ${unknown} unresolved` : 'no AST';

  const ro = checks.filter((c) => ['FT-SQL-01', 'FT-SQL-02', 'FT-SQL-03', 'FT-SQL-04'].includes(c.id));
  comp.readonly = ro.length && ro.every((c) => c.status === 'pass') ? 1 : 0;
  comp.readonly_detail = comp.readonly ? 'SELECT-only AST verified' : 'AST violates read-only mandate';

  if (blocked || !result) {
    comp.integrity = 0; comp.integrity_detail = 'not executed';
    comp.provenance = 0; comp.provenance_detail = 'not executed';
  } else {
    const totals = edges.reduce((a, e) => ({ t: a.t + e.total, bad: a.bad + e.orphans + e.nulls }), { t: 0, bad: 0 });
    const orphanRate = totals.t ? totals.bad / totals.t : 0;
    const cells = result.rows.length * result.columns.length;
    const nullCells = result.rows.reduce((n, r) => n + r.filter((v) => v === null || v === undefined).length, 0);
    const nullRate = cells ? nullCells / cells : 0;
    comp.integrity = 0.7 * (1 - orphanRate) + 0.3 * (1 - nullRate);
    comp.integrity_detail = `${edges.filter((e) => e.kind === 'foreign-key').length} FK join(s), ${totals.bad} orphan/NULL keys · ${nullCells} NULL result cells`;
    const withCite = citations.filter((c) => c.length > 0).length;
    comp.provenance = result.rows.length ? withCite / result.rows.length : 1;
    comp.provenance_detail = result.rows.length ? `${withCite}/${result.rows.length} rows bound to source keys` : 'empty result (vacuous)';
  }
  comp.intent = confidence ?? 0;
  comp.intent_detail = `${Math.round((confidence ?? 0) * 100)}% linking confidence`;

  const components = TRUST_WEIGHTS.map((w) => ({ ...w, value: comp[w.key], points: +(w.weight * comp[w.key]).toFixed(1), detail: comp[`${w.key}_detail`] }));
  const raw = components.reduce((s, c) => s + c.points, 0);
  // Caps: a blocked run can never certify; an ambiguous request can never be "audit-ready".
  const ambiguous = !blocked && (confidence ?? 0) < 0.6;
  const score = blocked ? Math.min(35, raw) : ambiguous ? Math.min(74, raw) : raw;
  const rounded = Math.round(score);
  const grade = blocked ? 'Blocked — not certified' : ambiguous ? 'Ambiguous intent — analyst review' : rounded >= 90 ? 'Audit-ready' : rounded >= 75 ? 'Review recommended' : 'Not certified';
  return { score: rounded, grade, components, caps: { blocked, ambiguous } };
}
