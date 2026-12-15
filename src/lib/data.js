// Deterministic synthetic dataset. Seeded PRNG => identical data on every load,
// so every query, trust score and audit hash is reproducible.
import { DATA_YEAR, REGION_HOME_COUNTRIES, ENHANCED_MONITORING_COUNTRIES } from './schema.js';

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const INSTITUTIONAL = [
  'Halvorsen Ridge Capital', 'Meridian Arc Pension Fund', 'Corvane Global Macro', 'Bluefield Sovereign Partners',
  'Ostrava Industrial Holdings', 'Tidewater Reinsurance Ltd', 'Kestrel Point Asset Mgmt', 'Lumen Quay Endowment',
  'Saltmarsh Commodities AG', 'Varga & Okafor Treasury', 'Northvale Infrastructure Fund', 'Pemberton-Ishida Trading',
];
const HNI = [
  'Aarav Malhotra', 'Sofia Lindqvist', 'Tomas Echeverria', 'Mei-Lin Zhao', 'Olusegun Adeyemi', 'Clara Weissmann',
  'Rafael Duarte', 'Hana Kobayashi', 'Idris Al-Hakim', 'Margot Delacroix', 'Viktor Novak', 'Amara Nwosu',
  'Lars Henriksen', 'Priya Raghunathan',
];
const RETAIL = [
  'Jordan Ellis', 'Nadia Petrova', 'Samuel Osei', 'Lucia Romano', 'Ethan Brooks', 'Fatima Zahra', 'Diego Morales',
  'Grace Kim', 'Owen Gallagher', 'Aisha Bello', 'Mateo Silva', 'Chloe Martin', 'Ravi Iyer', 'Elena Popescu',
  'Noah Fischer', 'Yuki Tanaka',
];

const REGIONS = Object.keys(REGION_HOME_COUNTRIES);
const FOREIGN = ['US', 'GB', 'DE', 'CH', 'SG', 'HK', 'JP', 'AE', 'BR', 'IN', 'KY', 'PA', 'VG'];

// Fixed overrides that plant the scenarios the sample queries are designed to surface.
const KYC_OVERRIDES = {
  'Institutional:9': 'Pending', 'Institutional:10': 'Flagged', 'Institutional:11': 'Pending',
  'HNI:3': 'Pending', 'HNI:8': 'Flagged', 'HNI:12': 'Pending',
  'Retail:2': 'Verified', 'Retail:5': 'Pending', 'Retail:6': 'Verified', 'Retail:9': 'Flagged', 'Retail:13': 'Pending',
};
const REGION_OVERRIDES = {
  'Institutional:9': 'APAC', 'Institutional:11': 'EMEA', 'HNI:3': 'LATAM', 'HNI:12': 'APAC', 'Retail:13': 'North America',
};

function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

function dateOf(dayOfYear) {
  const d = new Date(Date.UTC(DATA_YEAR, 0, 1 + dayOfYear));
  return d.toISOString().slice(0, 10);
}

function dayIndex(month, day) {
  return Math.round((Date.UTC(DATA_YEAR, month - 1, day) - Date.UTC(DATA_YEAR, 0, 1)) / 86400000);
}

// Amounts in [9000, 10000) are reserved for planted structuring patterns.
function safeAmount(rng, lo, hi) {
  let v = lo + rng() * (hi - lo);
  if (v >= 9000 && v < 10000) v = rng() < 0.5 ? 8000 + rng() * 900 : 10500 + rng() * 4000;
  return Math.round(v * 100) / 100;
}

export function generateDataset(seed = 20251231) {
  const rng = mulberry32(seed);
  const accounts = [];
  let accNo = 1001;
  const segments = [['Institutional', INSTITUTIONAL], ['HNI', HNI], ['Retail', RETAIL]];
  for (const [tier, names] of segments) {
    names.forEach((name, i) => {
      const k = `${tier}:${i}`;
      const r = rng();
      const kyc = KYC_OVERRIDES[k] ?? (r < 0.8 ? 'Verified' : r < 0.93 ? 'Pending' : 'Flagged');
      const region = REGION_OVERRIDES[k] ?? REGIONS[(i + (tier === 'HNI' ? 1 : tier === 'Retail' ? 2 : 0)) % REGIONS.length];
      const riskBase = kyc === 'Flagged' ? 'High' : kyc === 'Pending' ? (rng() < 0.6 ? 'Medium' : 'High') : rng() < 0.65 ? 'Low' : 'Medium';
      accounts.push({ account_id: `ACC-${accNo++}`, client_name: name, tier, kyc_status: kyc, risk_rating: riskBase, region, _key: k });
    });
  }

  const txns = [];
  const push = (acc, day, amount, type, country, flagged) => {
    txns.push({
      account_id: acc.account_id, txn_date: dateOf(day), amount_usd: Math.round(amount * 100) / 100,
      txn_type: type, counterparty_country: country, is_flagged: flagged ? 1 : 0,
    });
  };
  const counterparty = (acc, crossProb) => (rng() < crossProb ? pick(rng, FOREIGN) : pick(rng, REGION_HOME_COUNTRIES[acc.region]));
  const flagFor = (acc, amount, country) => {
    if (ENHANCED_MONITORING_COUNTRIES.includes(country)) return rng() < 0.7;
    if (acc.kyc_status === 'Flagged') return rng() < 0.45;
    if (amount > 1500000) return rng() < 0.3;
    return rng() < 0.03;
  };

  // Background activity.
  for (const acc of accounts) {
    let n; let types; let lo; let hi; let cross;
    if (acc.tier === 'Institutional') { n = 16 + Math.floor(rng() * 8); types = ['Wire', 'Wire', 'FX_Swap', 'FX_Swap', 'Equity_Trade', 'ACH']; lo = 40000; hi = 1400000; cross = 0.45; }
    else if (acc.tier === 'HNI') { n = 10 + Math.floor(rng() * 7); types = ['Wire', 'Equity_Trade', 'FX_Swap', 'ACH', 'Wire']; lo = 5000; hi = 260000; cross = 0.35; }
    else { n = 8 + Math.floor(rng() * 7); types = ['ACH', 'ACH', 'Wire', 'Equity_Trade']; lo = 150; hi = 8800; cross = 0.12; }
    for (let i = 0; i < n; i++) {
      const type = pick(rng, types);
      const amount = safeAmount(rng, lo, hi);
      const country = type === 'ACH' ? pick(rng, REGION_HOME_COUNTRIES[acc.region]) : counterparty(acc, type === 'FX_Swap' ? 0.75 : cross);
      // Keep Institutional Q4 wires controlled by the planted block below.
      let day = Math.floor(rng() * 365);
      if (acc.tier === 'Institutional' && type === 'Wire' && day >= dayIndex(10, 1)) day -= 120;
      push(acc, day, amount, type, country, flagFor(acc, amount, country));
    }
  }

  const byKey = Object.fromEntries(accounts.map((a) => [a._key, a]));

  // Planted: Q4 institutional wires (some clear $500k aggregate, some do not).
  const q4Wires = {
    'Institutional:0': [182000, 245500, 131250.5], 'Institutional:1': [410000, 275000],
    'Institutional:2': [96000, 120400, 88000, 260000], 'Institutional:3': [515000],
    'Institutional:5': [222000, 199000, 150750], 'Institutional:4': [140000, 120000],
    'Institutional:6': [210500], 'Institutional:7': [65000, 70000, 90000],
    'Institutional:9': [480000, 455000], // Pending KYC: excluded by the KYC filter
  };
  Object.entries(q4Wires).forEach(([k, amounts], j) => {
    amounts.forEach((amt, i) => {
      const acc = byKey[k];
      const day = dayIndex(10, 3) + ((j * 11 + i * 23) % 88);
      const country = i % 2 ? pick(rng, FOREIGN.slice(0, 9)) : REGION_HOME_COUNTRIES[acc.region][0];
      push(acc, day, amt, 'Wire', country, false);
    });
  });

  // Planted: structuring (3+ transfers in $9,000-$9,999 within 7 days).
  const structuring = [
    ['Retail:2', 3, 4, [9450, 9820.75, 9610, 9905.4]],
    ['Retail:6', 7, 12, [9100, 9740, 9988]],
    ['HNI:8', 11, 18, [9500, 9650.25, 9799, 9320, 9875]],
  ];
  for (const [k, month, day, amounts] of structuring) {
    const acc = byKey[k];
    amounts.forEach((amt, i) => push(acc, dayIndex(month, day) + Math.min(i * 1 + (i > 2 ? 1 : 0), 6), amt, i % 2 ? 'ACH' : 'Wire', REGION_HOME_COUNTRIES[acc.region][0], i >= 2));
  }
  // Decoy: same band but spread across ~5 weeks => must NOT be detected.
  const decoy = byKey['Retail:11'];
  [[2, 3, 9300], [2, 17, 9550], [3, 8, 9700]].forEach(([m, d, amt]) => push(decoy, dayIndex(m, d), amt, 'ACH', REGION_HOME_COUNTRIES[decoy.region][0], false));

  // Planted: Pending-KYC cross-border FX swap exposure.
  [['Institutional:11', [1250000, 980000, 640000]], ['HNI:12', [210000, 185500]], ['HNI:3', [142000]], ['Institutional:9', [760000, 1120000]]].forEach(([k, amounts]) => {
    const acc = byKey[k];
    amounts.forEach((amt, i) => push(acc, dayIndex(4 + i * 3, 5 + i * 4), amt, 'FX_Swap', pick(rng, FOREIGN.filter((c) => !REGION_HOME_COUNTRIES[acc.region].includes(c))), false));
  });

  // Planted: flagged transfers to enhanced-monitoring jurisdictions.
  [['Institutional:10', 'KY', 2350000], ['Institutional:10', 'VG', 880000], ['HNI:8', 'PA', 145000], ['HNI:1', 'KY', 98000], ['Institutional:4', 'PA', 1320000]].forEach(([k, c, amt], i) => {
    push(byKey[k], dayIndex(5 + i, 9 + i * 3), amt, 'Wire', c, true);
  });

  txns.sort((a, b) => (a.txn_date < b.txn_date ? -1 : a.txn_date > b.txn_date ? 1 : a.account_id.localeCompare(b.account_id)));
  txns.forEach((t, i) => { t.txn_id = `TXN-${String(i + 1).padStart(6, '0')}`; });

  const rules = [
    { rule_id: 'AML-001', regulation: 'AML_BSA', threshold_usd: 10000, description: 'Currency Transaction Report (CTR) threshold: transactions above $10,000 must be reported.' },
    { rule_id: 'AML-002', regulation: 'AML_BSA', threshold_usd: 3000, description: 'Funds-transfer recordkeeping (Travel Rule): originator/beneficiary data retained for transfers of $3,000 or more.' },
    { rule_id: 'AML-003', regulation: 'AML_BSA', threshold_usd: 9000, description: 'Structuring surveillance band: repeated transfers between $9,000 and the CTR threshold within 7 days (31 U.S.C. 5324 pattern).' },
    { rule_id: 'AML-004', regulation: 'AML_BSA', threshold_usd: 500000, description: 'Enhanced Due Diligence trigger: quarterly aggregate wire outflow above $500,000 for a single client (internal policy).' },
    { rule_id: 'AML-005', regulation: 'AML_BSA', threshold_usd: 1000, description: 'Enhanced monitoring: transfers of $1,000 or more to enhanced-monitoring jurisdictions (KY, PA, VG).' },
    { rule_id: 'MIF-001', regulation: 'MiFID_II', threshold_usd: 0, description: 'Transaction reporting (RTS 22): every equity trade must be reported to the competent authority by T+1.' },
    { rule_id: 'MIF-002', regulation: 'MiFID_II', threshold_usd: 50000, description: 'Best-execution review for FX derivative (FX_Swap) tickets of $50,000 or more.' },
    { rule_id: 'MIF-003', regulation: 'MiFID_II', threshold_usd: 1000000, description: 'Large-in-scale equity orders above $1,000,000 qualify for deferred publication.' },
    { rule_id: 'BAS-001', regulation: 'Basel_III', threshold_usd: 15000000, description: 'Large-exposure limit proxy: gross annual exposure to a single counterparty above $15,000,000 (25% of Tier 1, illustrative).' },
    { rule_id: 'BAS-002', regulation: 'Basel_III', threshold_usd: 7500000, description: 'Large-exposure reporting proxy: exposures at or above 10% of Tier 1 capital ($7,500,000, illustrative).' },
  ];

  return { accounts: accounts.map(({ _key, ...a }) => a), transactions: txns, compliance_rules: rules };
}
