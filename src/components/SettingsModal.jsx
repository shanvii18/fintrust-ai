import { useEffect, useState } from 'react';
import { KeyRound, X, ShieldCheck } from 'lucide-react';
import { LLM_MODELS } from '../lib/models.js';

export default function SettingsModal({ open, onClose, apiKey, onSave, model, onModelChange }) {
  const [draft, setDraft] = useState(apiKey);
  useEffect(() => { if (open) setDraft(apiKey); }, [open, apiKey]);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm" onClick={onClose} role="presentation">
      <div className="card w-full max-w-md" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="llm-title">
        <div className="card-h">
          <div className="flex items-center gap-2"><KeyRound className="h-4 w-4 text-teal-500" /><span id="llm-title" className="text-[13px] font-semibold">Optional: Claude LLM mode</span></div>
          <button type="button" onClick={onClose} className="rounded p-1 hover:bg-slate-100 dark:hover:bg-slate-800" aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
        <div className="space-y-3 p-4 text-[12.5px] leading-relaxed text-slate-600 dark:text-slate-300">
          <p>The demo works fully without a key, using the deterministic knowledge-graph compiler. Add an Anthropic API key to let Claude propose SQL instead.</p>
          <fieldset>
            <legend className="eyebrow mb-1">Model</legend>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Claude model">
              {LLM_MODELS.map((m) => (
                <button key={m.id} type="button" role="radio" aria-checked={model === m.id} onClick={() => onModelChange(m.id)}
                  className={`rounded-lg border px-3 py-2 text-left ${model === m.id ? 'border-teal-500 bg-teal-50 dark:bg-teal-950/40' : 'border-slate-300 hover:border-slate-400 dark:border-slate-700'}`}>
                  <span className="block font-mono text-[11.5px] font-semibold text-slate-800 dark:text-slate-100">{m.id}</span>
                  <span className="block text-[11px] text-slate-500">{m.note}</span>
                </button>
              ))}
            </div>
          </fieldset>
          <div className="flex gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-[12px] text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
            <span>LLM output is treated as untrusted. It passes through the same AST guardrails, schema grounding, PII masking and trust scoring, and it is never executed directly.</span>
          </div>
          <label className="block">
            <span className="eyebrow">Anthropic API key</span>
            <input type="password" autoComplete="off" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="sk-ant-…"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-[12.5px] outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-950" />
          </label>
          <p className="text-[11px] text-slate-500">Kept in this tab's sessionStorage only and sent directly from your browser to api.anthropic.com. Nothing is stored on any server.</p>
        </div>
        <div className="flex justify-between gap-2 border-t border-slate-200 p-3 dark:border-slate-800">
          <button type="button" className="btn-ghost" onClick={() => { onSave(''); onClose(); }}>Clear key</button>
          <button type="button" className="btn-primary" disabled={!draft.trim()} onClick={() => { onSave(draft.trim()); onClose(); }}>Save &amp; enable LLM mode</button>
        </div>
      </div>
    </div>
  );
}
