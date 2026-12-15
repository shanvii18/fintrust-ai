import { GitBranch, Table2, Columns3, Scale, Lock, Link2, CircleAlert, Filter } from 'lucide-react';
import { REGULATIONS } from '../lib/schema.js';

const REG_TONE = {
  AML_BSA: 'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-900 dark:bg-violet-950/40 dark:text-violet-300',
  MiFID_II: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300',
  Basel_III: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300',
};
const BASE = 'border-slate-200 bg-slate-50 text-slate-700 hover:border-teal-400 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200 dark:hover:border-teal-500';
const ACTIVE = '!border-teal-500 !bg-teal-50 !text-teal-800 dark:!bg-teal-950/50 dark:!text-teal-200';

function Pill({ id, focus, setFocus, className = BASE, title, children }) {
  const on = focus === id;
  return (
    <button type="button" title={title} onClick={() => setFocus(on ? null : id)} className={`pill cursor-pointer ${className} ${on ? ACTIVE : ''}`}>
      {children}
    </button>
  );
}

function Group({ icon: Icon, label, children }) {
  return (
    <div>
      <div className="eyebrow mb-1.5 flex items-center gap-1.5"><Icon className="h-3 w-3" />{label}</div>
      <div className="flex flex-wrap gap-1.5">{children}</div>
    </div>
  );
}

function MiniGraph({ lineage, counts }) {
  const used = new Set(lineage.tables);
  const regs = new Set(lineage.rules.map((r) => r.regulation));
  const N = (x, y, label, on, sub, kind = 'table') => (
    <g key={label}>
      <rect x={x - 62} y={y - 17} width="124" height="34" rx="8" className={on ? (kind === 'reg' ? 'fill-violet-500/15 stroke-violet-500' : 'fill-teal-500/15 stroke-teal-500') : 'fill-transparent stroke-slate-300 dark:stroke-slate-700'} strokeWidth="1.5" />
      <text x={x} y={y - 1} textAnchor="middle" className={`font-mono text-[10.5px] ${on ? 'fill-slate-900 dark:fill-slate-100' : 'fill-slate-400 dark:fill-slate-500'}`}>{label}</text>
      {sub && <text x={x} y={y + 11} textAnchor="middle" className="fill-slate-400 text-[8.5px] dark:fill-slate-500">{sub}</text>}
    </g>
  );
  const E = (x1, y1, x2, y2, on, label) => (
    <g>
      <line x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth="1.5" strokeDasharray={on ? '' : '3 3'} className={on ? 'stroke-teal-500' : 'stroke-slate-300 dark:stroke-slate-700'} />
      {label && <text x={(x1 + x2) / 2} y={(y1 + y2) / 2 - 4} textAnchor="middle" className="fill-slate-400 text-[8.5px]">{label}</text>}
    </g>
  );
  return (
    <svg viewBox="0 0 540 150" className="w-full" role="img" aria-label="Knowledge-graph lineage of tables and regulations used by this answer">
      {E(132, 36, 208, 36, used.has('accounts') && used.has('transactions'), 'FK account_id')}
      {E(332, 36, 408, 36, used.has('transactions') && used.has('compliance_rules'), 'threshold')}
      {['AML_BSA', 'MiFID_II', 'Basel_III'].map((r, i) => <g key={r}>{E(470, 53, [206, 342, 476][i], 105, regs.has(r))}</g>)}
      {N(70, 36, 'accounts', used.has('accounts'), `${counts.accounts} rows`)}
      {N(270, 36, 'transactions', used.has('transactions'), `${counts.transactions} rows`)}
      {N(470, 36, 'compliance_rules', used.has('compliance_rules') || regs.size > 0, `${counts.compliance_rules} rules`)}
      {['AML_BSA', 'MiFID_II', 'Basel_III'].map((r, i) => N([206, 342, 476][i], 122, r, regs.has(r), null, 'reg'))}
    </svg>
  );
}

export default function LineagePanel({ run, focus, setFocus, counts }) {
  if (!run) return null;
  const L = run.lineage;
  const rules = run.rules;
  return (
    <div className="card">
      <div className="card-h">
        <div className="flex items-center gap-2">
          <GitBranch className="h-4 w-4 text-teal-500" />
          <span className="text-[13px] font-semibold">Knowledge-Graph Lineage</span>
        </div>
        <span className="text-[11px] text-slate-500">Click a pill to trace it in the SQL</span>
      </div>
      <div className="space-y-3.5 p-4">
        <MiniGraph lineage={{ tables: L.tables, rules }} counts={counts} />
        {L.unknown.length > 0 && (
          <Group icon={CircleAlert} label="Ungrounded references (hallucinated)">
            {L.unknown.map((u) => (
              <span key={u} className="pill border-rose-300 bg-rose-50 font-mono text-rose-700 line-through dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">{u}</span>
            ))}
          </Group>
        )}
        {L.tables.length > 0 && (
          <Group icon={Table2} label="Tables">
            {L.tables.map((t) => <Pill key={t} id={t} focus={focus} setFocus={setFocus} title={`${t}: ${counts[t]} rows`}><Table2 className="h-3 w-3" /><span className="font-mono">{t}</span></Pill>)}
          </Group>
        )}
        {L.columns.length > 0 && (
          <Group icon={Columns3} label={`Columns (${L.columns.length})`}>
            {L.columns.map((c) => (
              <Pill key={c.id} id={c.id} focus={focus} setFocus={setFocus} title={c.desc}>
                {c.pii && <Lock className="h-3 w-3 text-amber-500" />}
                <span className="font-mono"><span className="text-slate-400">{c.table}.</span>{c.column}</span>
              </Pill>
            ))}
          </Group>
        )}
        {L.values.length > 0 && (
          <Group icon={Filter} label="Linked entities (NL span → KG node)">
            {L.values.map((v, i) => (
              <Pill key={i} id={v.value != null && typeof v.value === 'string' && !v.value.includes(' ') ? String(v.value) : v.node} focus={focus} setFocus={setFocus} title={v.note || v.node}>
                <span className="text-slate-500">“{v.span}”</span>→<span className="font-mono">{v.value != null ? `${v.node.split('.').pop()} = ${v.value}` : v.node}</span>
              </Pill>
            ))}
          </Group>
        )}
        {rules.length > 0 && (
          <Group icon={Scale} label="Compliance rules grounding the answer">
            {rules.map((r) => (
              <Pill key={r.rule_id} id={r.rule_id} focus={focus} setFocus={setFocus} className={REG_TONE[r.regulation]} title={`${REGULATIONS[r.regulation]}: ${r.description}`}>
                <span className="font-semibold">{r.regulation}</span><span className="font-mono">{r.rule_id}</span>
              </Pill>
            ))}
          </Group>
        )}
        {L.relations.length > 0 && (
          <Group icon={Link2} label="Relations traversed">
            {L.relations.map((r) => <span key={r.from} className={`pill ${BASE} font-mono`}>{r.from} → {r.to}</span>)}
          </Group>
        )}
        {rules.length > 0 && (
          <ul className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-950/40">
            {rules.map((r) => (
              <li key={r.rule_id} className="text-[11.5px] leading-snug text-slate-600 dark:text-slate-400">
                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{r.rule_id}</span> · {r.description}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
