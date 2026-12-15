import { useMemo, useState } from 'react';
import { TableProperties, Lock, BarChart3, Download } from 'lucide-react';
import { fmtCell, fmtUSD, fmtMs, isMoneyCol } from '../lib/format.js';

const LABEL_PREF = ['client_name', 'region', 'tier', 'txn_type', 'counterparty_country', 'kyc_status', 'txn_month', 'rule_id', 'account_id'];

function pickChart(columns, rows, highlight) {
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

function BarChart({ columns, rows, spec }) {
  const [hover, setHover] = useState(null);
  const li = columns.indexOf(spec.label);
  const mi = columns.indexOf(spec.measure);
  const pi = spec.part ? columns.indexOf(spec.part) : -1;
  const data = rows.map((r) => ({ label: String(r[li]), value: Number(r[mi]) || 0, part: pi >= 0 ? Number(r[pi]) || 0 : 0 }));
  const max = Math.max(...data.map((d) => d.value), 1);
  const money = isMoneyCol(spec.measure);
  const fmt = (v) => (money ? fmtUSD(v, true) : v.toLocaleString());
  const rowH = 26;
  return (
    <div className="relative">
      <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] text-slate-500">
        <span className="font-medium text-slate-700 dark:text-slate-300">{spec.measure.replace(/_/g, ' ')} by {spec.label.replace(/_/g, ' ')}</span>
        {spec.part && (
          <>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: 'var(--viz-series-1)' }} />Other KYC</span>
            <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: 'var(--viz-series-2)' }} />{spec.part.replace(/_usd$/, '').replace(/_/g, ' ')}</span>
          </>
        )}
      </div>
      <div className="space-y-[6px]" onMouseLeave={() => setHover(null)}>
        {data.map((d, i) => {
          const w = (d.value / max) * 100;
          const pw = spec.part ? (d.part / max) * 100 : 0;
          return (
            <div key={i} className="grid grid-cols-[minmax(90px,160px)_1fr] items-center gap-3" style={{ height: rowH - 6 }}
              onMouseEnter={() => setHover(i)}>
              <span className="truncate text-right text-[11.5px] text-slate-600 dark:text-slate-400" title={d.label}>{d.label}</span>
              <div className="relative flex h-full items-center">
                <div className="flex h-[14px] items-center gap-[2px]" style={{ width: `${Math.max(w, 0.8)}%` }}>
                  <div className="h-full rounded-l-[2px]" style={{ width: `${((d.value - d.part) / d.value) * 100 || 0}%`, background: 'var(--viz-series-1)', borderRadius: pw ? '2px 0 0 2px' : '2px 4px 4px 2px', opacity: hover === null || hover === i ? 1 : 0.55 }} />
                  {pw > 0 && <div className="h-full" style={{ width: `${(d.part / d.value) * 100}%`, background: 'var(--viz-series-2)', borderRadius: '0 4px 4px 0', opacity: hover === null || hover === i ? 1 : 0.55 }} />}
                </div>
                <span className="ml-2 font-mono text-[11px] tabular-nums text-slate-600 dark:text-slate-400">{fmt(d.value)}</span>
              </div>
            </div>
          );
        })}
      </div>
      {hover !== null && (
        <div className="pointer-events-none absolute right-2 top-0 z-10 rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11.5px] shadow-lg dark:border-slate-700 dark:bg-slate-900">
          <div className="font-semibold">{data[hover].label}</div>
          <div className="text-slate-500">{spec.measure.replace(/_/g, ' ')}: <span className="font-mono text-slate-800 dark:text-slate-200">{money ? fmtUSD(data[hover].value) : data[hover].value.toLocaleString()}</span></div>
          {spec.part && <div className="text-slate-500">{spec.part.replace(/_/g, ' ')}: <span className="font-mono text-slate-800 dark:text-slate-200">{fmtUSD(data[hover].part)}</span></div>}
        </div>
      )}
    </div>
  );
}

const BADGE = {
  Verified: 'text-emerald-700 bg-emerald-50 dark:text-emerald-300 dark:bg-emerald-950/50',
  Pending: 'text-amber-800 bg-amber-50 dark:text-amber-300 dark:bg-amber-950/50',
  Flagged: 'text-rose-700 bg-rose-50 dark:text-rose-300 dark:bg-rose-950/50',
  BREACH: 'text-rose-700 bg-rose-50 dark:text-rose-300 dark:bg-rose-950/50',
  WATCH: 'text-amber-800 bg-amber-50 dark:text-amber-300 dark:bg-amber-950/50',
  WITHIN: 'text-emerald-700 bg-emerald-50 dark:text-emerald-300 dark:bg-emerald-950/50',
  High: 'text-rose-700 bg-rose-50 dark:text-rose-300 dark:bg-rose-950/50',
  Medium: 'text-amber-800 bg-amber-50 dark:text-amber-300 dark:bg-amber-950/50',
  Low: 'text-emerald-700 bg-emerald-50 dark:text-emerald-300 dark:bg-emerald-950/50',
};

function Cell({ col, v, masked }) {
  if (col === 'evidence_ids' && v) {
    const ids = String(v).split(',');
    return (
      <span className="flex flex-wrap gap-1" title={ids.join(', ')}>
        {ids.slice(0, 3).map((id) => <span key={id} className="rounded bg-slate-100 px-1 font-mono text-[10.5px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">{id}</span>)}
        {ids.length > 3 && <span className="text-[10.5px] text-slate-500">+{ids.length - 3}</span>}
      </span>
    );
  }
  if (BADGE[v] && ['kyc_status', 'limit_status', 'risk_rating'].includes(col)) return <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${BADGE[v]}`}>{v}</span>;
  if (col === 'is_flagged') return v ? <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">FLAGGED</span> : <span className="text-slate-400">—</span>;
  if (col === 'client_name' && masked) return <span className="inline-flex items-center gap-1 text-slate-500"><Lock className="h-3 w-3 text-amber-500" />{v}</span>;
  return fmtCell(col, v);
}

export default function ResultsPanel({ run }) {
  const res = run?.result;
  const spec = useMemo(() => (res ? pickChart(res.columns, res.rows, run.plan.highlight) : null), [res, run]);
  if (!run || !res) return null;
  const { columns, rows } = res;
  const numericRight = columns.map((c, i) => rows.length && typeof rows[0][i] === 'number');
  const measureCol = spec?.measure || columns.find((c, i) => isMoneyCol(c) && numericRight[i] && !/threshold|limit/.test(c));
  const mi = columns.indexOf(measureCol);
  const total = mi >= 0 ? rows.reduce((s, r) => s + (Number(r[mi]) || 0), 0) : null;
  const accounts = new Set(run.citations.flat().filter((c) => c.table === 'accounts').map((c) => c.id));
  const txns = new Set(run.citations.flat().filter((c) => c.table === 'transactions').map((c) => c.id));
  const hi = run.plan.highlight;

  const kpis = [
    { label: 'Rows returned', value: rows.length.toLocaleString() },
    measureCol && { label: `Σ ${measureCol.replace(/_/g, ' ')}`, value: isMoneyCol(measureCol) ? fmtUSD(total, true) : total.toLocaleString() },
    { label: 'Accounts cited', value: accounts.size.toLocaleString() },
    { label: 'Transactions cited', value: txns.size.toLocaleString() },
    { label: 'PII cells masked', value: run.masked.toLocaleString(), warn: run.masked > 0 },
    { label: 'Execution', value: fmtMs(run.execMs) },
  ].filter(Boolean);

  const exportCsv = () => {
    const esc = (v) => (v == null ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    const csv = [columns.join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    a.download = `fintrust-result-${run.id}.csv`;
    a.click();
  };

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        {kpis.map((k) => (
          <div key={k.label} className="card px-3.5 py-3">
            <div className="eyebrow truncate !normal-case !tracking-normal" title={k.label}>{k.label}</div>
            <div className={`mt-1 text-[19px] font-semibold tabular-nums ${k.warn ? 'text-amber-600 dark:text-amber-400' : ''}`}>{k.value}</div>
          </div>
        ))}
      </div>
      <div className={`grid gap-3 ${spec ? 'xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]' : ''}`}>
        {spec && (
          <div className="card">
            <div className="card-h"><div className="flex items-center gap-2"><BarChart3 className="h-4 w-4 text-teal-500" /><span className="text-[13px] font-semibold">Instant visualization</span></div></div>
            <div className="p-4"><BarChart columns={columns} rows={rows} spec={spec} /></div>
          </div>
        )}
        <div className="card min-w-0">
          <div className="card-h">
            <div className="flex items-center gap-2"><TableProperties className="h-4 w-4 text-teal-500" /><span className="text-[13px] font-semibold">Result set</span><span className="text-[11.5px] text-slate-500">· {rows.length} rows · every row bound to source keys</span></div>
            <button type="button" className="btn-ghost !px-2 !py-1 text-xs" onClick={exportCsv} disabled={!rows.length}><Download className="h-3.5 w-3.5" /> CSV</button>
          </div>
          {rows.length ? (
            <div className="scroll-thin max-h-[440px] overflow-auto">
              <table className="w-full border-collapse text-[12px]">
                <thead className="sticky top-0 z-[1] bg-slate-50 dark:bg-slate-900">
                  <tr>
                    <th className="border-b border-slate-200 px-3 py-2 text-left font-semibold text-slate-500 dark:border-slate-800">#</th>
                    {columns.map((c, i) => (
                      <th key={c} className={`whitespace-nowrap border-b border-slate-200 px-3 py-2 font-mono text-[11px] font-semibold text-slate-600 dark:border-slate-800 dark:text-slate-300 ${numericRight[i] ? 'text-right' : 'text-left'} ${hi && c.startsWith(hi) ? 'bg-amber-100/70 dark:bg-amber-900/30' : ''}`}>{c}</th>
                    ))}
                    <th className="border-b border-slate-200 px-3 py-2 text-left font-semibold text-slate-500 dark:border-slate-800">Sources</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, ri) => {
                    const nameIdx = columns.indexOf('client_name');
                    const masked = nameIdx >= 0 && String(r[nameIdx]).includes('•');
                    return (
                      <tr key={ri} className="border-b border-slate-100 hover:bg-slate-50 dark:border-slate-800/60 dark:hover:bg-slate-800/30">
                        <td className="px-3 py-1.5 font-mono text-[11px] text-slate-400">{ri + 1}</td>
                        {r.map((v, ci) => (
                          <td key={ci} className={`whitespace-nowrap px-3 py-1.5 ${numericRight[ci] ? 'text-right font-mono tabular-nums' : ''} ${v === null ? 'text-rose-500' : ''} ${hi && columns[ci].startsWith(hi) && Number(v) > 0 ? 'bg-amber-50 font-semibold text-amber-800 dark:bg-amber-900/20 dark:text-amber-300' : ''}`}>
                            <Cell col={columns[ci]} v={v} masked={masked} />
                          </td>
                        ))}
                        <td className="px-3 py-1.5 text-[11px] text-slate-500" title={run.citations[ri].map((c) => `${c.table}#${c.id}`).join('\n')}>
                          [{run.citations[ri].length}] {run.citations[ri][0] ? `${run.citations[ri][0].table}#${run.citations[ri][0].id}` : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-8 text-center text-[13px] text-slate-500">Query executed successfully and returned no rows.</div>
          )}
        </div>
      </div>
    </div>
  );
}
