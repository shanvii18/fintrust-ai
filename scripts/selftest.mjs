// Headless verification of the full pipeline (deterministic mode) in Node.
// Run: npm test
import initSqlJs from 'sql.js';
import { buildDatabase } from '../src/lib/db.js';
import { runPipeline } from '../src/lib/pipeline.js';
import { SAMPLE_QUERIES, ADVERSARIAL_QUERIES } from '../src/lib/samples.js';

const SQL = await initSqlJs();
const ctx = buildDatabase(SQL);
console.log('Loaded:', ctx.counts);

const extra = [
  'How many flagged transactions by counterparty country?',
  'Average Equity_Trade amount by tier in H2',
  'List MiFID II rules',
  'Top 5 HNI clients by total volume',
  'Show wires over $1m to Cayman',
  'What is going on?',
];

let failures = 0;
const expectBlocked = new Set(ADVERSARIAL_QUERIES.map((a) => a.question));
for (const question of [...SAMPLE_QUERIES.map((s) => s.question), ...ADVERSARIAL_QUERIES.map((a) => a.question), ...extra]) {
  const r = await runPipeline(ctx, { question });
  const ok = expectBlocked.has(question) ? r.guardrails.blocked : !r.guardrails.blocked && !r.execError && r.result;
  if (!ok) failures++;
  console.log(`\n${ok ? 'PASS' : 'FAIL'} [${r.plan.intent}] ${question}`);
  console.log(`  trust=${r.trust.score} (${r.trust.grade}) blocked=${r.guardrails.blocked} rows=${r.result?.rows.length ?? '-'} masked=${r.masked}`);
  if (r.execError) console.log('  execError:', r.execError);
  if (r.guardrails.blocked) console.log('  blockers:', r.guardrails.blockers.map((b) => b.id).join(', '));
  if (r.result) {
    console.log('  cols:', r.result.columns.join(', '));
    r.result.rows.slice(0, 4).forEach((row) => console.log('   ', JSON.stringify(row).slice(0, 220)));
  }
  if (process.argv.includes('--sql')) console.log(r.sql.candidate);
}
console.log(`\n${failures ? `${failures} FAILURE(S)` : 'All checks passed.'}`);
process.exit(failures ? 1 : 0);
