import { useState } from 'react';
import { BadgeCheck, Download, Loader2, ShieldX, AlertTriangle } from 'lucide-react';
import { buildAuditRecord } from '../lib/pipeline.js';

function tone(score, blocked) {
  if (blocked) return { ring: 'stroke-rose-500', text: 'text-rose-600 dark:text-rose-400', chip: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900', Icon: ShieldX };
  if (score >= 90) return { ring: 'stroke-emerald-500', text: 'text-emerald-600 dark:text-emerald-400', chip: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900', Icon: BadgeCheck };
  return { ring: 'stroke-amber-500', text: 'text-amber-600 dark:text-amber-400', chip: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900', Icon: AlertTriangle };
}

export default function TrustPanel({ run }) {
  const [busy, setBusy] = useState(false);
  if (!run) return null;
  const { score, grade, components } = run.trust;
  const blocked = run.guardrails.blocked || Boolean(run.execError);
  const t = tone(score, blocked);
  const R = 44;
  const C = 2 * Math.PI * R;

  const exportAudit = async () => {
    setBusy(true);
    try {
      const rec = await buildAuditRecord(run);
      const blob = new Blob([JSON.stringify(rec, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `fintrust-audit-${run.id}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card flex flex-col">
      <div className="card-h">
        <span className="text-[13px] font-semibold">Trust &amp; Audit Score</span>
        <span className="eyebrow">Deterministic</span>
      </div>
      <div className="flex items-center gap-4 px-4 pt-4">
        <div className="relative h-[108px] w-[108px] shrink-0">
          <svg viewBox="0 0 108 108" className="h-full w-full -rotate-90" role="img" aria-label={`Trust score ${score} out of 100`}>
            <circle cx="54" cy="54" r={R} fill="none" strokeWidth="8" className="stroke-slate-200 dark:stroke-slate-800" />
            <circle cx="54" cy="54" r={R} fill="none" strokeWidth="8" strokeLinecap="round" className={`${t.ring} transition-[stroke-dashoffset] duration-700`}
              strokeDasharray={C} strokeDashoffset={C * (1 - score / 100)} />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className={`text-[28px] font-bold leading-none tabular-nums ${t.text}`}>{score}<span className="text-[15px]">%</span></span>
            <span className="mt-1 text-[10px] uppercase tracking-wider text-slate-500">of 100</span>
          </div>
        </div>
        <div className="min-w-0">
          <span className={`pill ${t.chip}`}><t.Icon className="h-3.5 w-3.5" /> {grade}</span>
          <p className="mt-2 text-[12px] leading-relaxed text-slate-500 dark:text-slate-400">
            Computed from verifiable artefacts only (AST, catalog, live FK checks, row keys). No model self-assessment.
          </p>
        </div>
      </div>
      <ul className="space-y-2.5 px-4 py-4">
        {components.map((c) => (
          <li key={c.key} title={c.hint}>
            <div className="flex items-baseline justify-between gap-2 text-[12px]">
              <span className="font-medium text-slate-700 dark:text-slate-300">{c.label}</span>
              <span className="font-mono tabular-nums text-slate-500">{c.points.toFixed(1)}<span className="text-slate-400">/{c.weight}</span></span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              <div className={`h-full rounded-full transition-[width] duration-700 ${c.value >= 0.95 ? 'bg-emerald-500' : c.value >= 0.6 ? 'bg-amber-500' : 'bg-rose-500'}`} style={{ width: `${Math.max(2, c.value * 100)}%` }} />
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">{c.detail}</div>
          </li>
        ))}
      </ul>
      <div className="mt-auto border-t border-slate-200 p-3 dark:border-slate-800">
        <button type="button" className="btn-primary w-full" onClick={exportAudit} disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Export Audit JSON
        </button>
        <p className="mt-1.5 text-center text-[10.5px] text-slate-500">SHA-256 sealed: SQL, result set and full record</p>
      </div>
    </div>
  );
}
