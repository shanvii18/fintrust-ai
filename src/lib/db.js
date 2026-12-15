// Environment-agnostic database bootstrap: takes an initialised sql.js module
// (browser or Node) and returns a populated, in-memory SQLite database.
import { createTableSQL, SCHEMA } from './schema.js';
import { generateDataset } from './data.js';

export function buildDatabase(SQL) {
  const db = new SQL.Database();
  db.run(createTableSQL());
  const data = generateDataset();
  db.run('BEGIN');
  for (const [table, rows] of Object.entries(data)) {
    const cols = Object.keys(SCHEMA[table].columns);
    const stmt = db.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`);
    for (const r of rows) stmt.run(cols.map((c) => r[c]));
    stmt.free();
  }
  db.run('COMMIT');
  db.run('CREATE INDEX idx_txn_account ON transactions(account_id)');
  const counts = Object.fromEntries(Object.keys(data).map((t) => [t, data[t].length]));
  const kycById = Object.fromEntries(data.accounts.map((a) => [a.account_id, a.kyc_status]));
  const kycByName = Object.fromEntries(data.accounts.map((a) => [a.client_name, a.kyc_status]));
  const rulesById = Object.fromEntries(data.compliance_rules.map((r) => [r.rule_id, r]));
  return { db, counts, kycById, kycByName, rulesById };
}

export function runQuery(db, sql) {
  const res = db.exec(sql);
  if (!res.length) return { columns: [], rows: [] };
  const { columns, values } = res[res.length - 1];
  return { columns, rows: values };
}
