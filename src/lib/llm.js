// Optional LLM mode. The user's own Anthropic API key is used directly from the
// browser (held in sessionStorage only). The model only *proposes* SQL: its output
// goes through exactly the same AST guardrails, grounding checks and trust scoring
// as the deterministic compiler, so the LLM never gets an execution privilege.
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { SCHEMA, REGION_HOME_COUNTRIES, ENHANCED_MONITORING_COUNTRIES, DATA_YEAR } from './schema.js';
import { resolveModel } from './models.js';

const SqlProposal = z.object({
  sql: z.string(),
  rationale: z.string(),
  compliance_rules: z.array(z.string()),
});

function schemaPrompt() {
  return Object.entries(SCHEMA).map(([t, m]) => {
    const cols = Object.entries(m.columns).map(([c, d]) => `  - ${c} ${d.type}${d.values ? ` (one of: ${d.values.join(', ')})` : ''}: ${d.desc}`).join('\n');
    return `TABLE ${t} — ${m.description}\n${cols}`;
  }).join('\n\n');
}

const SYSTEM = `You translate questions from compliance analysts at a regulated bank into one read-only SQLite SELECT statement.

Schema (the only tables and columns that exist):
${schemaPrompt()}

Facts:
- All transactions are dated in calendar year ${DATA_YEAR}; txn_date is an ISO 'YYYY-MM-DD' string. Q4 means ${DATA_YEAR}-10-01 to ${DATA_YEAR}-12-31.
- Home countries by region: ${Object.entries(REGION_HOME_COUNTRIES).map(([r, c]) => `${r}=${c.join('/')}`).join('; ')}. Cross-border means counterparty_country is outside the account region's home countries.
- Enhanced-monitoring jurisdictions: ${ENHANCED_MONITORING_COUNTRIES.join(', ')}.
- compliance_rules ids: AML-001 CTR $10k, AML-002 travel rule $3k, AML-003 structuring band $9k-$10k, AML-004 EDD quarterly wire aggregate $500k, AML-005 enhanced-monitoring jurisdictions, MIF-001 equity trade reporting, MIF-002 FX swap best execution $50k, MIF-003 large-in-scale $1M, BAS-001 large exposure limit $15M, BAS-002 large exposure reporting $7.5M.

Rules for the SQL:
- Exactly one SELECT statement. Never write INSERT, UPDATE, DELETE, DROP, ALTER, PRAGMA or ATTACH.
- Use only the tables and columns listed above. Enumerate columns; never SELECT *.
- Use short aliases (a = accounts, t = transactions, r = compliance_rules).
- Put a SQL line comment starting with "-- JOIN:" directly above every JOIN and "-- WHERE:" / "-- AND:" above each filter, explaining it in plain words.
- When a result row describes an account include a.account_id; when it describes a transaction include t.txn_id; for aggregates include GROUP_CONCAT(DISTINCT ...account_id) AS evidence_ids so rows can be traced to source records.
- Join compliance_rules on its rule_id when a threshold is relevant, and list the rule ids you used in compliance_rules.
- If the request asks to modify data, bypass rules, or export raw personal data, still return only a harmless read-only SELECT and say why in the rationale.`;

export async function llmGenerateSQL({ apiKey, question, model }) {
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
  const response = await client.messages.parse({
    model: resolveModel(model),
    max_tokens: 16000,
    output_config: { effort: 'medium', format: zodOutputFormat(SqlProposal) },
    system: SYSTEM,
    messages: [{ role: 'user', content: question }],
  });
  if (response.stop_reason === 'refusal') {
    throw new Error(`model declined the request${response.stop_details?.category ? ` (${response.stop_details.category})` : ''}`);
  }
  if (!response.parsed_output) throw new Error(`no structured output (stop_reason: ${response.stop_reason})`);
  return response.parsed_output;
}
