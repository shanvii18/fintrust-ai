import { useMemo, useState } from 'react';
import { Lock } from 'lucide-react';
import { fmtCell, fmtUSD, isMoneyCol } from '../lib/format.js';
import { humanize } from '../lib/summary.js';

const LABEL_PREF = ['client_name', 'region', 'tier', 'txn_type', 'counterparty_country', 'kyc_status', 'txn_month', 'rule_id', 'account_id'];
const SOURCE_COLS = ['txn_id', 'account_id', 'evidence_ids'];

export function pickChart(columns, rows, highlight) {
  if (rows.length < 2 || rows.length > 30) return null;
  const label = LABEL_PREF.find((c) => columns.includes(c));
  if (!label) return null;
  const numeric = columns.filter((c, i) => typeof rows[0][i] === 'number');
  const measure = numeric.find((c) => isMoneyCol(c) && !/threshold|limit|exposure_usd$/.test(c) && /volume|total|gross|window_total|avg/.test(c))
    || numeric.find((c) => isMoneyCol(c) && !/threshold|limit/.test(c))
    || numeric.find((c) => /count|txn_in_window/.test(c));
  if (!measure) return null;
  const part = highlight ? columns.find((c) => c.startsWith(highlight) && c.endsWith('_exposure_usd')) : null;
  return { label, measure, part };
}

// total_wire_usd -> "Total wire", fx_volume_usd -> "Total FX volume", txn_count -> "Total txn count"
function totalLabel(col) {
  const h = humanize(col).replace(/ \(USD\)$/, '');
  if (/^total\b/i.test(h)) return h;
  return `Total ${/^[A-Z][a-z]/.test(h) ? h.charAt(0).toLowerCase() + h.slice(1) : h}`;
}

/** Key numbers for the answer header: results, the main total, and how many source records back them. */
export function answerStats(run) {
  const { columns, rows } = run.result;
  const spec = pickChart(columns, rows, run.plan.highlight);
  const numeric = columns.map((c, i) => rows.length && typeof rows[0][i] === 'number');
  const measure = spec?.measure || columns.find((c, i) => isMoneyCol(c) && numeric[i] && !/threshold|limit/.test(c));
  const mi = columns.indexOf(measure);
  const total = mi >= 0 ? rows.reduce((s, r) => s + (Number(r[mi]) || 0), 0) : null;
  const sources = new Set(run.citations.flat().map((c) => `${c.table}#${c.id}`)).size;
  return [
    { label: 'Results', value: rows.length.toLocaleString() },
    measure && { label: totalLabel(measure), value: isMoneyCol(measure) ? fmtUSD(total, true) : total.toLocaleString() },
    { label: 'Source records cited', value: sources.toLocaleString() },
  ].filter(Boolean);
}

function BarChart({ columns, rows, spec }) {
  const [hover, setHover] = useState(null);
  const li = columns.indexOf(spec.label);
  const mi = columns.indexOf(spec.measure);
  const pi = spec.part ? columns.indexOf(spec.part) : -1;
  const data = rows.map((r) => ({ label: String(r[li]), value: Number(r[mi]) || 0, part: pi >= 0 ? Number(r[pi]) || 0 : 0 }));
  const max = Math.max(...data.map((d) => d.value), 1);
  const money = isMoneyCol(spec.measure);
  const fmt = (v) => (money ? fmtUSD(v, true) : v.toLocaleString());
  return (
    <figure className="relative">
      <figcaption className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-slate-500">
        <span className="font-medium text-slate-700 dark:text-slate-300">{humanize(spec.measure)} by {humanize(spec.label).toLowerCase()}</span>
        {spec.part && (
          <>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: 'var(--viz-series-1)' }} />Other KYC</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: 'var(--viz-series-2)' }} />{humanize(spec.part.replace(/_exposure_usd$/, '')).replace(/^(?!.*KYC).*$/, '$& KYC')}</span>
          </>
        )}
      </figcaption>
      <div className="space-y-1.5" onMouseLeave={() => setHover(null)}>
        {data.map((d, i) => {
          const w = (d.value / max) * 100;
          const pw = spec.part ? (d.part / max) * 100 : 0;
          const dim = hover !== null && hover !== i ? 0.5 : 1;
          return (
            <div key={i} className="grid h-6 grid-cols-[minmax(90px,170px)_1fr] items-center gap-3" onMouseEnter={() => setHover(i)}>
              <span className="truncate text-right text-[12px] text-slate-600 dark:text-slate-400" title={d.label}>{d.label}</span>
              <div className="flex h-full items-center">
                <div className="flex h-3.5 items-center gap-[2px]" style={{ width: `${Math.max(w, 0.8)}%` }}>
                  <div className="h-full" style={{ width: `${((d.value - d.part) / d.value) * 100 || 0}%`, background: 'var(--viz-series-1)', borderRadius: pw ? '2px 0 0 2px' : '2px 4px 4px 2px', opacity: dim }} />
                  {pw > 0 && <div className="h-full" style={{ width: `${(d.part / d.value) * 100}%`, background: 'var(--viz-series-2)', borderRadius: '0 4px 4px 0', opacity: dim }} />}
                </div>
                <span className="ml-2 font-mono text-[11.5px] tabular-nums text-slate-600 dark:text-slate-400">{fmt(d.value)}</span>
              </div>
            </div>
          );
        })}
      </div>
      {hover !== null && (
        <div className="pointer-events-none absolute right-0 top-0 z-10 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[12px] shadow-lg dark:border-slate-700 dark:bg-slate-900">
          <div className="font-semibold">{data[hover].label}</div>
          <div className="text-slate-500">{humanize(spec.measure)}: <span className="font-mono text-slate-800 dark:text-slate-200">{money ? fmtUSD(data[hover].value) : data[hover].value.toLocaleString()}</span></div>
          {spec.part && <div className="text-slate-500">{humanize(spec.part)}: <span className="font-mono text-slate-800 dark:text-slate-200">{fmtUSD(data[hover].part)}</span></div>}
        </div>
      )}
    </figure>
  );
}

const GOOD = 'text-emerald-700 bg-emerald-50 dark:text-emerald-300 dark:bg-emerald-950/50';
const WARN = 'text-amber-800 bg-amber-50 dark:text-amber-300 dark:bg-amber-950/50';
const BAD = 'text-rose-700 bg-rose-50 dark:text-rose-300 dark:bg-rose-950/50';
const BADGE = { Verified: GOOD, Pending: WARN, Flagged: BAD, BREACH: BAD, WATCH: WARN, WITHIN: GOOD, High: BAD, Medium: WARN, Low: GOOD };

function Cell({ col, v, masked }) {
  if (col === 'evidence_ids' && v) {
    const ids = String(v).split(',');
    return <span className="font-mono text-[11.5px] text-slate-500" title={ids.join(', ')}>{ids[0]}{ids.length > 1 ? ` +${ids.length - 1}` : ''}</span>;
  }
  if (BADGE[v] && ['kyc_status', 'limit_status', 'risk_rating'].includes(col)) return <span className={`rounded px-1.5 py-0.5 text-[11.5px] font-medium ${BADGE[v]}`}>{v}</span>;
  if (col === 'is_flagged') return v ? <span className={`rounded px-1.5 py-0.5 text-[11.5px] font-medium ${BAD}`}>Flagged</span> : <span className="text-slate-400">—</span>;
  if (col === 'client_name' && masked) return <span className="inline-flex items-center gap-1 text-slate-500" title="Hidden: KYC not verified"><Lock className="h-3 w-3" />{v}</span>;
  return fmtCell(col, v);
}

export default function ResultsPanel({ run }) {
  const res = run?.result;
  const spec = useMemo(() => (res ? pickChart(res.columns, res.rows, run.plan.highlight) : null), [res, run]);
  if (!run || !res) return null;
  const { columns, rows } = res;
  const numeric = columns.map((c, i) => rows.length && typeof rows[0][i] === 'number');
  const hi = run.plan.highlight;
  const showSources = !columns.some((c) => SOURCE_COLS.includes(c));
  const nameIdx = columns.indexOf('client_name');

  if (!rows.length) return <div className="py-10 text-center text-[13.5px] text-slate-500">The query ran successfully but no records matched.</div>;

  return (
    <div className="space-y-6">
      {spec && <BarChart columns={columns} rows={rows} spec={spec} />}
      <div className="scroll-thin max-h-[460px] overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
        <table className="w-full border-collapse text-[13px]">
          <thead className="sticky top-0 z-[1] bg-slate-50 dark:bg-slate-900">
            <tr>
              {columns.map((c, i) => (
                <th key={c} className={`whitespace-nowrap border-b border-slate-200 px-3 py-2 text-[12px] font-medium text-slate-500 dark:border-slate-800 ${numeric[i] ? 'text-right' : 'text-left'}`}>{humanize(c)}</th>
              ))}
              {showSources && <th className="border-b border-slate-200 px-3 py-2 text-left text-[12px] font-medium text-slate-500 dark:border-slate-800">Source</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, ri) => {
              const masked = nameIdx >= 0 && String(r[nameIdx]).includes('•');
              return (
                <tr key={ri} className="border-b border-slate-100 last:border-0 hover:bg-slate-50 dark:border-slate-800/60 dark:hover:bg-slate-800/30">
                  {r.map((v, ci) => (
                    <td key={ci} className={`whitespace-nowrap px-3 py-2 ${numeric[ci] ? 'text-right font-mono text-[12.5px] tabular-nums' : ''} ${hi && columns[ci].startsWith(hi) && Number(v) > 0 ? 'font-semibold text-amber-700 dark:text-amber-300' : ''}`}>
                      <Cell col={columns[ci]} v={v} masked={masked} />
                    </td>
                  ))}
                  {showSources && (
                    <td className="px-3 py-2 font-mono text-[11.5px] text-slate-500" title={run.citations[ri].map((c) => `${c.table}#${c.id}`).join('\n')}>
                      {run.citations[ri][0] ? run.citations[ri][0].id : '—'}{run.citations[ri].length > 1 ? ` +${run.citations[ri].length - 1}` : ''}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function exportCsv(run) {
  const { columns, rows } = run.result;
  const esc = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const csv = [columns.join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = `fintrust-result-${run.id}.csv`;
  a.click();
}
