import { useCallback, useEffect, useRef, useState } from 'react';
import { ShieldCheck, Moon, Sun, Play, Loader2, Cpu, Sparkles, KeyRound, Info, AlertTriangle } from 'lucide-react';
import { initBrowserDb } from './lib/browserDb.js';
import { runPipeline } from './lib/pipeline.js';
import { SAMPLE_QUERIES } from './lib/samples.js';
import Sidebar from './components/Sidebar.jsx';
import TraceTimeline from './components/TraceTimeline.jsx';
import SqlPanel from './components/SqlPanel.jsx';
import TrustPanel from './components/TrustPanel.jsx';
import GuardrailPanel from './components/GuardrailPanel.jsx';
import LineagePanel from './components/LineagePanel.jsx';
import ResultsPanel from './components/ResultsPanel.jsx';
import SettingsModal from './components/SettingsModal.jsx';
import { LLM_MODELS, resolveModel } from './lib/models.js';

const STEP_DELAY = 320;
const initialQuery = (() => { try { return new URLSearchParams(window.location.search).get('q') || ''; } catch { return ''; } })();
const readSession = (k) => { try { return sessionStorage.getItem(k) || ''; } catch { return ''; } };

export default function App() {
  const [ctx, setCtx] = useState(null);
  const [bootError, setBootError] = useState(null);
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  const [mode, setMode] = useState('deterministic');
  const [apiKey, setApiKey] = useState(() => readSession('fintrust-key'));
  const [llmModel, setLlmModel] = useState(() => { try { return resolveModel(localStorage.getItem('fintrust-model')); } catch { return resolveModel(null); } });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [question, setQuestion] = useState(initialQuery || SAMPLE_QUERIES[0].question);
  const [run, setRun] = useState(null);
  const [running, setRunning] = useState(false);
  const [revealed, setRevealed] = useState(0);
  const [focus, setFocus] = useState(null);
  const timers = useRef([]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    try { localStorage.setItem('fintrust-theme', dark ? 'dark' : 'light'); } catch { /* storage disabled */ }
  }, [dark]);

  const execute = useCallback(async (q, sqlOverride) => {
    if (!ctx || !q.trim()) return;
    timers.current.forEach(clearTimeout);
    setRunning(true);
    setRevealed(0);
    setFocus(null);
    try {
      const r = await runPipeline(ctx, { question: q, mode, apiKey, model: llmModel, sqlOverride });
      setRun(r);
      [1, 2, 3, 4].forEach((n) => timers.current.push(setTimeout(() => setRevealed(n), n * STEP_DELAY)));
      timers.current.push(setTimeout(() => setRunning(false), 4 * STEP_DELAY));
    } catch (e) {
      setRunning(false);
      setBootError(`Pipeline error: ${e.message}`);
    }
  }, [ctx, mode, apiKey, llmModel]);

  useEffect(() => {
    let alive = true;
    initBrowserDb().then((c) => { if (alive) setCtx(c); }).catch((e) => setBootError(`Could not start the in-browser SQL engine: ${e.message}`));
    return () => { alive = false; timers.current.forEach(clearTimeout); };
  }, []);

  // Auto-run the flagship query once the engine is ready.
  const booted = useRef(false);
  useEffect(() => {
    if (ctx && !booted.current) { booted.current = true; execute(initialQuery || SAMPLE_QUERIES[0].question); }
  }, [ctx, execute]);

  const runQuestion = (q) => { setQuestion(q); execute(q); };
  // Keep the URL shareable: ?q=<question> deep-links straight into a run.
  useEffect(() => {
    if (!run?.question) return;
    try { const u = new URL(window.location.href); u.searchParams.set('q', run.question); window.history.replaceState(null, '', u); } catch { /* non-browser */ }
  }, [run?.question]);
  const saveKey = (k) => {
    setApiKey(k);
    try { if (k) sessionStorage.setItem('fintrust-key', k); else sessionStorage.removeItem('fintrust-key'); } catch { /* storage disabled */ }
    setMode(k ? 'llm' : 'deterministic');
  };
  const chooseModel = (id) => {
    const m = resolveModel(id);
    setLlmModel(m);
    try { localStorage.setItem('fintrust-model', m); } catch { /* storage disabled */ }
  };
  const chooseMode = (m) => {
    if (m === 'llm' && !apiKey) { setSettingsOpen(true); return; }
    setMode(m);
  };

  const showDetails = run && revealed >= 4;

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/85 backdrop-blur dark:border-slate-800/80 dark:bg-[#070b14]/85">
        <div className="mx-auto flex max-w-[1680px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 lg:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-teal-400 dark:bg-teal-500/10 dark:ring-1 dark:ring-teal-500/30"><ShieldCheck className="h-5 w-5" /></div>
            <div>
              <div className="flex items-baseline gap-2">
                <span className="text-[16px] font-bold tracking-tight">FinTrust AI</span>
                <span className="hidden rounded border border-slate-200 px-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500 sm:inline dark:border-slate-700">v1.0</span>
              </div>
              <div className="text-[11.5px] text-slate-500">Verifiable Text-to-SQL &amp; Interpretability Engine for Regulated Financial Services</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <div className="hidden items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11.5px] text-slate-500 md:flex dark:border-slate-800">
              <span className={`h-1.5 w-1.5 rounded-full ${ctx ? 'bg-emerald-500' : 'animate-pulse bg-amber-500'}`} />
              {ctx ? `SQLite WASM · ${ctx.counts.transactions} txns · in-browser` : 'Booting engine…'}
            </div>
            <div className="flex rounded-lg border border-slate-200 p-0.5 dark:border-slate-800" role="radiogroup" aria-label="SQL generation mode">
              <button type="button" role="radio" aria-checked={mode === 'deterministic'} onClick={() => chooseMode('deterministic')}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[12px] font-medium ${mode === 'deterministic' ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}>
                <Cpu className="h-3.5 w-3.5" /> Deterministic
              </button>
              <button type="button" role="radio" aria-checked={mode === 'llm'} onClick={() => chooseMode('llm')}
                className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[12px] font-medium ${mode === 'llm' ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}>
                <Sparkles className="h-3.5 w-3.5" /> Claude LLM
              </button>
            </div>
            {mode === 'llm' && (
              <select value={llmModel} onChange={(e) => chooseModel(e.target.value)} aria-label="Claude model"
                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[11.5px] text-slate-700 outline-none focus:border-teal-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
                {LLM_MODELS.map((m) => <option key={m.id} value={m.id}>{m.id}</option>)}
              </select>
            )}
            <button type="button" className="btn-ghost !px-2" onClick={() => setSettingsOpen(true)} aria-label="LLM settings" title="LLM settings"><KeyRound className="h-4 w-4" /></button>
            <button type="button" className="btn-ghost !px-2" onClick={() => setDark(!dark)} aria-label="Toggle theme" title="Toggle theme">{dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</button>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-[1680px] gap-4 px-4 py-4 lg:grid-cols-[300px_minmax(0,1fr)] lg:px-6">
        <Sidebar onRun={runQuestion} busy={!ctx || running} activeQuestion={run?.question} counts={ctx?.counts} />

        <section className="min-w-0 space-y-4">
          <form className="card p-3" onSubmit={(e) => { e.preventDefault(); execute(question); }}>
            <label htmlFor="q" className="eyebrow mb-1.5 block px-1">Ask a compliance question in plain English</label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <textarea id="q" rows={2} value={question} onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); execute(question); } }}
                placeholder="e.g. Top 5 HNI clients by total FX_Swap volume in H2"
                className="min-h-[52px] flex-1 resize-none rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-[13.5px] outline-none focus:border-teal-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:focus:bg-slate-950" />
              <button type="submit" className="btn-primary sm:w-36" disabled={!ctx || running || !question.trim()}>
                {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />} {running ? 'Verifying…' : 'Run pipeline'}
              </button>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 px-1 text-[11px] text-slate-500">
              <span>Mode: <b className="text-slate-700 dark:text-slate-300">{mode === 'llm' ? `Claude (${llmModel}) proposes, guardrails verify` : 'Deterministic KG compiler (no API key needed)'}</b></span>
              <span>Enter to run · Shift+Enter for newline</span>
            </div>
          </form>

          {bootError && (
            <div className="card flex items-start gap-2 border-rose-300 p-3 text-[12.5px] text-rose-700 dark:border-rose-900 dark:text-rose-300"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{bootError}</div>
          )}
          {run?.notices?.map((n) => (
            <div key={n} className="card flex items-start gap-2 border-amber-300 p-3 text-[12.5px] text-amber-800 dark:border-amber-900 dark:text-amber-300"><Info className="mt-0.5 h-4 w-4 shrink-0" />{n}</div>
          ))}

          <TraceTimeline run={run} revealed={revealed} running={running || !ctx} />

          {showDetails && (
            <div className="step-in space-y-4">
              <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
                <SqlPanel run={run} focus={focus} busy={running} onRerun={(sql) => execute(run.question, sql)} />
                <TrustPanel run={run} />
              </div>
              <div className="grid items-start gap-4 xl:grid-cols-2">
                <GuardrailPanel run={run} />
                <LineagePanel run={run} focus={focus} setFocus={setFocus} counts={ctx.counts} />
              </div>
              <ResultsPanel run={run} />
            </div>
          )}

          <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 text-[11px] text-slate-500 dark:border-slate-800">
            <span>Synthetic dataset, regenerated deterministically on every load · regulatory thresholds are illustrative · not legal advice.</span>
            <span>All queries execute locally in your browser. No data leaves this page in deterministic mode.</span>
          </footer>
        </section>
      </main>

      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} apiKey={apiKey} onSave={saveKey} model={llmModel} onModelChange={chooseModel} />
    </div>
  );
}
