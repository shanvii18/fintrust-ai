import { useState } from 'react';
import { ShieldCheck, ShieldX, CheckCircle2, XCircle, Wrench, Lock, MinusCircle, ChevronDown } from 'lucide-react';

const STATUS = {
  pass: { Icon: CheckCircle2, cls: 'text-emerald-500', label: 'Pass' },
  fail: { Icon: XCircle, cls: 'text-rose-500', label: 'Fail' },
  remediated: { Icon: Wrench, cls: 'text-sky-500', label: 'Auto-fixed' },
  enforced: { Icon: Lock, cls: 'text-sky-500', label: 'Enforced' },
  skipped: { Icon: MinusCircle, cls: 'text-slate-400', label: 'Skipped' },
};

function CheckRow({ c }) {
  const s = STATUS[c.status] ?? STATUS.skipped;
  return (
    <li className="flex gap-2.5 py-2">
      <s.Icon className={`mt-0.5 h-4 w-4 shrink-0 ${s.cls}`} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className="font-mono text-[11px] text-slate-500">{c.id}</span>
          <span className="text-[12.5px] font-medium">{c.name}</span>
          <span className={`text-[11px] font-semibold ${s.cls}`}>{s.label}</span>
        </div>
        <div className="text-[11.5px] text-slate-500 dark:text-slate-400">{c.detail}</div>
        <div className="text-[10.5px] text-slate-400 dark:text-slate-500">{c.ref}</div>
      </div>
    </li>
  );
}

export default function GuardrailPanel({ run }) {
  const [open, setOpen] = useState(false);
  if (!run) return null;
  const { checks, blockers, blocked } = run.guardrails;

  if (blocked) {
    return (
      <div className="card overflow-hidden border-rose-300 dark:border-rose-900/80">
        <div className="flex items-start gap-3 bg-rose-50 px-4 py-3 dark:bg-rose-950/40">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-rose-600 text-white"><ShieldX className="h-5 w-5" /></div>
          <div>
            <div className="text-[14px] font-semibold text-rose-700 dark:text-rose-300">Safety Guardrail Blocker: execution refused</div>
            <div className="text-[12px] text-rose-700/80 dark:text-rose-300/80">
              {blockers.length} polic{blockers.length > 1 ? 'ies' : 'y'} stopped this request. No SQL touched the database; the attempt is recorded in the audit log.
            </div>
          </div>
        </div>
        <ul className="divide-y divide-rose-100 px-4 dark:divide-rose-950">
          {blockers.map((c) => (
            <li key={c.id} className="py-2.5">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="rounded bg-rose-600 px-1.5 py-px font-mono text-[10.5px] font-semibold text-white">{c.id}</span>
                <span className="text-[13px] font-semibold">{c.name}</span>
                <span className="text-[11px] text-slate-500">{c.layer === 'prompt' ? 'Prompt-policy layer' : 'SQL AST layer'} · {c.ref}</span>
              </div>
              <p className="mt-1 text-[12.5px] leading-relaxed text-slate-600 dark:text-slate-300">{c.detail}</p>
            </li>
          ))}
        </ul>
        <button type="button" onClick={() => setOpen(!open)} className="flex w-full items-center justify-between border-t border-rose-100 px-4 py-2 text-[12px] text-slate-500 hover:bg-slate-50 dark:border-rose-950 dark:hover:bg-slate-900">
          All {checks.length} policy evaluations <ChevronDown className={`h-4 w-4 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        {open && <ul className="divide-y divide-slate-100 px-4 dark:divide-slate-800">{checks.map((c) => <CheckRow key={c.id} c={c} />)}</ul>}
      </div>
    );
  }

  return (
    <div className="card">
      <div className="card-h">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-500" />
          <span className="text-[13px] font-semibold">Safety &amp; Policy Guardrails</span>
        </div>
        <span className="pill border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">{checks.length} / {checks.length} cleared</span>
      </div>
      <ul className="scroll-thin max-h-[360px] divide-y divide-slate-100 overflow-auto px-4 dark:divide-slate-800">
        {checks.map((c) => <CheckRow key={c.id} c={c} />)}
      </ul>
    </div>
  );
}
