import { KeyRound, Link2, Lock } from 'lucide-react';
import { SCHEMA } from '../lib/schema.js';

/** The three tables the engine is allowed to query. */
export default function SchemaPanel({ counts }) {
  return (
    <div className="space-y-4">
      <p className="text-[13px] text-slate-600 dark:text-slate-400">
        A synthetic dataset generated in your browser. The engine can only read these three tables; anything else is rejected as a made-up reference.
      </p>
      <div className="grid gap-4 md:grid-cols-3">
        {Object.entries(SCHEMA).map(([t, meta]) => (
          <div key={t} className="rounded-lg border border-slate-200 dark:border-slate-800">
            <div className="flex items-baseline justify-between border-b border-slate-200 px-3 py-2 dark:border-slate-800">
              <span className="font-mono text-[13px] font-semibold">{t}</span>
              <span className="text-[12px] text-slate-500">{counts?.[t]?.toLocaleString() ?? '…'} rows</span>
            </div>
            <ul className="px-3 py-2">
              {Object.entries(meta.columns).map(([c, m]) => (
                <li key={c} className="flex items-center gap-1.5 py-0.5 font-mono text-[12px] text-slate-700 dark:text-slate-300" title={m.desc + (m.values ? ` Values: ${m.values.join(', ')}` : '')}>
                  {c === meta.primaryKey && <KeyRound className="h-3 w-3 text-amber-500" aria-label="primary key" />}
                  {m.fk && <Link2 className="h-3 w-3 text-sky-500" aria-label="foreign key" />}
                  {m.pii && <Lock className="h-3 w-3 text-rose-500" aria-label="personal data" />}
                  {c}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-x-4 text-[12px] text-slate-500">
        <span className="flex items-center gap-1"><KeyRound className="h-3 w-3 text-amber-500" />Primary key</span>
        <span className="flex items-center gap-1"><Link2 className="h-3 w-3 text-sky-500" />Links to another table</span>
        <span className="flex items-center gap-1"><Lock className="h-3 w-3 text-rose-500" />Personal data (hidden unless KYC is verified)</span>
      </div>
    </div>
  );
}
