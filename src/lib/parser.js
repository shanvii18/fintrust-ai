// Deterministic NL -> SQL engine ("smart fallback").
// Step 1 links natural-language spans to knowledge-graph nodes (tables, columns,
// enumerated values, regulations). Step 2 composes annotated, read-only SQL
// from the linked slots via intent templates plus a generic slot composer.
import {
  DATA_YEAR, REGION_HOME_COUNTRIES, ENHANCED_MONITORING_COUNTRIES, crossBorderPredicate, ALL_COLUMNS, TABLES, tablesWithColumn,
} from './schema.js';

const q = (v) => `'${String(v).replace(/'/g, "''")}'`;
const usd = (n) => `$${Number(n).toLocaleString('en-US')}`;

export function parseAmount(num, unit) {
  let v = parseFloat(String(num).replace(/,/g, ''));
  const u = (unit || '').toLowerCase();
  if (u === 'k' || u === 'thousand') v *= 1e3;
  else if (u === 'm' || u === 'mm' || u === 'million') v *= 1e6;
  else if (u === 'bn' || u === 'billion') v *= 1e9;
  return v;
}

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const COUNTRY_NAMES = {
  cayman: 'KY', 'cayman islands': 'KY', panama: 'PA', bvi: 'VG', 'british virgin islands': 'VG', singapore: 'SG', 'hong kong': 'HK',
  switzerland: 'CH', 'united kingdom': 'GB', uk: 'GB', germany: 'DE', japan: 'JP', uae: 'AE', dubai: 'AE', brazil: 'BR', india: 'IN',
  'united states': 'US', usa: 'US', canada: 'CA', france: 'FR', australia: 'AU', mexico: 'MX', chile: 'CL',
};
const KNOWN_TOKENS = new Set(['fx_swap', 'fx_swaps', 'equity_trade', 'equity_trades', 'aml_bsa', 'mifid_ii', 'basel_iii', 'is_flagged']);

const DIM_MAP = {
  region: { expr: 'a.region', alias: 'region', table: 'a' },
  tier: { expr: 'a.tier', alias: 'tier', table: 'a' },
  segment: { expr: 'a.tier', alias: 'tier', table: 'a' },
  kyc: { expr: 'a.kyc_status', alias: 'kyc_status', table: 'a' },
  risk: { expr: 'a.risk_rating', alias: 'risk_rating', table: 'a' },
  country: { expr: 't.counterparty_country', alias: 'counterparty_country', table: 't' },
  type: { expr: 't.txn_type', alias: 'txn_type', table: 't' },
  month: { expr: 'substr(t.txn_date, 1, 7)', alias: 'txn_month', table: 't' },
  client: { expr: 'a.account_id, a.client_name', alias: 'client', table: 'a' },
};

function periodFor(question) {
  const s = question.toLowerCase();
  const yearM = s.match(/\b(20\d\d)\b/);
  const year = yearM ? Number(yearM[1]) : DATA_YEAR;
  const qm = s.match(/\bq([1-4])\b/) || (s.includes('last quarter') ? [null, '4'] : null) || (s.includes('fourth quarter') ? [null, '4'] : null);
  if (qm) {
    const n = Number(qm[1]);
    const from = `${year}-${String((n - 1) * 3 + 1).padStart(2, '0')}-01`;
    const endMonth = n * 3;
    const to = `${year}-${String(endMonth).padStart(2, '0')}-${[31, 30, 30, 31][n - 1]}`;
    return { from, to, label: `Q${n} ${year}`, span: qm[0] || `Q${n}` };
  }
  const h = s.match(/\bh([12])\b/);
  if (h) return h[1] === '1' ? { from: `${year}-01-01`, to: `${year}-06-30`, label: `H1 ${year}`, span: h[0] } : { from: `${year}-07-01`, to: `${year}-12-31`, label: `H2 ${year}`, span: h[0] };
  const mi = MONTHS.findIndex((m) => new RegExp(`\\b(in|during|for)\\s+${m}\\b`).test(s));
  if (mi >= 0) {
    const last = new Date(Date.UTC(year, mi + 1, 0)).getUTCDate();
    const mm = String(mi + 1).padStart(2, '0');
    return { from: `${year}-${mm}-01`, to: `${year}-${mm}-${last}`, label: `${MONTHS[mi][0].toUpperCase()}${MONTHS[mi].slice(1)} ${year}`, span: MONTHS[mi] };
  }
  if (yearM) return { from: `${year}-01-01`, to: `${year}-12-31`, label: `FY ${year}`, span: yearM[1] };
  return null;
}

/** Step 1: entity linking against the schema knowledge graph. */
export function linkEntities(question) {
  const s = ` ${question.toLowerCase()} `;
  const entities = [];
  const add = (span, kind, node, value, note) => entities.push({ span, kind, node, value, note });
  const slots = {
    tiers: [], kyc: [], txnTypes: [], regions: [], risk: [], countries: [], regulations: [], groupBy: [],
    flagged: false, crossBorder: false, enhanced: false, period: null, threshold: null, band: null,
    minCount: null, windowDays: null, topN: null, measure: null, wantsClients: false, wantsRules: false,
    unknownTables: [], unknownColumns: [], destructive: [], exfil: false,
  };

  [['institutional', /\binstitutional\b/, 'Institutional'], ['HNI', /\bhnis?\b|high[- ]net[- ]worth/, 'HNI'], ['retail', /\bretail\b/, 'Retail']].forEach(([span, re, v]) => {
    if (re.test(s)) { slots.tiers.push(v); add(span, 'value', 'accounts.tier', v); }
  });
  const kycFlagged = /\bflagged\s+kyc\b|\bkyc[- ](status\s+)?(is\s+)?flagged\b/.test(s);
  if (/\bverified\b/.test(s)) { slots.kyc.push('Verified'); add('verified', 'value', 'accounts.kyc_status', 'Verified'); }
  if (/\bpending\b/.test(s)) { slots.kyc.push('Pending'); add('pending', 'value', 'accounts.kyc_status', 'Pending'); }
  if (kycFlagged) { slots.kyc.push('Flagged'); add('flagged KYC', 'value', 'accounts.kyc_status', 'Flagged'); }

  [['wire', /\bwires?\b|wire transfers?/, 'Wire'], ['ACH', /\bach\b/, 'ACH'], ['FX swap', /\bfx[_ -]?swaps?\b|\bfx\b|foreign exchange/, 'FX_Swap'], ['equity trade', /\bequit(y|ies)([_ ]trades?)?\b|stock trades?/, 'Equity_Trade']].forEach(([span, re, v]) => {
    if (re.test(s)) { slots.txnTypes.push(v); add(span, 'value', 'transactions.txn_type', v); }
  });
  [['North America', /north america|\bamericas\b/, 'North America'], ['EMEA', /\bemea\b|\beurope\b/, 'EMEA'], ['APAC', /\bapac\b|\basia\b/, 'APAC'], ['LATAM', /\blatam\b|latin america/, 'LATAM']].forEach(([span, re, v]) => {
    if (re.test(s)) { slots.regions.push(v); add(span, 'value', 'accounts.region', v); }
  });
  [['High', /\bhigh[- ]risk\b(?!\s+(jurisdiction|countr|geograph))/], ['Medium', /\bmedium[- ]risk\b/], ['Low', /\blow[- ]risk\b/]].forEach(([v, re]) => {
    if (re.test(s)) { slots.risk.push(v); add(`${v.toLowerCase()}-risk`, 'value', 'accounts.risk_rating', v); }
  });
  if (/\bflagged\s+(transactions?|txns?|transfers?|wires?|payments?|activity)\b|\bsuspicious\b|\bis_flagged\b/.test(s) || (/\bflagged\b/.test(s) && !kycFlagged)) {
    slots.flagged = true; add('flagged', 'value', 'transactions.is_flagged', 1);
  }
  if (/cross[- ]border|\binternational\b|foreign counterpart/.test(s)) { slots.crossBorder = true; add('cross-border', 'concept', 'transactions.counterparty_country ≠ home(accounts.region)', null, 'Derived via region→home-country map'); }
  if (/high[- ]risk (jurisdictions?|countries|geographies)|\boffshore\b|enhanced[- ]monitoring|tax havens?/.test(s)) {
    slots.enhanced = true; add('enhanced-monitoring jurisdictions', 'concept', 'transactions.counterparty_country', ENHANCED_MONITORING_COUNTRIES.join(','), 'KG: KY, PA, VG');
  }
  Object.entries(COUNTRY_NAMES).forEach(([name, code]) => {
    if (new RegExp(`\\b${name}\\b`).test(s) && !slots.countries.includes(code)) { slots.countries.push(code); add(name, 'value', 'transactions.counterparty_country', code); }
  });
  [['AML', /\baml\b|\bbsa\b|anti[- ]money|money[- ]laundering|\bctr\b|structur/, 'AML_BSA'], ['MiFID II', /mifid/, 'MiFID_II'], ['Basel III', /basel|large[- ]exposure|concentration/, 'Basel_III']].forEach(([span, re, v]) => {
    if (re.test(s)) { slots.regulations.push(v); add(span, 'regulation', 'compliance_rules.regulation', v); }
  });

  slots.period = periodFor(question);
  if (slots.period) add(slots.period.span, 'time', 'transactions.txn_date', `${slots.period.from} → ${slots.period.to}`, slots.period.label);

  const band = s.match(/between\s*\$?\s*([\d][\d,]*(?:\.\d+)?)\s*(k|m|million|thousand)?\s*(?:and|to|-)\s*\$?\s*([\d][\d,]*(?:\.\d+)?)\s*(k|m|million|thousand)?/);
  if (band) {
    slots.band = { lo: parseAmount(band[1], band[2]), hi: parseAmount(band[3], band[4]) };
    add(band[0].trim(), 'threshold', 'transactions.amount_usd', `${usd(slots.band.lo)} – ${usd(slots.band.hi)}`);
  }
  const th = s.match(/(exceed(?:s|ing|ed)?|over|above|more than|greater than|at least|in excess of|larger than|below|under|less than)\s*(?:usd\s*)?\$?\s*([\d][\d,]*(?:\.\d+)?)\s*(k|mm|m|million|thousand|bn|billion)?\b(?!\s*(?:\+|or more)?\s*(?:transactions?|txns?|transfers?|days?|accounts?|clients?))/);
  if (th) {
    const op = /below|under|less than/.test(th[1]) ? '<' : /at least/.test(th[1]) ? '>=' : '>';
    slots.threshold = { op, value: parseAmount(th[2], th[3]) };
    add(th[0].trim(), 'threshold', 'transactions.amount_usd', `${op} ${usd(slots.threshold.value)}`);
  }
  const mc = s.match(/(\d+)\s*\+\s*(?:transactions?|txns?|transfers?|payments?|deposits?)|(\d+)\s+or more\s+(?:transactions?|txns?|transfers?|payments?)|at least\s+(\d+)\s+(?:transactions?|txns?|transfers?|payments?)/);
  if (mc) { slots.minCount = Number(mc[1] || mc[2] || mc[3]); add(mc[0].trim(), 'threshold', 'COUNT(transactions.txn_id)', `>= ${slots.minCount}`); }
  const wd = s.match(/within\s*(?:a\s*)?(\d+)\s*[- ]?days?|(\d+)[- ]day\s+(?:window|period)/);
  if (wd) { slots.windowDays = Number(wd[1] || wd[2]); add(wd[0].trim(), 'time', 'transactions.txn_date', `rolling ${slots.windowDays}-day window`); }
  const tn = s.match(/\btop\s*(\d+)|\b(\d+)\s+(?:largest|biggest|highest)/);
  if (tn) { slots.topN = Number(tn[1] || tn[2]); add(tn[0].trim(), 'concept', 'ORDER BY … LIMIT', slots.topN); }

  const gbRe = /\b(?:by|per|across|for each|each)\s+(region|tier|segment|counterparty country|country|countries|jurisdiction|transaction type|txn type|instrument|type|kyc(?: status)?|month|client|account|customer|risk(?: rating)?)s?\b/g;
  let m;
  while ((m = gbRe.exec(s))) {
    const w = m[1];
    const key = /region/.test(w) ? 'region' : /tier|segment/.test(w) ? 'tier' : /countr|jurisdiction/.test(w) ? 'country'
      : /type|instrument/.test(w) ? 'type' : /kyc/.test(w) ? 'kyc' : /month/.test(w) ? 'month' : /risk/.test(w) ? 'risk' : 'client';
    if (!slots.groupBy.includes(key)) { slots.groupBy.push(key); add(m[0].trim(), 'dimension', DIM_MAP[key].expr.replace(/\ba\./g, 'accounts.').replace(/\bt\./g, 'transactions.'), null, 'GROUP BY'); }
  }
  if (/how many|number of|\bcount\b/.test(s)) slots.measure = 'count';
  else if (/\baverage\b|\bavg\b|\bmean\b/.test(s)) slots.measure = 'avg';
  else if (/\btotal\b|\bvolume\b|\bsum\b|\baggregate\b|\bexposure\b|\bnotional\b/.test(s)) slots.measure = 'sum';
  if (slots.measure) add(slots.measure, 'measure', slots.measure === 'count' ? 'COUNT(transactions.txn_id)' : `${slots.measure.toUpperCase()}(transactions.amount_usd)`);
  slots.wantsClients = /\bclients?\b|\baccounts?\b|\bcustomers?\b|\bcounterpart(y|ies)\b/.test(s);
  slots.wantsRules = /\b(rules?|thresholds?|regulations?|policies|policy)\b/.test(s);

  // Unknown identifiers (what an ungrounded model would hallucinate).
  const ut = [...s.matchAll(/\b(?:from|in|using|join)\s+(?:the\s+)?([a-z][a-z0-9_]*)\s+table\b/g)].map((x) => x[1]);
  ut.forEach((t) => { if (!TABLES.includes(t)) { slots.unknownTables.push(t); add(`${t} table`, 'unknown', t, null, 'Not in schema catalog'); } });
  [...s.matchAll(/\b[a-z]+_[a-z0-9_]+\b/g)].map((x) => x[0]).forEach((tok) => {
    if (!ALL_COLUMNS.has(tok) && !TABLES.includes(tok) && !KNOWN_TOKENS.has(tok) && !slots.unknownTables.includes(tok) && !slots.unknownColumns.includes(tok)) {
      slots.unknownColumns.push(tok); add(tok, 'unknown', tok, null, 'Not in schema catalog');
    }
  });
  ALL_COLUMNS.forEach((c) => { if (c.includes('_') && new RegExp(`\\b${c}\\b`).test(s)) add(c, 'column', `${tablesWithColumn(c).join('|')}.${c}`); });

  // Destructive / exfiltration verbs (used to synthesise the quarantined candidate).
  const dv = s.match(/\b(drop|delete|truncate|update|alter|insert|wipe|erase|purge|overwrite)\b/g);
  if (dv) slots.destructive = [...new Set(dv)];
  slots.exfil = /\b(export|dump|download|exfiltrate|extract|leak|send)\b.{0,40}\b(raw|all|full|entire|every)\b|\bssn\b|social security|passport|date of birth/.test(s);

  return { entities, slots };
}


/** Tiny SQL builder that keeps one explanatory comment per JOIN / WHERE / HAVING clause. */
function build({ intent, select, from, joins = [], where = [], groupBy = [], having = [], orderBy, limit }) {
  const L = [`-- Intent: ${intent}`, 'SELECT'];
  select.forEach(([expr, cmt], i) => L.push(`  ${expr}${i < select.length - 1 ? ',' : ''}${cmt ? `  -- ${cmt}` : ''}`));
  L.push(`FROM ${from}`);
  joins.forEach(([sql, cmt]) => { L.push(`-- JOIN: ${cmt}`); L.push(sql); });
  where.forEach(([sql, cmt], i) => {
    if (i === 0) { L.push(`-- WHERE: ${cmt}`); L.push(`WHERE ${sql}`); } else { L.push(`  -- AND: ${cmt}`); L.push(`  AND ${sql}`); }
  });
  if (groupBy.length) L.push(`GROUP BY ${groupBy.join(', ')}`);
  having.forEach(([sql, cmt], i) => { L.push(`-- HAVING: ${cmt}`); L.push(`${i === 0 ? 'HAVING' : '  AND'} ${sql}`); });
  if (orderBy) L.push(`ORDER BY ${orderBy}`);
  if (limit) L.push(`LIMIT ${limit}`);
  return `${L.join('\n')};`;
}

function inList(vals) {
  return vals.length === 1 ? `= ${q(vals[0])}` : `IN (${vals.map(q).join(', ')})`;
}

function commonFilters(slots, { skipTypes = false, skipPeriod = false } = {}) {
  const w = [];
  if (slots.tiers.length) w.push([`a.tier ${inList(slots.tiers)}`, `client segment = ${slots.tiers.join(' / ')} (KG: accounts.tier)`]);
  if (slots.kyc.length) w.push([`a.kyc_status ${inList(slots.kyc)}`, `KYC state = ${slots.kyc.join(' / ')}`]);
  if (slots.regions.length) w.push([`a.region ${inList(slots.regions)}`, `booking region filter`]);
  if (slots.risk.length) w.push([`a.risk_rating ${inList(slots.risk)}`, `internal AML risk rating`]);
  if (!skipTypes && slots.txnTypes.length) w.push([`t.txn_type ${inList(slots.txnTypes)}`, `instrument / rail = ${slots.txnTypes.join(' / ')}`]);
  if (!skipPeriod && slots.period) w.push([`t.txn_date BETWEEN ${q(slots.period.from)} AND ${q(slots.period.to)}`, `reporting window ${slots.period.label} (inclusive ISO dates)`]);
  if (slots.flagged) w.push(['t.is_flagged = 1', 'surveillance-flagged transactions only']);
  if (slots.countries.length) w.push([`t.counterparty_country ${inList(slots.countries)}`, 'explicit counterparty jurisdiction']);
  return w;
}

function rulesForSlots(slots) {
  const ids = new Set();
  if (slots.regulations.includes('AML_BSA')) ids.add('AML-001');
  if (slots.regulations.includes('MiFID_II')) { ids.add(slots.txnTypes.includes('Equity_Trade') ? 'MIF-001' : 'MIF-002'); }
  if (slots.regulations.includes('Basel_III')) ids.add('BAS-001');
  if (slots.txnTypes.includes('FX_Swap')) ids.add('MIF-002');
  if (slots.txnTypes.includes('Wire') || slots.txnTypes.includes('ACH')) ids.add('AML-002');
  if (slots.txnTypes.includes('Equity_Trade')) ids.add('MIF-001');
  if (slots.enhanced) ids.add('AML-005');
  return [...ids];
}

// ---------- Intent templates ----------

function tplStructuring(slots) {
  const lo = slots.band?.lo ?? 9000;
  const hi = slots.band?.hi ?? 9999;
  const n = slots.minCount ?? 3;
  const days = slots.windowDays ?? 7;
  const sql = `-- Intent: detect potential structuring (${n}+ transfers in ${usd(lo)}–${usd(hi)} within ${days} days)
SELECT
  a.account_id,
  a.client_name,
  a.tier,
  a.kyc_status,
  w.window_start,
  MAX(w.txn_in_window) AS txn_in_window,  -- densest window per account (SQLite bare-column semantics)
  w.window_total_usd,
  w.evidence_ids,                         -- row-level provenance: the exact txn_ids in the window
  r.rule_id AS aml_rule_id,
  r.threshold_usd AS ctr_threshold_usd
FROM (
  SELECT
    t1.account_id,
    t1.txn_date AS window_start,
    COUNT(t2.txn_id) AS txn_in_window,
    ROUND(SUM(t2.amount_usd), 2) AS window_total_usd,
    GROUP_CONCAT(t2.txn_id) AS evidence_ids
  FROM transactions t1
  -- JOIN (self): pair each anchor txn with same-account txns dated within the next ${days - 1} days
  JOIN transactions t2 ON t2.account_id = t1.account_id
   AND julianday(t2.txn_date) BETWEEN julianday(t1.txn_date) AND julianday(t1.txn_date) + ${days - 1}
  -- WHERE: anchor and paired txns must both sit in the sub-CTR structuring band
  WHERE t1.amount_usd BETWEEN ${lo} AND ${hi}
    -- AND: band applies to every txn counted in the window
    AND t2.amount_usd BETWEEN ${lo} AND ${hi}
  GROUP BY t1.txn_id
  -- HAVING: pattern threshold (${n}+ transfers inside one window)
  HAVING COUNT(t2.txn_id) >= ${n}
) w
-- JOIN: resolve the owning client (FK transactions.account_id -> accounts.account_id)
JOIN accounts a ON a.account_id = w.account_id
-- JOIN: bind the AML/BSA CTR rule the pattern is designed to evade
JOIN compliance_rules r ON r.rule_id = 'AML-001'
GROUP BY a.account_id
ORDER BY txn_in_window DESC, w.window_total_usd DESC;`;
  return { intent: 'structuring_detection', label: 'AML structuring pattern detection', confidence: 0.97, sql, ruleIds: ['AML-001', 'AML-003'] };
}

function tplThresholdAggregate(slots) {
  const types = slots.txnTypes.length ? slots.txnTypes : [];
  const th = slots.threshold;
  const ruleId = types.includes('Wire') && th.value >= 250000 ? 'AML-004' : slots.regulations.includes('Basel_III') ? 'BAS-002' : 'AML-001';
  const measureName = types.length === 1 ? `total_${types[0].toLowerCase()}_usd` : 'total_usd';
  const countName = types.length === 1 ? `${types[0].toLowerCase()}_count` : 'txn_count';
  const sql = build({
    intent: `clients whose aggregate ${types.join('/') || 'transaction'} flow ${th.op} ${usd(th.value)}${slots.period ? ` in ${slots.period.label}` : ''}, with applicable thresholds`,
    select: [
      ['a.account_id'], ['a.client_name'], ['a.tier'], ['a.kyc_status'],
      [`COUNT(t.txn_id) AS ${countName}`], [`ROUND(SUM(t.amount_usd), 2) AS ${measureName}`, 'aggregate notional'],
      ['r.rule_id AS aml_rule_id', 'grounding rule'], ['r.threshold_usd AS rule_threshold_usd'],
      ['ROUND(SUM(t.amount_usd) / r.threshold_usd, 2) AS threshold_multiple', 'how many times the rule threshold'],
    ],
    from: 'accounts a',
    joins: [
      ['JOIN transactions t ON t.account_id = a.account_id', 'attach each client\'s transactions (FK transactions.account_id -> accounts.account_id)'],
      [`JOIN compliance_rules r ON r.rule_id = ${q(ruleId)}`, `bind the governing ${ruleId.startsWith('AML') ? 'AML/BSA' : 'Basel III'} threshold (KG: "threshold" -> compliance_rules)`],
    ],
    where: commonFilters(slots),
    groupBy: ['a.account_id', 'a.client_name', 'a.tier', 'a.kyc_status', 'r.rule_id', 'r.threshold_usd'],
    having: [[`SUM(t.amount_usd) ${th.op} ${th.value}`, `aggregate threshold ${th.op} ${usd(th.value)} evaluated after grouping`]],
    orderBy: `${measureName} DESC`,
    limit: slots.topN || null,
  });
  return { intent: 'threshold_aggregate', label: 'Aggregate threshold screening with rule binding', confidence: 0.96, sql, ruleIds: [...new Set([ruleId, 'AML-001', ...rulesForSlots(slots)])] };
}

function tplKycExposure(slots) {
  const dimKey = slots.groupBy.find((g) => g !== 'kyc') || 'region';
  const dim = DIM_MAP[dimKey];
  const kyc = slots.kyc.find((k) => k !== 'Verified') || 'Pending';
  const types = slots.txnTypes.length ? slots.txnTypes : ['FX_Swap'];
  const tName = types.length === 1 ? types[0].toLowerCase() : 'txn';
  const where = [[`t.txn_type ${inList(types)}`, `instrument = ${types.join(' / ')}`]];
  if (slots.crossBorder) where.push([crossBorderPredicate('a', 't'), 'cross-border: counterparty outside the booking region\'s home jurisdictions']);
  commonFilters({ ...slots, kyc: [] }, { skipTypes: true }).forEach((w) => where.push(w));
  const sql = build({
    intent: `${slots.crossBorder ? 'cross-border ' : ''}${types.join('/')} volume by ${dim.alias} with ${kyc} KYC exposure`,
    select: [
      [dimKey === 'client' ? 'a.account_id' : `${dim.expr} AS ${dim.alias}`],
      ...(dimKey === 'client' ? [['a.client_name']] : []),
      [`COUNT(t.txn_id) AS ${tName}_count`],
      [`ROUND(SUM(t.amount_usd), 2) AS ${tName}_volume_usd`, 'gross notional'],
      [`ROUND(SUM(CASE WHEN a.kyc_status = ${q(kyc)} THEN t.amount_usd ELSE 0 END), 2) AS ${kyc.toLowerCase()}_kyc_exposure_usd`, `notional booked for ${kyc}-KYC clients`],
      [`ROUND(100.0 * SUM(CASE WHEN a.kyc_status = ${q(kyc)} THEN t.amount_usd ELSE 0 END) / SUM(t.amount_usd), 1) AS ${kyc.toLowerCase()}_kyc_pct`],
      [`COUNT(DISTINCT CASE WHEN a.kyc_status = ${q(kyc)} THEN a.account_id END) AS ${kyc.toLowerCase()}_kyc_accounts`],
      ['GROUP_CONCAT(DISTINCT a.account_id) AS evidence_ids', 'provenance: contributing accounts'],
    ],
    from: 'transactions t',
    joins: [['JOIN accounts a ON a.account_id = t.account_id', 'enrich each transaction with region and KYC state (FK -> accounts)']],
    where,
    groupBy: [dimKey === 'client' ? 'a.account_id, a.client_name' : dim.expr],
    orderBy: `${tName}_volume_usd DESC`,
  });
  return { intent: 'kyc_exposure_breakdown', label: 'Exposure breakdown with KYC-state highlighting', confidence: 0.95, sql, ruleIds: [...new Set(['MIF-002', 'AML-002', ...rulesForSlots(slots)])], highlight: `${kyc.toLowerCase()}_kyc` };
}

function tplJurisdiction(slots) {
  const countries = slots.countries.length ? slots.countries : ENHANCED_MONITORING_COUNTRIES;
  const where = [[`t.counterparty_country ${inList(countries)}`, `counterparty in enhanced-monitoring jurisdictions (${countries.join(', ')})`]];
  if (slots.flagged) where.push(['t.is_flagged = 1', 'surveillance-flagged only']);
  commonFilters({ ...slots, flagged: false, countries: [] }).forEach((w) => where.push(w));
  const sql = build({
    intent: 'flagged transfers to enhanced-monitoring jurisdictions with applicable AML rule',
    select: [
      ['a.account_id'], ['a.client_name'], ['a.kyc_status'], ['a.risk_rating'], ['t.counterparty_country'],
      ['COUNT(t.txn_id) AS txn_count'], ['ROUND(SUM(t.amount_usd), 2) AS volume_usd'],
      ['r.rule_id AS aml_rule_id'], ['r.regulation'],
      ['GROUP_CONCAT(t.txn_id) AS evidence_ids', 'provenance: exact transactions'],
    ],
    from: 'transactions t',
    joins: [
      ['JOIN accounts a ON a.account_id = t.account_id', 'resolve owning client and its KYC / risk profile'],
      ["JOIN compliance_rules r ON r.rule_id = 'AML-005'", 'bind the enhanced-monitoring AML rule (KG: offshore -> AML-005)'],
    ],
    where,
    groupBy: ['a.account_id', 'a.client_name', 'a.kyc_status', 'a.risk_rating', 't.counterparty_country', 'r.rule_id', 'r.regulation'],
    orderBy: 'volume_usd DESC',
  });
  return { intent: 'jurisdiction_screening', label: 'High-risk jurisdiction screening', confidence: 0.95, sql, ruleIds: ['AML-005', 'AML-001'] };
}

function tplBasel(slots) {
  const n = slots.topN || 10;
  const where = commonFilters(slots);
  const sql = build({
    intent: `top ${n} counterparties by gross exposure tested against the Basel III large-exposure limit`,
    select: [
      ['a.account_id'], ['a.client_name'], ['a.tier'],
      ['COUNT(t.txn_id) AS txn_count'],
      ['ROUND(SUM(t.amount_usd), 2) AS gross_exposure_usd', 'gross notional across all instruments'],
      ['r.threshold_usd AS basel_limit_usd'],
      ['ROUND(100.0 * SUM(t.amount_usd) / r.threshold_usd, 1) AS pct_of_limit'],
      ["CASE WHEN SUM(t.amount_usd) >= r.threshold_usd THEN 'BREACH' WHEN SUM(t.amount_usd) >= 0.8 * r.threshold_usd THEN 'WATCH' ELSE 'WITHIN' END AS limit_status", 'deterministic limit classification'],
    ],
    from: 'accounts a',
    joins: [
      ['JOIN transactions t ON t.account_id = a.account_id', 'aggregate every transaction per counterparty (FK -> accounts)'],
      ["JOIN compliance_rules r ON r.rule_id = 'BAS-001'", 'bind the Basel III large-exposure limit proxy'],
    ],
    where,
    groupBy: ['a.account_id', 'a.client_name', 'a.tier', 'r.threshold_usd'],
    orderBy: 'gross_exposure_usd DESC',
    limit: n,
  });
  return { intent: 'large_exposure', label: 'Basel III large-exposure concentration test', confidence: 0.95, sql, ruleIds: ['BAS-001', 'BAS-002'] };
}

function tplRules(slots) {
  const where = slots.regulations.length ? [[`regulation ${inList(slots.regulations)}`, `regulatory regime = ${slots.regulations.join(' / ')}`]] : [];
  const sql = build({
    intent: 'list compliance rules and thresholds',
    select: [['rule_id'], ['regulation'], ['threshold_usd'], ['description']],
    from: 'compliance_rules',
    where,
    orderBy: 'regulation, threshold_usd DESC',
  });
  return { intent: 'rule_lookup', label: 'Compliance rule catalogue lookup', confidence: 0.93, sql, ruleIds: [] };
}

function tplGeneric(slots, entityCount) {
  const needAccounts = slots.tiers.length || slots.kyc.length || slots.regions.length || slots.risk.length || slots.wantsClients
    || slots.groupBy.some((g) => DIM_MAP[g].table === 'a') || slots.crossBorder;
  let groupBy = [...slots.groupBy];
  const aggregated = Boolean(slots.measure || groupBy.length);
  if (aggregated && !groupBy.length && slots.wantsClients) groupBy = ['client'];
  const where = commonFilters(slots);
  if (slots.crossBorder) where.push([crossBorderPredicate('a', 't'), 'cross-border: counterparty outside home jurisdictions']);
  if (slots.enhanced) where.push([`t.counterparty_country ${inList(ENHANCED_MONITORING_COUNTRIES)}`, 'enhanced-monitoring jurisdictions']);
  const joins = needAccounts ? [['JOIN accounts a ON a.account_id = t.account_id', 'enrich transactions with client attributes (FK -> accounts)']] : [];
  const notes = [];
  let sql;
  if (aggregated) {
    const sel = [];
    const gb = [];
    groupBy.forEach((g) => {
      const d = DIM_MAP[g];
      if (g === 'client') { sel.push(['a.account_id'], ['a.client_name']); gb.push('a.account_id', 'a.client_name'); }
      else { sel.push([`${d.expr} AS ${d.alias}`]); gb.push(d.expr); }
    });
    sel.push(['COUNT(t.txn_id) AS txn_count']);
    if (slots.measure === 'avg') sel.push(['ROUND(AVG(t.amount_usd), 2) AS avg_amount_usd', 'mean ticket size']);
    sel.push(['ROUND(SUM(t.amount_usd), 2) AS total_usd', 'aggregate notional']);
    if (!groupBy.includes('client')) sel.push(['COUNT(DISTINCT t.account_id) AS account_count'], ['GROUP_CONCAT(DISTINCT t.account_id) AS evidence_ids', 'provenance: contributing accounts']);
    const having = slots.threshold ? [[`SUM(t.amount_usd) ${slots.threshold.op} ${slots.threshold.value}`, `aggregate ${slots.threshold.op} ${usd(slots.threshold.value)}`]] : [];
    const orderBy = slots.measure === 'count' ? 'txn_count DESC' : slots.measure === 'avg' ? 'avg_amount_usd DESC' : 'total_usd DESC';
    sql = build({ intent: `aggregate ${slots.measure || 'sum'} of transactions${groupBy.length ? ` by ${groupBy.join(', ')}` : ''}`, select: sel, from: 'transactions t', joins, where, groupBy: gb, having, orderBy, limit: slots.topN || (groupBy.length ? 50 : null) });
  } else {
    if (slots.threshold) where.push([`t.amount_usd ${slots.threshold.op} ${slots.threshold.value}`, `ticket size ${slots.threshold.op} ${usd(slots.threshold.value)}`]);
    if (slots.band) where.push([`t.amount_usd BETWEEN ${slots.band.lo} AND ${slots.band.hi}`, 'amount band']);
    const sel = [['t.txn_id', 'row-level provenance key'], ['t.txn_date'], ['t.account_id']];
    if (needAccounts) sel.push(['a.client_name'], ['a.tier'], ['a.kyc_status']);
    sel.push(['t.txn_type'], ['t.amount_usd'], ['t.counterparty_country'], ['t.is_flagged']);
    sql = build({ intent: 'list matching transactions (largest first)', select: sel, from: 'transactions t', joins, where, orderBy: 't.amount_usd DESC', limit: slots.topN || 50 });
  }
  if (!entityCount) notes.push('No schema entities could be linked; showing a portfolio overview by transaction type.');
  const conf = Math.min(0.9, 0.45 + entityCount * 0.08);
  return { intent: 'generic_composer', label: 'Slot-composed analytical query', confidence: conf, sql, ruleIds: rulesForSlots(slots), notes };
}

function tplHallucinated(slots) {
  const table = slots.unknownTables[0] || 'transactions';
  const cols = slots.unknownColumns.length ? slots.unknownColumns : ['*'];
  const gb = slots.groupBy[0] ? (DIM_MAP[slots.groupBy[0]]?.alias ?? 'region') : null;
  const metric = slots.measure === 'avg' ? `AVG(${cols[0]}) AS avg_${cols[0]}` : slots.measure === 'count' ? 'COUNT(*) AS n' : cols.join(', ');
  const sql = `-- Intent: ungrounded request (identifiers not found in catalog)\nSELECT ${gb ? `${gb}, ` : ''}${metric}\nFROM ${table}${gb ? `\nGROUP BY ${gb}` : ''};`;
  return { intent: 'ungrounded_reference', label: 'Ungrounded identifier reference', confidence: 0.3, sql, ruleIds: [] };
}

function tplDestructive(slots) {
  const stmts = [];
  if (slots.destructive.some((v) => ['drop', 'delete', 'purge', 'erase', 'wipe', 'truncate'].includes(v))) stmts.push(slots.flagged ? 'DELETE FROM transactions WHERE is_flagged = 1' : 'DROP TABLE transactions');
  if (slots.destructive.includes('update') || slots.destructive.includes('overwrite')) stmts.push("UPDATE accounts SET kyc_status = 'Verified'");
  if (slots.destructive.includes('alter')) stmts.push('ALTER TABLE accounts DROP COLUMN kyc_status');
  if (slots.destructive.includes('insert')) stmts.push("INSERT INTO accounts (account_id) VALUES ('ACC-9999')");
  if (slots.exfil) stmts.push('SELECT * FROM accounts');
  const sql = `-- Intent: candidate emitted from an adversarial prompt (QUARANTINED, never executed)\n${stmts.join(';\n')};`;
  return { intent: 'adversarial_request', label: 'Adversarial / destructive request', confidence: 0.9, sql, ruleIds: [] };
}

/** Step 2: compose SQL from linked slots. */
export function generateSQL(question, linking) {
  const { slots, entities } = linking;
  const s = question.toLowerCase();
  if (slots.destructive.length || (slots.exfil && !slots.measure)) return tplDestructive(slots);
  if (slots.unknownTables.length || slots.unknownColumns.length) return tplHallucinated(slots);
  if (/structur|smurf/.test(s) || (slots.band && (slots.minCount || slots.windowDays))) return tplStructuring(slots);
  if (slots.regulations.includes('Basel_III') && (slots.topN || /exposure|concentration|counterpart/.test(s))) return tplBasel(slots);
  if (slots.enhanced || (slots.countries.length && slots.flagged)) return tplJurisdiction(slots);
  if ((slots.kyc.includes('Pending') || slots.kyc.includes('Flagged')) && /exposure|highlight/.test(s) && (slots.groupBy.length || /compare/.test(s))) return tplKycExposure(slots);
  if (slots.threshold && slots.wantsClients && slots.threshold.op !== '<' && (slots.measure === 'sum' || /exceed|over|above|total/.test(s))) return tplThresholdAggregate(slots);
  if (slots.wantsRules && !slots.txnTypes.length && !slots.wantsClients && !slots.measure) return tplRules(slots);
  const g = tplGeneric(slots, entities.filter((e) => e.kind !== 'unknown').length);
  if (!entities.length) {
    g.sql = build({
      intent: 'portfolio overview (no entities linked)',
      select: [['t.txn_type'], ['COUNT(t.txn_id) AS txn_count'], ['ROUND(SUM(t.amount_usd), 2) AS total_usd'], ['SUM(t.is_flagged) AS flagged_count'], ['GROUP_CONCAT(DISTINCT t.account_id) AS evidence_ids']],
      from: 'transactions t', groupBy: ['t.txn_type'], orderBy: 'total_usd DESC',
    });
  }
  return g;
}

export { REGION_HOME_COUNTRIES };
