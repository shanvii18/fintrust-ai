import { Check, X, Loader2, Minus } from 'lucide-react';

export const STEP_LABELS = ['Understand the question', 'Write read-only SQL', 'Safety check', 'Run & cite sources'];

function Dot({ state }) {
  if (state === 'done') return <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-white"><Check className="h-3 w-3" strokeWidth={3} /></span>;
  if (state === 'blocked' || state === 'failed') return <span className="flex h-5 w-5 items-center justify-center rounded-full bg-rose-500 text-white"><X className="h-3 w-3" strokeWidth={3} /></span>;
  if (state === 'skipped') return <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-200 text-slate-500 dark:bg-slate-800"><Minus className="h-3 w-3" /></span>;
  if (state === 'active') return <span className="flex h-5 w-5 items-center justify-center"><Loader2 className="h-4 w-4 animate-spin text-teal-500" /></span>;
  return <span className="h-5 w-5 rounded-full border-2 border-slate-200 dark:border-slate-700" />;
}

/** Compact one-line view of the 4-step pipeline; the full trace lives in the "Steps" tab. */
export default function Stepper({ run, revealed, running, onOpen }) {
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-2 text-[13px]">
      {STEP_LABELS.map((label, i) => {
        const step = run?.steps[i];
        const state = step && i < revealed ? step.status : running && i === revealed ? 'active' : 'pending';
        const muted = state === 'pending' || state === 'skipped';
        return (
          <li key={label} className="flex items-center gap-2">
            {i > 0 && <span className="h-px w-5 bg-slate-300 sm:w-8 dark:bg-slate-700" />}
            <button type="button" onClick={onOpen} className={`flex items-center gap-2 rounded-md py-0.5 pr-1 ${muted ? 'text-slate-400' : 'text-slate-700 dark:text-slate-300'}`}>
              <Dot state={state} />{label}
            </button>
          </li>
        );
      })}
    </ol>
  );
}
