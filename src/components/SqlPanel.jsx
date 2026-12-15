import { useEffect, useMemo, useState } from 'react';
import { Code2, Copy, Check, Pencil, Play, X, ShieldAlert } from 'lucide-react';

const KEYWORDS = new Set(('select from where join inner left right outer on and or not in is null as group by order having limit between case when then else end ' +
  'distinct asc desc union all exists like with drop delete update insert into values set alter table column create truncate pragma attach').split(' '));

const TOKEN = /(--[^\n]*)|('(?:[^']|'')*')|(\b\d+(?:\.\d+)?\b)|([A-Za-z_][A-Za-z0-9_]*)|(\s+)|([\s\S])/g;
const DANGER = new Set(['drop', 'delete', 'update', 'insert', 'alter', 'truncate', 'pragma', 'attach']);

function focusMatch(word, focus) {
  if (!focus) return false;
  const w = word.toLowerCase();
  const parts = focus.toLowerCase().split('.');
  return parts[parts.length - 1] === w;
}

export function HighlightedSql({ sql, focus }) {
  const lines = useMemo(() => sql.split('\n'), [sql]);
  return (
    <pre className="scroll-thin overflow-auto font-mono text-[12.5px] leading-[1.7]">
      <code>
        {lines.map((line, li) => {
          const parts = [];
          let m;
          TOKEN.lastIndex = 0;
          let k = 0;
          while ((m = TOKEN.exec(line))) {
            const [tok, comment, str, num, ident] = m;
            if (comment) {
              const lab = comment.match(/^--\s*(Intent|JOIN(?: \(self\))?|WHERE|AND|HAVING):?/);
              parts.push(
                <span key={k++} className="italic text-slate-500 dark:text-slate-400">
                  {lab ? (
                    <>
                      {'-- '}
                      <span className={`not-italic font-semibold ${/JOIN/.test(lab[1]) ? 'text-teal-600 dark:text-teal-300' : lab[1] === 'Intent' ? 'text-violet-600 dark:text-violet-300' : 'text-amber-600 dark:text-amber-300'}`}>{lab[1]}:</span>
                      {comment.slice(lab[0].length)}
                    </>
                  ) : comment}
                </span>
              );
            } else if (str) {
              const hit = focus && str.replace(/'/g, '').toLowerCase() === focus.toLowerCase();
              parts.push(<span key={k++} className={`text-amber-700 dark:text-amber-300 ${hit ? 'rounded bg-teal-400/25 ring-1 ring-teal-400/60' : ''}`}>{str}</span>);
            } else if (num) parts.push(<span key={k++} className="text-violet-600 dark:text-violet-300">{num}</span>);
            else if (ident) {
              const lower = ident.toLowerCase();
              const isFn = line[TOKEN.lastIndex] === '(';
              const hit = focusMatch(ident, focus);
              const cls = DANGER.has(lower) ? 'font-semibold text-rose-600 dark:text-rose-400'
                : KEYWORDS.has(lower) ? 'font-semibold text-sky-700 dark:text-sky-300'
                  : isFn ? 'text-teal-700 dark:text-teal-300' : 'text-slate-800 dark:text-slate-200';
              parts.push(<span key={k++} className={`${cls} ${hit ? 'rounded bg-teal-400/25 ring-1 ring-teal-400/60' : ''}`}>{ident}</span>);
            } else parts.push(<span key={k++} className="text-slate-600 dark:text-slate-400">{tok}</span>);
          }
          return (
            <div key={li} className="flex">
              <span className="mr-4 w-6 shrink-0 select-none text-right text-slate-400 dark:text-slate-600">{li + 1}</span>
              <span className="whitespace-pre">{parts.length ? parts : ' '}</span>
            </div>
          );
        })}
      </code>
    </pre>
  );
}

export default function SqlPanel({ run, focus, onRerun, busy }) {
  const [copied, setCopied] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  useEffect(() => { setEditing(false); }, [run?.id]);
  if (!run) return null;
  const blocked = run.guardrails.blocked;
  const sql = run.sql.candidate;
  const copy = async () => {
    try { await navigator.clipboard.writeText(sql); setCopied(true); setTimeout(() => setCopied(false), 1400); } catch { /* clipboard unavailable */ }
  };
  return (
    <div className={`card flex min-h-0 flex-col ${blocked ? 'border-rose-300 dark:border-rose-900/70' : ''}`}>
      <div className="card-h">
        <div className="flex items-center gap-2">
          {blocked ? <ShieldAlert className="h-4 w-4 text-rose-500" /> : <Code2 className="h-4 w-4 text-teal-500" />}
          <span className="text-[13px] font-semibold">{blocked ? 'Quarantined candidate SQL — never executed' : 'Generated SQL'}</span>
          <span className="hidden text-[11.5px] text-slate-500 sm:inline">· {run.sql.generator}</span>
        </div>
        <div className="flex items-center gap-1.5">
          {!editing && (
            <button type="button" className="btn-ghost !px-2 !py-1 text-xs" onClick={() => { setDraft(sql); setEditing(true); }} title="Edit SQL and re-run through the guardrails">
              <Pencil className="h-3.5 w-3.5" /> Edit &amp; re-verify
            </button>
          )}
          <button type="button" className="btn-ghost !px-2 !py-1 text-xs" onClick={copy} aria-label="Copy SQL">
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 p-3">
        {editing ? (
          <div className="flex h-full flex-col gap-2">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              spellCheck={false}
              className="scroll-thin min-h-[260px] flex-1 resize-y rounded-lg border border-slate-300 bg-slate-50 p-3 font-mono text-[12.5px] leading-[1.7] outline-none focus:border-teal-500 dark:border-slate-700 dark:bg-slate-950"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] text-slate-500">Try <code className="font-mono">DELETE FROM accounts</code> or a fake column — the AST guardrails will catch it.</span>
              <div className="flex gap-1.5">
                <button type="button" className="btn-ghost" onClick={() => setEditing(false)}><X className="h-3.5 w-3.5" /> Cancel</button>
                <button type="button" className="btn-primary" disabled={busy || !draft.trim()} onClick={() => onRerun(draft)}><Play className="h-3.5 w-3.5" /> Verify &amp; run</button>
              </div>
            </div>
          </div>
        ) : (
          <div className="max-h-[420px] overflow-auto scroll-thin">
            <HighlightedSql sql={sql} focus={focus} />
          </div>
        )}
      </div>
      {!editing && run.sql.executed && run.sql.executed !== sql.trim().replace(/;\s*$/, '') && (
        <div className="border-t border-slate-200 px-4 py-2 text-[11.5px] text-sky-700 dark:border-slate-800 dark:text-sky-300">
          Guardrail remediation applied before execution: row cap appended (<code className="font-mono">LIMIT 500</code>).
        </div>
      )}
      {run.sql.rationale && !editing && (
        <div className="border-t border-slate-200 px-4 py-2 text-[12px] text-slate-600 dark:border-slate-800 dark:text-slate-400">
          <span className="font-semibold text-slate-700 dark:text-slate-300">Rationale: </span>{run.sql.rationale}
        </div>
      )}
    </div>
  );
}
