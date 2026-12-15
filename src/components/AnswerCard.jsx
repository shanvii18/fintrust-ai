import { useState } from 'react';
import { BadgeCheck, ShieldX, AlertTriangle, Download, FileJson, Loader2, Lock, ArrowRight, XCircle } from 'lucide-react';
import ResultsPanel, { answerStats, exportCsv } from './ResultsPanel.jsx';
import { buildAuditRecord } from '../lib/pipeline.js';
import { headline } from '../lib/summary.js';

function status(run) {
  if (run.guardrails.blocked) return { label: 'Blocked by safety checks', Icon: ShieldX, cls: 'text-rose-700 bg-rose-50 dark:text-rose-300 dark:bg-rose-950/50' };
  if (run.execError) return { label: 'Query failed', Icon: AlertTriangle, cls: 'text-rose-700 bg-rose-50 dark:text-rose-300 dark:bg-rose-950/50' };
  if (run.trust.score >= 90) return { label: 'Verified answer', Icon: BadgeCheck, cls: 'text-emerald-700 bg-emerald-50 dark:text-emerald-300 dark:bg-emerald-950/50' };
  return { label: 'Needs analyst review', Icon: AlertTriangle, cls: 'text-amber-800 bg-amber-50 dark:text-amber-300 dark:bg-amber-950/50' };
}

export default function AnswerCard({ run, onOpenTab }) {
  const [busy, setBusy] = useState(false);
  const s = status(run);
  const blocked = run.guardrails.blocked;
  const ok = !blocked && !run.execError;
  const scoreCls = blocked ? 'text-rose-600 dark:text-rose-400' : run.trust.score >= 90 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400';

  const exportAudit = async () => {
    setBusy(true);
    try {
      const rec = await buildAuditRecord(run);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(rec, null, 2)], { type: 'application/json' }));
      a.download = `fintrust-audit-${run.id}.json`;
      a.click();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card step-in p-5 sm:p-6" aria-live="polite">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12.5px] font-medium ${s.cls}`}><s.Icon className="h-4 w-4" />{s.label}</span>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => onOpenTab('trust')} className="rounded-lg px-2 py-1 text-[13px] text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" title="How the trust score is calculated">
            Trust score <b className={`tabular-nums ${scoreCls}`}>{run.trust.score}%</b>
          </button>
          {ok && <button type="button" className="btn-ghost !px-2.5 !py-1 text-[12.5px]" onClick={() => exportCsv(run)} disabled={!run.result.rows.length}><Download className="h-3.5 w-3.5" /> CSV</button>}
          <button type="button" className="btn-ghost !px-2.5 !py-1 text-[12.5px]" onClick={exportAudit} disabled={busy} title="Download a SHA-256 sealed audit record">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileJson className="h-3.5 w-3.5" />} Audit JSON
          </button>
        </div>
      </div>

      <h2 className="mt-4 text-[22px] font-semibold tracking-tight">{headline(run)}</h2>

      {blocked && (
        <>
          <p className="mt-1 text-[14px] text-slate-600 dark:text-slate-400">No SQL was run. These rules stopped the request:</p>
          <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
            {run.guardrails.blockers.map((c) => (
              <li key={c.id} className="flex gap-3 py-3">
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                <div>
                  <div className="text-[14px] font-medium">{c.name}</div>
                  <p className="mt-0.5 text-[13px] leading-relaxed text-slate-500 dark:text-slate-400">{c.detail}</p>
                </div>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => onOpenTab('sql')} className="mt-4 inline-flex items-center gap-1 text-[13px] font-medium text-teal-700 hover:underline dark:text-teal-400">
            See the SQL that was stopped <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </>
      )}

      {run.execError && !blocked && <p className="mt-2 text-[14px] text-rose-600 dark:text-rose-400">{run.execError}</p>}

      {ok && (
        <>
          <dl className="mt-4 flex flex-wrap gap-x-10 gap-y-3">
            {answerStats(run).map((k) => (
              <div key={k.label}>
                <dt className="text-[12.5px] text-slate-500">{k.label}</dt>
                <dd className="text-[22px] font-semibold tabular-nums">{k.value}</dd>
              </div>
            ))}
          </dl>
          {run.masked > 0 && (
            <p className="mt-3 flex items-center gap-1.5 text-[12.5px] text-slate-500">
              <Lock className="h-3.5 w-3.5" /> {run.masked} client name{run.masked === 1 ? ' is' : 's are'} hidden because their KYC isn't verified.
            </p>
          )}
          <div className="mt-6"><ResultsPanel run={run} /></div>
        </>
      )}
    </section>
  );
}
