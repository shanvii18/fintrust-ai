import { Network, FileCode2, ShieldCheck, Database, Loader2, CheckCircle2, XCircle, MinusCircle, ShieldX } from 'lucide-react';
import { fmtMs } from '../lib/format.js';

const ICONS = { link: Network, generate: FileCode2, guard: ShieldCheck, execute: Database };

function StatusIcon({ status }) {
  if (status === 'done') return <CheckCircle2 className="h-4 w-4 text-emerald-500" />;
  if (status === 'blocked') return <ShieldX className="h-4 w-4 text-rose-500" />;
  if (status === 'failed') return <XCircle className="h-4 w-4 text-rose-500" />;
  if (status === 'skipped') return <MinusCircle className="h-4 w-4 text-slate-400" />;
  return <Loader2 className="h-4 w-4 animate-spin text-teal-500" />;
}

function Body({ step }) {
  const d = step.detail;
  if (step.key === 'link') {
    return (
      <>
        <div className="text-[12.5px] font-medium text-slate-800 dark:text-slate-200">{d.intentLabel}</div>
        <div className="mt-1 flex items-center gap-2 text-[11.5px] text-slate-500">
          <span className="font-mono">{d.intent}</span>·<span>{Math.round(d.confidence * 100)}% confidence</span>
        </div>
        <div className="mt-2 flex flex-wrap gap-1">
          {d.entities.slice(0, 6).map((e, i) => (
            <span key={i} title={`${e.span} → ${e.node}${e.value != null ? ` = ${e.value}` : ''}`}
              className={`pill ${e.kind === 'unknown' ? 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300' : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300'}`}>
              {e.span.length > 18 ? `${e.span.slice(0, 17)}…` : e.span}
            </span>
          ))}
          {d.entities.length > 6 && <span className="pill border-transparent text-slate-500">+{d.entities.length - 6}</span>}
          {!d.entities.length && <span className="text-[11.5px] text-amber-600 dark:text-amber-400">No entities linked</span>}
        </div>
      </>
    );
  }
  if (step.key === 'generate') {
    return (
      <>
        <div className="text-[12.5px] font-medium text-slate-800 dark:text-slate-200">{d.generator}</div>
        <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11.5px] text-slate-500">
          <dt>Statement</dt><dd className={`font-mono ${d.statementTypes.some((t) => t !== 'select') ? 'text-rose-500' : 'text-slate-700 dark:text-slate-300'}`}>{d.statementTypes.join(' + ').toUpperCase() || '—'}</dd>
          <dt>Tables</dt><dd className="font-mono text-slate-700 dark:text-slate-300">{d.tables.length}</dd>
          <dt>Equi-joins</dt><dd className="font-mono text-slate-700 dark:text-slate-300">{d.joins.length}</dd>
          <dt>Functions</dt><dd className="truncate font-mono text-slate-700 dark:text-slate-300" title={d.functions.join(', ')}>{d.functions.length}</dd>
        </dl>
        {d.parseError && <div className="mt-1 text-[11.5px] text-rose-500">{d.parseError}</div>}
      </>
    );
  }
  if (step.key === 'guard') {
    const fails = d.checks.filter((c) => c.status === 'fail').length;
    const passes = d.checks.filter((c) => c.status === 'pass').length;
    const fixes = d.checks.filter((c) => c.status === 'remediated' || c.status === 'enforced').length;
    return (
      <>
        <div className={`text-[12.5px] font-semibold ${fails ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
          {fails ? `BLOCKED · ${fails} polic${fails > 1 ? 'ies' : 'y'} violated` : 'All policies satisfied'}
        </div>
        <div className="mt-1.5 flex gap-3 text-[11.5px] text-slate-500">
          <span><b className="text-emerald-600 dark:text-emerald-400">{passes}</b> pass</span>
          <span><b className="text-sky-600 dark:text-sky-400">{fixes}</b> auto-enforced</span>
          <span><b className="text-rose-600 dark:text-rose-400">{fails}</b> fail</span>
        </div>
        <div className="mt-2 flex gap-0.5">
          {d.checks.map((c) => (
            <span key={c.id} title={`${c.id} ${c.name}: ${c.status}`} className={`h-1.5 flex-1 rounded-full ${c.status === 'fail' ? 'bg-rose-500' : c.status === 'pass' ? 'bg-emerald-500' : c.status === 'skipped' ? 'bg-slate-300 dark:bg-slate-700' : 'bg-sky-500'}`} />
          ))}
        </div>
      </>
    );
  }
  if (step.status === 'skipped') return <div className="text-[12.5px] text-slate-500">{d.reason}</div>;
  if (step.status === 'failed') return <div className="text-[12px] text-rose-500">{d.error}</div>;
  return (
    <>
      <div className="text-[12.5px] font-medium text-slate-800 dark:text-slate-200">{d.rows.toLocaleString()} row{d.rows === 1 ? '' : 's'} · {d.citations} source citations</div>
      <dl className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11.5px] text-slate-500">
        <dt>PII masked</dt><dd className="font-mono text-slate-700 dark:text-slate-300">{d.masked} cell{d.masked === 1 ? '' : 's'}</dd>
        <dt>FK checks</dt><dd className="font-mono text-slate-700 dark:text-slate-300">{d.edges.filter((e) => e.kind === 'foreign-key').length} · {d.edges.reduce((n, e) => n + e.orphans + e.nulls, 0)} orphans</dd>
      </dl>
    </>
  );
}

export default function TraceTimeline({ run, revealed, running }) {
  const steps = run?.steps ?? [];
  const placeholders = [
    { key: 'link', title: 'Intent & Entity Linking', subtitle: 'Knowledge-graph schema mapping' },
    { key: 'generate', title: 'Read-only SQL Generation', subtitle: 'AST-validated' },
    { key: 'guard', title: 'Safety & Policy Guardrail Check', subtitle: 'Prompt + AST policies' },
    { key: 'execute', title: 'Deterministic Execution & Citation Binding', subtitle: 'In-browser SQLite (WASM)' },
  ];
  return (
    <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-4">
      {placeholders.map((ph, i) => {
        const step = steps[i];
        const shown = step && i < revealed;
        const Icon = ICONS[ph.key];
        const tone = !shown ? '' : step.status === 'blocked' || step.status === 'failed' ? 'border-rose-300 dark:border-rose-900/80' : step.status === 'skipped' ? 'opacity-70' : '';
        return (
          <div key={ph.key} className={`card relative p-3.5 ${tone}`}>
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-md bg-slate-100 text-[11px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">{i + 1}</span>
                <Icon className="h-4 w-4 text-slate-400" />
              </div>
              <div className="flex items-center gap-1.5">
                {shown && <span className="font-mono text-[10.5px] text-slate-400">{fmtMs(step.ms)}</span>}
                {shown ? <StatusIcon status={step.status} /> : running || (run && i >= revealed) ? <StatusIcon status="pending" /> : <MinusCircle className="h-4 w-4 text-slate-300 dark:text-slate-700" />}
              </div>
            </div>
            <div className="mt-2 text-[13px] font-semibold leading-snug">Step {i + 1}: {ph.title}</div>
            <div className="eyebrow mt-0.5 !normal-case !tracking-normal">{ph.subtitle}</div>
            <div className="mt-2.5 min-h-[64px]">
              {shown ? <div className="step-in"><Body step={step} /></div> : (
                <div className="space-y-1.5 pt-1">
                  <div className="h-2.5 w-3/4 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
                  <div className="h-2.5 w-1/2 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
