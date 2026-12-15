export const isMoneyCol = (c) => /(_usd$|volume|exposure|threshold|limit)/i.test(c) && !/pct|count|status|multiple/i.test(c);
export const isPctCol = (c) => /pct|percent/i.test(c);

export function fmtUSD(v, compact = false) {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
  const n = Number(v);
  if (compact) {
    const a = Math.abs(n);
    if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
    if (a >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
    if (a >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  }
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: n % 1 ? 2 : 0 });
}

export function fmtCell(col, v) {
  if (v === null || v === undefined) return 'NULL';
  if (isMoneyCol(col) && typeof v === 'number') return fmtUSD(v);
  if (isPctCol(col) && typeof v === 'number') return `${v.toFixed(1)}%`;
  if (typeof v === 'number') return Number.isInteger(v) ? v.toLocaleString('en-US') : v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return String(v);
}

export const fmtMs = (ms) => (ms < 0.1 ? "<0.1ms" : `${ms.toFixed(ms < 10 ? 1 : 0)}ms`);
