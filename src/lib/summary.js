// Plain-language helpers for the answer view: column headers and a one-line headline.

const WORDS = { id: 'ID', ids: 'IDs', usd: 'USD', kyc: 'KYC', txn: 'Txn', aml: 'AML', fx: 'FX', pct: '%', hni: 'HNI' };

/** amount_usd -> "Amount (USD)", kyc_status -> "KYC status", evidence_ids -> "Evidence IDs" */
export function humanize(col) {
  const parts = String(col).split('_');
  const usd = parts[parts.length - 1] === 'usd' && parts.length > 1;
  const words = (usd ? parts.slice(0, -1) : parts).map((w, i) => {
    const lw = w.toLowerCase();
    if (WORDS[lw]) return WORDS[lw];
    return i === 0 ? lw.charAt(0).toUpperCase() + lw.slice(1) : lw;
  });
  return words.join(' ') + (usd ? ' (USD)' : '');
}

const NOUNS = [
  ['txn_id', 'transaction', 'transactions'],
  ['client_name', 'client', 'clients'],
  ['account_id', 'account', 'accounts'],
  ['counterparty_country', 'country', 'countries'],
  ['region', 'region', 'regions'],
  ['txn_type', 'transaction type', 'transaction types'],
  ['rule_id', 'rule', 'rules'],
];

/** One-line headline describing the outcome of a run. */
export function headline(run) {
  if (run.guardrails.blocked) return 'Blocked before touching any data';
  if (run.execError) return 'The query could not be run';
  const { columns, rows } = run.result;
  if (!rows.length) return 'No matching records found';
  const [, one, many] = NOUNS.find(([c]) => columns.includes(c)) ?? [null, 'result', 'results'];
  return `Found ${rows.length.toLocaleString()} ${rows.length === 1 ? one : many}`;
}
