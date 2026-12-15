import TraceTimeline from './TraceTimeline.jsx';
import SqlPanel from './SqlPanel.jsx';
import GuardrailPanel from './GuardrailPanel.jsx';
import LineagePanel from './LineagePanel.jsx';
import TrustPanel from './TrustPanel.jsx';
import SchemaPanel from './SchemaPanel.jsx';

export const TABS = [
  { id: 'steps', label: 'Steps' },
  { id: 'sql', label: 'SQL' },
  { id: 'safety', label: 'Safety checks' },
  { id: 'sources', label: 'Data sources' },
  { id: 'trust', label: 'Trust score' },
  { id: 'dataset', label: 'Dataset' },
];

/** "How this answer was produced": the full trace, one view at a time. */
export default function DetailsTabs({ run, tab, setTab, revealed, focus, setFocus, onRerun, busy, counts }) {
  const traceInSql = (id) => { setFocus(id); if (id) setTab('sql'); };
  return (
    <section className="card overflow-hidden" id="details">
      <div className="border-b border-slate-200 px-5 pt-4 dark:border-slate-800">
        <h2 className="text-[15px] font-semibold">How this answer was produced</h2>
        <div className="scroll-thin -mb-px mt-3 flex gap-1 overflow-x-auto" role="tablist" aria-label="Answer details">
          {TABS.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
              className={`whitespace-nowrap border-b-2 px-3 py-2 text-[13px] font-medium transition-colors ${tab === t.id ? 'border-teal-500 text-slate-900 dark:text-white' : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}>
              {t.label}
              {t.id === 'safety' && run && <span className={`ml-1.5 text-[11.5px] ${run.guardrails.blocked ? 'text-rose-500' : 'text-slate-400'}`}>{run.guardrails.blocked ? `${run.guardrails.blockers.length} failed` : run.guardrails.checks.length}</span>}
            </button>
          ))}
        </div>
      </div>
      <div className={tab === 'steps' || tab === 'dataset' ? 'p-5' : 'bare'} role="tabpanel">
        {tab === 'steps' && <TraceTimeline run={run} revealed={revealed} running={busy} />}
        {tab === 'sql' && <SqlPanel run={run} focus={focus} busy={busy} onRerun={onRerun} />}
        {tab === 'safety' && <GuardrailPanel run={run} />}
        {tab === 'sources' && <LineagePanel run={run} focus={focus} setFocus={traceInSql} counts={counts} />}
        {tab === 'trust' && <TrustPanel run={run} />}
        {tab === 'dataset' && <SchemaPanel counts={counts} />}
      </div>
    </section>
  );
}
