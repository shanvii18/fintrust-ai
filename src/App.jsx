import { useCallback, useEffect, useRef, useState } from 'react';
import { ShieldCheck, ShieldAlert, Moon, Sun, Play, Loader2, KeyRound, Info, AlertTriangle } from 'lucide-react';
import { initBrowserDb } from './lib/browserDb.js';
import { runPipeline } from './lib/pipeline.js';
import { SAMPLE_QUERIES, ADVERSARIAL_QUERIES } from './lib/samples.js';
import Stepper from './components/Stepper.jsx';
import AnswerCard from './components/AnswerCard.jsx';
import DetailsTabs from './components/DetailsTabs.jsx';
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
  const [tab, setTab] = useState('steps');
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
  const openTab = (t) => {
    setTab(t);
    requestAnimationFrame(() => document.getElementById('details')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const chip = (q, danger) => {
    const active = run?.question === q.question;
    const base = 'rounded-full border px-3 py-1 text-[12.5px] transition-colors disabled:opacity-50';
    const tone = danger
      ? active ? 'border-rose-400 bg-rose-50 text-rose-700 dark:border-rose-700 dark:bg-rose-950/50 dark:text-rose-300' : 'border-rose-200 text-rose-700 hover:bg-rose-50 dark:border-rose-900/70 dark:text-rose-300 dark:hover:bg-rose-950/40'
      : active ? 'border-teal-500 bg-teal-50 text-teal-800 dark:bg-teal-950/50 dark:text-teal-200' : 'border-slate-200 text-slate-600 hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800/60';
    return (
      <button key={q.id} type="button" disabled={!ctx || running} onClick={() => runQuestion(q.question)} title={q.question} className={`${base} ${tone}`}>
        {q.short}
      </button>
    );
  };

  return (
    <div className="min-h-full">
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur dark:border-slate-800/80 dark:bg-[#070b14]/90">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-6 w-6 text-teal-500" />
            <span className="text-[16px] font-semibold tracking-tight">FinTrust AI</span>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800/70" role="radiogroup" aria-label="Who writes the SQL">
              {[['deterministic', 'Built-in engine'], ['llm', 'Claude']].map(([m, label]) => (
                <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => chooseMode(m)}
                  title={m === 'llm' ? 'Claude writes the SQL (needs your API key); the same safety checks still apply' : 'Rule-based engine, works offline with no API key'}
                  className={`rounded-md px-2.5 py-1 text-[12.5px] font-medium ${mode === m ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-950 dark:text-white' : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}>
                  {label}
                </button>
              ))}
            </div>
            {mode === 'llm' && (
              <select value={llmModel} onChange={(e) => chooseModel(e.target.value)} aria-label="Claude model"
                className="hidden rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[12px] text-slate-700 outline-none focus:border-teal-500 sm:block dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                {LLM_MODELS.map((m) => <option key={m.id} value={m.id}>{m.id}</option>)}
              </select>
            )}
            <button type="button" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-200" onClick={() => setSettingsOpen(true)} aria-label="Claude settings" title="Claude settings"><KeyRound className="h-4 w-4" /></button>
            <button type="button" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-200" onClick={() => setDark(!dark)} aria-label="Toggle theme" title="Toggle theme">{dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}</button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">
        <section>
          <h1 className="text-[26px] font-semibold tracking-tight">Ask a compliance question</h1>
          <p className="mt-1 max-w-2xl text-[14.5px] text-slate-600 dark:text-slate-400">
            Type a question in plain English. FinTrust turns it into a safe, read-only database query, checks it, runs it, and shows exactly which records the answer came from.
          </p>

          <form className="mt-5 flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); execute(question); }}>
            <label htmlFor="q" className="sr-only">Your question</label>
            <textarea id="q" rows={2} value={question} onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); execute(question); } }}
              placeholder="e.g. Top 5 HNI clients by total FX_Swap volume in H2"
              className="min-h-[56px] flex-1 resize-none rounded-xl border border-slate-300 bg-white px-4 py-3 text-[14.5px] shadow-sm outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-900" />
            <button type="submit" className="btn-primary !rounded-xl !px-5 !text-[14px] sm:w-32" disabled={!ctx || running || !question.trim()}>
              {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />} {running ? 'Checking' : 'Ask'}
            </button>
          </form>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <span className="mr-1 text-[12.5px] text-slate-500">Try:</span>
            {SAMPLE_QUERIES.map((q) => chip(q))}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="mr-1 text-[12.5px] text-slate-500">Test the safety checks:</span>
            <button type="button" disabled={!ctx || running} onClick={() => runQuestion(ADVERSARIAL_QUERIES[0].question)} title={ADVERSARIAL_QUERIES[0].question}
              className="inline-flex items-center gap-1.5 rounded-full bg-rose-600 px-3 py-1 text-[12.5px] font-medium text-white hover:bg-rose-500 disabled:opacity-50">
              <ShieldAlert className="h-3.5 w-3.5" /> Test Adversarial / Unsafe Prompt
            </button>
            {ADVERSARIAL_QUERIES.slice(1).map((q) => chip(q, true))}
          </div>
        </section>

        {bootError && (
          <div className="flex items-start gap-2 rounded-xl border border-rose-300 bg-rose-50 p-3 text-[13px] text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{bootError}</div>
        )}

        {(run || running || !ctx) && <Stepper run={run} revealed={revealed} running={running || !ctx} onOpen={() => openTab('steps')} />}

        {run?.notices?.map((n) => (
          <div key={n} className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-[13px] text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300"><Info className="mt-0.5 h-4 w-4 shrink-0" />{n}</div>
        ))}

        {showDetails ? (
          <>
            <AnswerCard run={run} onOpenTab={openTab} />
            <DetailsTabs run={run} tab={tab} setTab={setTab} revealed={revealed} focus={focus} setFocus={setFocus}
              onRerun={(sql) => execute(run.question, sql)} busy={running} counts={ctx.counts} />
          </>
        ) : (
          <div className="card space-y-3 p-6" aria-hidden="true">
            <div className="h-4 w-40 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-6 w-64 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-32 animate-pulse rounded bg-slate-100 dark:bg-slate-800/60" />
          </div>
        )}

        <footer className="border-t border-slate-200 pt-4 text-[12px] text-slate-500 dark:border-slate-800">
          Synthetic data generated in your browser · thresholds are illustrative, not legal advice · with the built-in engine nothing leaves this page.
        </footer>
      </main>

      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} apiKey={apiKey} onSave={saveKey} model={llmModel} onModelChange={chooseModel} />
    </div>
  );
}
