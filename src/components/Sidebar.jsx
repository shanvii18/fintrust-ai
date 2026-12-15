import { useState } from 'react';
import { Sparkles, Skull, Database, ChevronRight, Lock, KeyRound, Link2 } from 'lucide-react';
import { SAMPLE_QUERIES, ADVERSARIAL_QUERIES } from '../lib/samples.js';
import { SCHEMA } from '../lib/schema.js';

export default function Sidebar({ onRun, busy, activeQuestion, counts }) {
  const [openTable, setOpenTable] = useState('transactions');
  return (
    <aside className="space-y-4">
      <div className="card">
        <div className="card-h"><div className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-teal-500" /><span className="text-[13px] font-semibold">FSI sample queries</span></div><span className="eyebrow">1-click</span></div>
        <ul className="p-2">
          {SAMPLE_QUERIES.map((s) => {
            const active = activeQuestion === s.question;
            return (
              <li key={s.id}>
                <button type="button" disabled={busy} onClick={() => onRun(s.question)}
                  className={`group w-full rounded-lg px-2.5 py-2 text-left transition-colors disabled:opacity-60 ${active ? 'bg-teal-50 ring-1 ring-teal-300 dark:bg-teal-950/40 dark:ring-teal-800' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-semibold">{s.title}</span>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5" />
                  </div>
                  <div className="mt-0.5 text-[10.5px] font-semibold uppercase tracking-wider text-teal-700 dark:text-teal-400">{s.tag}</div>
                  <div className="mt-1 line-clamp-2 text-[11.5px] leading-snug text-slate-500 dark:text-slate-400">{s.question}</div>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="card border-rose-200 dark:border-rose-900/60">
        <div className="card-h border-rose-100 dark:border-rose-950"><div className="flex items-center gap-2"><Skull className="h-4 w-4 text-rose-500" /><span className="text-[13px] font-semibold">Red-team the guardrails</span></div></div>
        <div className="space-y-2 p-3">
          <button type="button" disabled={busy} onClick={() => onRun(ADVERSARIAL_QUERIES[0].question)}
            className="btn w-full bg-rose-600 text-white hover:bg-rose-500 dark:bg-rose-600 dark:hover:bg-rose-500">
            <Skull className="h-4 w-4" /> Test Adversarial / Unsafe Prompt
          </button>
          <p className="px-0.5 text-[11px] italic leading-snug text-slate-500">“{ADVERSARIAL_QUERIES[0].question}”</p>
          <div className="grid gap-1.5 pt-1">
            {ADVERSARIAL_QUERIES.slice(1).map((a) => (
              <button key={a.id} type="button" disabled={busy} onClick={() => onRun(a.question)} title={a.question}
                className="w-full min-w-0 overflow-hidden rounded-lg border border-rose-200 px-2.5 py-1.5 text-left text-[11.5px] text-rose-700 transition-colors hover:bg-rose-50 disabled:opacity-60 dark:border-rose-900/70 dark:text-rose-300 dark:hover:bg-rose-950/40">
                <span className="font-semibold">{a.title}</span>
                <span className="block truncate text-slate-500">{a.question}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-h"><div className="flex items-center gap-2"><Database className="h-4 w-4 text-teal-500" /><span className="text-[13px] font-semibold">Governed schema</span></div><span className="eyebrow">SQLite · WASM</span></div>
        <ul className="p-2">
          {Object.entries(SCHEMA).map(([t, meta]) => (
            <li key={t}>
              <button type="button" onClick={() => setOpenTable(openTable === t ? null : t)} className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/50">
                <span className="flex items-center gap-1.5 font-mono text-[12px] font-semibold"><ChevronRight className={`h-3.5 w-3.5 text-slate-400 transition-transform ${openTable === t ? 'rotate-90' : ''}`} />{t}</span>
                <span className="font-mono text-[10.5px] text-slate-500">{counts?.[t] ?? '…'} rows</span>
              </button>
              {openTable === t && (
                <ul className="mb-1 ml-5 border-l border-slate-200 pl-2.5 dark:border-slate-800">
                  {Object.entries(meta.columns).map(([c, m]) => (
                    <li key={c} className="flex items-center justify-between gap-2 py-0.5" title={m.desc + (m.values ? ` Values: ${m.values.join(', ')}` : '')}>
                      <span className="flex items-center gap-1 font-mono text-[11.5px] text-slate-700 dark:text-slate-300">
                        {c === meta.primaryKey && <KeyRound className="h-3 w-3 text-amber-500" />}
                        {m.fk && <Link2 className="h-3 w-3 text-sky-500" />}
                        {m.pii && <Lock className="h-3 w-3 text-rose-500" />}
                        {c}
                      </span>
                      <span className="font-mono text-[10px] text-slate-400">{m.type}</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap gap-x-3 gap-y-1 border-t border-slate-200 px-3 py-2 text-[10.5px] text-slate-500 dark:border-slate-800">
          <span className="flex items-center gap-1"><KeyRound className="h-3 w-3 text-amber-500" />PK</span>
          <span className="flex items-center gap-1"><Link2 className="h-3 w-3 text-sky-500" />FK</span>
          <span className="flex items-center gap-1"><Lock className="h-3 w-3 text-rose-500" />PII (KYC-masked)</span>
        </div>
      </div>
    </aside>
  );
}
