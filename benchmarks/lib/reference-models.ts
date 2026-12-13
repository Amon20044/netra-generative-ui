/**
 * The OpenCode Go models a visitor can pick without a key of their own (Chat Completions at /zen/go/v1).
 * Default DeepSeek V4.1 Flash. The `-free` models have their own allowance.
 */
export type ModelTier = 'go' | 'free';
export interface ModelInfo { id: string; label: string; tier: ModelTier; family: string; /** Context window in tokens, where the provider documents it. */ context?: number; /** Thinks before writing: slower first token. */ thinks?: boolean; note?: string; /** Reads images (probed: a red/blue test image, "which colour is on the left"). */ vision?: boolean }

export const DEFAULT_SHARED_MODEL = 'deepseek-v4.1-flash';
export const FREE_LIMIT_DEFAULT = 10;

const go = (id: string, label: string, family: string, o: Partial<ModelInfo> = {}): ModelInfo => ({ id, label, tier: 'go', family, ...o });
const free = (id: string, label: string, family: string, o: Partial<ModelInfo> = {}): ModelInfo => ({ id, label, tier: 'free', family, ...o });

/** OpenCode Go models only: exactly the Go console's list, each probed on the Go endpoint (mimo-v2.5 and mimo-v2.5-pro answer
 * "deprecated, use v2.6", so they are left out). */
export const GO_MODELS: ModelInfo[] = [
  go('deepseek-v4.1-flash', 'DeepSeek V4.1 Flash', 'DeepSeek', { note: 'Default · fastest for UI and 3D', vision: true, context: 1_000_000 }),
  go('deepseek-v4-pro', 'DeepSeek V4 Pro', 'DeepSeek', { note: 'Stronger, a little slower' }),
  go('qwen3.8-flash', 'Qwen 3.8 Flash', 'Qwen', { vision: true }),
  go('qwen3.8-max', 'Qwen 3.8 Max', 'Qwen', { vision: true }),
  go('qwen3.7-plus', 'Qwen 3.7 Plus', 'Qwen', { vision: true }),
  go('qwen4-max', 'Qwen 4 Max', 'Qwen', { vision: true }),
  go('claude-haiku-5-5', 'Claude Haiku 5.5', 'Anthropic', { vision: true }),
  go('gpt-6-luna', 'GPT 6 Luna', 'OpenAI', { vision: true }),
  go('gpt-5.6-luna', 'GPT 5.6 Luna', 'OpenAI', { vision: true }),
  go('gemini-4-argon', 'Gemini 4 Argon', 'Google', { vision: true }),
  go('grok-4.7', 'Grok 4.7', 'xAI'),
  go('glm-5.3-flash', 'GLM 5.3 Flash', 'GLM', { vision: true }),
  go('glm-5.3', 'GLM 5.3', 'GLM', { thinks: true }),
  go('glm-5.2', 'GLM 5.2', 'GLM', { thinks: true }),
  go('kimi-k3', 'Kimi K3', 'Kimi', { thinks: true, vision: true }),
  go('kimi-k3.1-pro', 'Kimi K3.1 Pro', 'Kimi', { thinks: true, vision: true }),
  go('kimi-k2.7-code', 'Kimi K2.7 Code', 'Kimi', { thinks: true, vision: true }),
  go('mimo-v2.6-flash', 'MiMo V2.6 Flash', 'MiMo', { vision: true }),
  go('mimo-v2.6-pro', 'MiMo V2.6 Pro', 'MiMo', { vision: true }),
  go('minimax-m3', 'MiniMax M3', 'MiniMax', { vision: true }),
  go('minimax-m3.1-flash', 'MiniMax M3.1 Flash', 'MiniMax', { vision: true }),
  go('muse-spark-1.3-contributor', 'Muse Spark 1.3', 'Muse'),
  go('muse-spark-1.2-contributor', 'Muse Spark 1.2', 'Muse'),
  go('hy4', 'Hunyuan 4', 'Hunyuan', { thinks: true, vision: true }),
  go('hy4-preview', 'Hunyuan 4 Preview', 'Hunyuan', { thinks: true, note: 'Slow to start' }),
  go('hy3', 'Hunyuan 3', 'Hunyuan'),
  go('longcat-2.0', 'LongCat 2.0', 'LongCat', { vision: true }),
  go('step-5-preview', 'Step 5 Preview', 'Step', { vision: true }),
];

/** The free models OpenCode Go serves (probed 2026-12-13; they answered at no cost even with the plan's allowance used up). Also the
 * shared key's fallback when the plan runs out (GO_FALLBACK_MODELS in providers.ts). Picked only in local development. */
export const FREE_MODELS: ModelInfo[] = [
  free('beam-contributor', 'Beam', 'Beam', { note: 'Fastest free model' }),
  free('subq-savant-1.4-free', 'SubQ Savant 1.4', 'SubQ'),
  free('iceman-contributor-free', 'Iceman', 'Iceman', { thinks: true }),
];

const BY_ID = new Map<string, ModelInfo>([...GO_MODELS, ...FREE_MODELS].map(m => [`${m.tier}:${m.id}`, m]));

/** Look up a model by tier and id. */
export function findModel(tier: ModelTier, id: string): ModelInfo | undefined { return BY_ID.get(`${tier}:${id}`); }

/** Which allowance an id draws on: the free models' own, or the Go one. */
export function tierOf(id: string): ModelTier | null {
  if (BY_ID.has(`go:${id}`)) return 'go';
  if (BY_ID.has(`free:${id}`)) return 'free';
  return null;
}

/** Use the probed Go capability for either billing method. Other endpoints control their own model IDs. */
export function canSeeImages(id: string, options: { provider?: string; allowUnknown?: boolean } = {}): boolean {
  const model = (options.provider ?? 'opencode-go') === 'opencode-go'
    ? BY_ID.get(`go:${id}`) ?? BY_ID.get(`free:${id}`)
    : undefined;
  return model ? Boolean(model.vision) : options.allowUnknown ?? false;
}

/**
 * Who reviews 2D visuals on OpenCode Go. Chosen by measurement (blind trial pairs and a real repair): both see well, answer in seconds and return
 * fixes that apply. They take turns, so a refused idea is followed by a second opinion, and the judge is never the critic.
 */
export const REVIEW_MODELS = ['claude-haiku-5-5', 'gpt-6-luna'] as const;

export function reviewModelFor(modelId: string, provider: string, role: 'critic' | 'judge', turn: { refused?: number; critic?: string } = {}): string {
  if (provider !== 'opencode-go') return modelId;
  if (role === 'critic') return REVIEW_MODELS[(turn.refused ?? 0) % REVIEW_MODELS.length]!;
  return REVIEW_MODELS.find((m) => m !== (turn.critic ?? REVIEW_MODELS[0])) ?? REVIEW_MODELS[0];
}

export function modelLabelFor(id: string): string {
  return (BY_ID.get(`go:${id}`) ?? BY_ID.get(`free:${id}`))?.label ?? id;
}

/** Every shared model is served by OpenCode Go. */
export function providerFor(_id: string): 'opencode-go' {
  return 'opencode-go';
}
