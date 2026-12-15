// Models offered in the optional Claude LLM mode. Kept separate from llm.js so the
// UI can render the selector without loading the (lazy) Anthropic SDK chunk.
export const LLM_MODELS = [
  { id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', note: 'Fast, lower cost' },
  { id: 'claude-opus-4-6', label: 'Claude Opus 4.6', note: 'Most capable' },
];

export const DEFAULT_LLM_MODEL = LLM_MODELS[0].id;

export const resolveModel = (id) => (LLM_MODELS.some((m) => m.id === id) ? id : DEFAULT_LLM_MODEL);
