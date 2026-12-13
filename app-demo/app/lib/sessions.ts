import type { ChatMessage, HtmlArtifact } from "netra-engine/client";

export type { ChatMessage, HtmlArtifact };

export interface ProviderConfig {
  provider: string;
  apiKey: string;
  modelId: string;
  displayName?: string;
  /** "Other (OpenAI-compatible)": the endpoint, e.g. https://api.together.xyz/v1. */
  baseURL?: string;
}

export interface ChatSession {
  id: string;
  title: string;
  messages: ChatMessage[];
  artifacts: Record<string, HtmlArtifact>;
  createdAt: number;
  updatedAt: number;
}

const SESSIONS_KEY = "netra.sessions.v1";
const PROVIDER_KEY = "netra.provider.v1";
const STYLE_KEY = "netra.style.v1";
const UNLOCK_KEY = "netra.unlock.v1";

export function newId(): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return `s_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function deriveTitle(messages: ChatMessage[]): string {
  const firstUser = messages.find((m) => m.role === "user");
  const raw = (firstUser?.content ?? "").trim().replace(/\s+/g, " ");
  if (!raw) return "Untitled chat";
  return raw.length > 48 ? `${raw.slice(0, 48)}…` : raw;
}

export function loadSessions(): ChatSession[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(SESSIONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ChatSession[];
    if (!Array.isArray(parsed)) return [];
    return parsed.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export function saveSessions(sessions: ChatSession[]): void {
  if (typeof window === "undefined") return;
  try {
    // Live-build steps are session-only: a restored scene renders from its finished html.
    const slim = sessions.map((x) => ({ ...x, artifacts: Object.fromEntries(Object.entries(x.artifacts ?? {}).map(([id, a]) => { const { live: _live, ...rest } = a as typeof a & { live?: unknown }; return [id, rest]; })) }));
    window.localStorage.setItem(SESSIONS_KEY, JSON.stringify(slim));
  } catch {
    /* quota / serialization — non-fatal for a demo */
  }
}

export function loadProvider(accountId?:string): ProviderConfig | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(accountId?PROVIDER_KEY+"."+accountId:PROVIDER_KEY);
    return raw ? (JSON.parse(raw) as ProviderConfig) : null;
  } catch {
    return null;
  }
}

export function saveProvider(config: ProviderConfig,accountId?:string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(accountId?PROVIDER_KEY+"."+accountId:PROVIDER_KEY, JSON.stringify(config));
  } catch {
    /* non-fatal */
  }
}

/** The signed unlimited-access token (never the password). Empty when locked. */
export function loadUnlockToken(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(UNLOCK_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveUnlockToken(token: string): void {
  if (typeof window === "undefined") return;
  try {
    if (token) window.localStorage.setItem(UNLOCK_KEY, token);
    else window.localStorage.removeItem(UNLOCK_KEY);
  } catch {
    /* non-fatal: unlimited access then lasts only until the next reload */
  }
}

/** The style preset the visitor last picked ("" means let the model decide). */
export function loadStylePreset(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(STYLE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveStylePreset(id: string): void {
  if (typeof window === "undefined") return;
  try {
    if (id) window.localStorage.setItem(STYLE_KEY, id);
    else window.localStorage.removeItem(STYLE_KEY);
  } catch {
    /* non-fatal */
  }
}

export function greetingForNow(date = new Date()): string {
  const hour = date.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export function displayNameForProvider(config: ProviderConfig | null): string {
  return config?.displayName?.trim() || "there";
}

export const PROVIDERS: { id: string; name: string; defaultModel: string; hint: string; docs?: string }[] = [
  { id: "opencode-go", name: "OpenCode Go", defaultModel: "deepseek-v4.1-flash", hint: "Your OpenCode Go key", docs: "https://opencode.ai/docs/go/" },
  { id: "anthropic", name: "Anthropic", defaultModel: "claude-sonnet-5-5", hint: "sk-ant-…", docs: "https://docs.anthropic.com/en/docs/about-claude/models" },
  { id: "openai", name: "OpenAI", defaultModel: "gpt-5.5", hint: "sk-…", docs: "https://platform.openai.com/docs/models" },
  { id: "google", name: "Google Gemini", defaultModel: "gemini-3.8-flash", hint: "Your AI Studio key", docs: "https://ai.google.dev/gemini-api/docs/models" },
  { id: "deepseek", name: "DeepSeek", defaultModel: "deepseek-chat", hint: "sk-…", docs: "https://api-docs.deepseek.com/quick_start/pricing" },
  { id: "openrouter", name: "OpenRouter", defaultModel: "deepseek/deepseek-v4.1-flash", hint: "sk-or-…", docs: "https://openrouter.ai/models" },
  { id: "groq", name: "Groq", defaultModel: "llama-3.3-70b-versatile", hint: "gsk_…", docs: "https://console.groq.com/docs/models" },
  { id: "custom", name: "Any OpenAI-compatible API", defaultModel: "", hint: "Your API key or token" },
  { id: "custom-anthropic", name: "Any Anthropic-compatible API", defaultModel: "", hint: "Your API key or token" },
];

const SHARED_MODEL_KEY = "netra.shared-model.v1";
/** The OpenCode model a keyless visitor picked (an id from the catalogue; the server validates it). */
export function loadSharedModel(): string {
  try { return localStorage.getItem(SHARED_MODEL_KEY) ?? ""; } catch { return ""; }
}
export function saveSharedModel(id: string): void {
  try { if (id) localStorage.setItem(SHARED_MODEL_KEY, id); else localStorage.removeItem(SHARED_MODEL_KEY); } catch { /* storage unavailable */ }
}
