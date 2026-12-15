// Schema catalog + knowledge-graph metadata. This is the single source of truth
// for grounding: every table/column the engine may touch must be declared here.

export const DATA_YEAR = 2025;

export const REGION_HOME_COUNTRIES = {
  'North America': ['US', 'CA'],
  EMEA: ['GB', 'DE', 'CH', 'FR', 'AE'],
  APAC: ['SG', 'HK', 'JP', 'IN', 'AU'],
  LATAM: ['BR', 'MX', 'CL'],
};

// Jurisdictions under enhanced monitoring in this synthetic dataset.
export const ENHANCED_MONITORING_COUNTRIES = ['KY', 'PA', 'VG'];

export const SCHEMA = {
  accounts: {
    description: 'Client master: one row per booked client relationship.',
    primaryKey: 'account_id',
    columns: {
      account_id: { type: 'TEXT', desc: 'Primary key (ACC-####).', key: true },
      client_name: { type: 'TEXT', desc: 'Legal / client name. PII: masked unless KYC is Verified.', pii: true },
      tier: { type: 'TEXT', desc: 'Client segment.', values: ['Retail', 'HNI', 'Institutional'] },
      kyc_status: { type: 'TEXT', desc: 'Know-Your-Customer state.', values: ['Verified', 'Pending', 'Flagged'] },
      risk_rating: { type: 'TEXT', desc: 'Internal AML risk rating.', values: ['Low', 'Medium', 'High'] },
      region: { type: 'TEXT', desc: 'Booking region.', values: Object.keys(REGION_HOME_COUNTRIES) },
    },
  },
  transactions: {
    description: 'Ledger of client transactions (synthetic, calendar year 2025).',
    primaryKey: 'txn_id',
    columns: {
      txn_id: { type: 'TEXT', desc: 'Primary key (TXN-######).', key: true },
      account_id: { type: 'TEXT', desc: 'FK → accounts.account_id.', key: true, fk: 'accounts.account_id' },
      txn_date: { type: 'TEXT', desc: 'ISO date (YYYY-MM-DD).' },
      amount_usd: { type: 'REAL', desc: 'Notional amount in USD.' },
      txn_type: { type: 'TEXT', desc: 'Instrument / rail.', values: ['Wire', 'ACH', 'FX_Swap', 'Equity_Trade'] },
      counterparty_country: { type: 'TEXT', desc: 'ISO-3166 alpha-2 country of the counterparty.' },
      is_flagged: { type: 'INTEGER', desc: '1 if surveillance flagged the transaction.' },
    },
  },
  compliance_rules: {
    description: 'Regulatory thresholds and internal policy rules (illustrative values).',
    primaryKey: 'rule_id',
    columns: {
      rule_id: { type: 'TEXT', desc: 'Primary key (AML-###, MIF-###, BAS-###).', key: true },
      regulation: { type: 'TEXT', desc: 'Regulatory regime.', values: ['AML_BSA', 'MiFID_II', 'Basel_III'] },
      threshold_usd: { type: 'REAL', desc: 'Monetary threshold in USD.' },
      description: { type: 'TEXT', desc: 'Human-readable rule text.' },
    },
  },
};

export const RELATIONS = [
  { from: 'transactions.account_id', to: 'accounts.account_id', label: 'N:1 owned by' },
  { from: 'compliance_rules.threshold_usd', to: 'transactions.amount_usd', label: 'threshold governs' },
];

export const REGULATIONS = {
  AML_BSA: 'US Bank Secrecy Act / Anti-Money-Laundering',
  MiFID_II: 'EU Markets in Financial Instruments Directive II',
  Basel_III: 'Basel III prudential framework (large exposures)',
};

export const TABLES = Object.keys(SCHEMA);
export const ALL_COLUMNS = new Set(TABLES.flatMap((t) => Object.keys(SCHEMA[t].columns)));

export function columnExists(table, column) {
  return Boolean(SCHEMA[table]?.columns[column]);
}

export function tablesWithColumn(column) {
  return TABLES.filter((t) => SCHEMA[t].columns[column]);
}

export function createTableSQL() {
  return TABLES.map((t) => {
    const cols = Object.entries(SCHEMA[t].columns).map(([c, m]) => `  ${c} ${m.type}${c === SCHEMA[t].primaryKey ? ' PRIMARY KEY' : ''}`);
    return `CREATE TABLE ${t} (\n${cols.join(',\n')}\n);`;
  }).join('\n');
}

// SQL fragment that is TRUE when the counterparty sits outside the account's booking region.
export function crossBorderPredicate(acc = 'a', txn = 't') {
  const parts = Object.entries(REGION_HOME_COUNTRIES).map(
    ([region, cs]) => `(${acc}.region = '${region}' AND ${txn}.counterparty_country IN (${cs.map((c) => `'${c}'`).join(', ')}))`
  );
  return `NOT (${parts.join('\n       OR ')})`;
}
