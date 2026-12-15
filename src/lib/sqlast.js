// AST-level SQL analysis using node-sql-parser (SQLite grammar).
import pkg from 'node-sql-parser/build/sqlite.js';
import { SCHEMA, TABLES } from './schema.js';

const { Parser } = pkg;
const parser = new Parser();
const OPT = { database: 'sqlite' };

export function stripComments(sql) {
  return sql
    .split('\n')
    .map((line) => {
      // Remove "--" comments that are outside string literals.
      let inStr = false;
      for (let i = 0; i < line.length; i++) {
        if (line[i] === "'") inStr = !inStr;
        if (!inStr && line[i] === '-' && line[i + 1] === '-') return line.slice(0, i);
      }
      return line;
    })
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .trim();
}

function colName(c) {
  if (typeof c === 'string') return c;
  if (c && typeof c === 'object') return c.expr?.value ?? c.value ?? String(c);
  return String(c);
}

function walk(node, visit) {
  if (Array.isArray(node)) { node.forEach((n) => walk(n, visit)); return; }
  if (!node || typeof node !== 'object') return;
  visit(node);
  for (const v of Object.values(node)) if (v && typeof v === 'object') walk(v, visit);
}

/**
 * Parse + analyse a SQL string. Never throws.
 * Returns statement types, real tables, column references, alias maps,
 * equi-join edges, wildcard use and LIMIT presence.
 */
export function analyzeSql(sql) {
  const clean = stripComments(sql).replace(/;\s*$/, '');
  const out = {
    ok: false, error: null, clean, statementTypes: [], statementCount: 0, tables: [], unknownTables: [],
    columns: [], unknownColumns: [], aliases: [], derived: [], joins: [], wildcard: false, wildcardTables: [], hasLimit: false, functions: [],
  };
  let ast;
  try {
    ast = parser.astify(clean, OPT);
  } catch (e) {
    out.error = `Parse error: ${String(e.message || e).split('\n')[0].slice(0, 160)}`;
    // Fallback statement classification so destructive SQL is still recognised.
    const kinds = clean.split(';').map((s) => s.trim().split(/\s+/)[0]?.toUpperCase()).filter(Boolean);
    out.statementTypes = kinds.map((k) => k.toLowerCase());
    out.statementCount = kinds.length;
    return out;
  }
  const stmts = Array.isArray(ast) ? ast : [ast];
  out.statementTypes = stmts.map((s) => String(s.type || 'unknown').toLowerCase());
  out.statementCount = stmts.length;
  out.ast = stmts[0];
  out.hasLimit = Boolean(stmts[0]?.limit?.value?.length);

  let tableList = [];
  let columnList = [];
  try {
    tableList = parser.tableList(clean, OPT);
    columnList = parser.columnList(clean, OPT);
  } catch {
    /* tableList may fail on exotic statements; AST is still authoritative */
  }

  // Collect alias names, derived tables, CTE names, alias->table map and functions.
  const aliasToTable = {};
  const outputAliases = new Set();
  const derived = new Set();
  const fromItems = [];
  walk(stmts, (n) => {
    if (n.with && Array.isArray(n.with)) n.with.forEach((w) => derived.add(String(w.name?.value ?? w.name)));
    if (Array.isArray(n.from)) {
      n.from.forEach((f) => {
        if (f.table) {
          fromItems.push(f);
          aliasToTable[f.as || f.table] = f.table;
          aliasToTable[f.table] = f.table;
        } else if (f.expr?.ast && f.as) derived.add(f.as);
      });
    }
    if (Array.isArray(n.columns)) n.columns.forEach((c) => { if (c && c.as) outputAliases.add(String(c.as)); });
    if (n.type === 'function') {
      const nm = n.name?.name?.map?.((x) => x.value).join('.') ?? n.name;
      if (nm) out.functions.push(String(nm).toLowerCase());
    }
    if (n.type === 'aggr_func' && n.name) out.functions.push(String(n.name).toLowerCase());
  });
  out.aliases = [...outputAliases];
  out.derived = [...derived];

  const realTables = [...new Set(tableList.map((t) => t.split('::')[2]).filter(Boolean))];
  out.tables = realTables.filter((t) => !derived.has(t));
  out.unknownTables = out.tables.filter((t) => !SCHEMA[t]);

  // Columns: resolve each reference against the referenced catalog tables.
  const known = out.tables.filter((t) => SCHEMA[t]);
  const seen = new Set();
  for (const ref of columnList) {
    const [, tbl, col] = ref.split('::');
    if (col === '(.*)') {
      out.wildcard = true;
      if (tbl && tbl !== 'null') out.wildcardTables.push(aliasToTable[tbl] || tbl);
      else out.wildcardTables.push(...out.tables);
      continue;
    }
    const table = tbl && tbl !== 'null' ? aliasToTable[tbl] || tbl : null;
    const key = `${table ?? '?'}.${col}`;
    if (seen.has(key)) continue;
    seen.add(key);
    let resolved = null;
    if (table && SCHEMA[table]?.columns[col]) resolved = table;
    else if (!table || !SCHEMA[table]) resolved = known.find((t) => SCHEMA[t].columns[col]) || null;
    const isAlias = outputAliases.has(col) || (table && derived.has(table));
    out.columns.push({ ref: key, table: resolved, column: col, alias: !resolved && isAlias });
    if (!resolved && !isAlias) out.unknownColumns.push(table ? `${table}.${col}` : col);
  }
  if (out.statementTypes[0] === 'select' && /select\s+\*/i.test(clean)) out.wildcard = true;

  // Equi-joins between two column references (used for join-integrity checks).
  for (const f of fromItems) {
    if (!f.on) continue;
    walk(f.on, (n) => {
      if (n.type === 'binary_expr' && n.operator === '=' && n.left?.type === 'column_ref' && n.right?.type === 'column_ref') {
        const lt = aliasToTable[n.left.table] || n.left.table;
        const rt = aliasToTable[n.right.table] || n.right.table;
        if (SCHEMA[lt] && SCHEMA[rt]) {
          out.joins.push({ left: `${lt}.${colName(n.left.column)}`, right: `${rt}.${colName(n.right.column)}`, leftAlias: n.left.table, rightAlias: n.right.table });
        }
      }
    });
  }
  out.ok = true;
  return out;
}

export { TABLES };
