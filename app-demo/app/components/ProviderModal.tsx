"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { PROVIDERS, type ProviderConfig } from "../lib/sessions";
import { modelName, type SharedInfo } from "../lib/connection";
import { loadKeyring, maskKey, MODEL_SUGGESTIONS, saveKeyring, upsertKey, type SavedKey } from "../lib/keyring";
import { canSeeImages } from "../lib/models";
import styles from "./byok.module.css";

interface ProviderModalProps {
  open: boolean;
  initial?: ProviderConfig | null;
  pendingPrompt?: string;
  /** The free shared model, when the server offers one. */
  shared?: SharedInfo | null;
  onCancel: () => void;
  onConnected: (config: ProviderConfig) => void;
}

const COLORS: Record<string, string> = {
  "opencode-go": "#82d7ca", anthropic: "#e3a37e", openai: "#d9d9d6", google: "#8ab4f8", deepseek: "#7ea2ff",
  openrouter: "#b9a6ff", groq: "#ff9f7a", custom: "#c7c2b6", "custom-anthropic": "#e9c39f",
};
const initials = (name: string) => name.replace(/^Any /, "").split(/[\s-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
const providerName = (id: string) => PROVIDERS.find((p) => p.id === id)?.name ?? id;

function Badge({ provider }: { provider: string }) {
  return <span className={styles.badge} style={{ background: COLORS[provider] ?? "#c7c2b6" }} aria-hidden>{provider === "opencode-go" ? "OC" : initials(providerName(provider))}</span>;
}

export function ProviderModal(props: ProviderModalProps) {
  return props.open ? <ModelAccess {...props} /> : null;
}

/**
 * Model access: the free OpenCode model Netra provides, or any number of your own keys saved on this device. Pick one to use;
 * edit, test or remove keys; nothing is stored on Netra's servers.
 */
function ModelAccess({ initial, pendingPrompt, shared, onCancel, onConnected }: ProviderModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const controller = useRef<AbortController | null>(null);
  const [keys, setKeys] = useState<SavedKey[]>([]);
  // The editor: "free" shows the shared model, "new" a blank key, or a saved key's id.
  const [selected, setSelected] = useState<string>("free");
  const [provider, setProvider] = useState("anthropic");
  const [modelId, setModelId] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [baseURL, setBaseURL] = useState("");
  const [label, setLabel] = useState("");
  const [displayName, setDisplayName] = useState(initial?.displayName ?? "");
  const [showKey, setShowKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    dialog.current?.showModal();
    let list = loadKeyring();
    // Migrate the single key older versions saved into the keyring.
    if (initial?.apiKey && !list.some((k) => k.apiKey === initial.apiKey && k.provider === initial.provider)) {
      list = upsertKey(list, initial).list;
      saveKeyring(list);
    }
    setKeys(list);
    const active = initial?.apiKey ? list.find((k) => k.apiKey === initial.apiKey && k.provider === initial.provider) : undefined;
    if (active) edit(active); else setSelected("free");
    return () => controller.current?.abort();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const activeId = initial?.apiKey ? keys.find((k) => k.apiKey === initial.apiKey && k.provider === initial.provider)?.id ?? null : "free";
  const freeAvailable = Boolean(shared?.enabled);
  const meta = PROVIDERS.find((p) => p.id === provider);
  const custom = provider === "custom" || provider === "custom-anthropic";
  const editing = selected !== "free";
  const existing = keys.find((k) => k.id === selected);
  const valid = Boolean(apiKey.trim()) && Boolean(modelId.trim()) && (!custom || /^https:\/\/./.test(baseURL.trim()));
  const suggestions = useMemo(() => [...new Set([meta?.defaultModel, ...(MODEL_SUGGESTIONS[provider] ?? [])].filter(Boolean) as string[])], [provider, meta]);

  function edit(k: SavedKey) {
    setSelected(k.id); setProvider(k.provider); setModelId(k.modelId); setApiKey(k.apiKey); setBaseURL(k.baseURL ?? ""); setLabel(k.label ?? ""); setFeedback(k.testedAt ? { ok: Boolean(k.ok), text: k.ok ? `Worked when tested on ${new Date(k.testedAt).toLocaleDateString()}.` : "The last test failed." } : null); setShowKey(false);
  }
  function startNew(id = "anthropic") {
    setSelected("new"); setProvider(id); setModelId(PROVIDERS.find((p) => p.id === id)?.defaultModel ?? ""); setApiKey(""); setBaseURL(""); setLabel(""); setFeedback(null); setShowKey(false);
  }
  const config = (): ProviderConfig => ({ provider, modelId: modelId.trim(), apiKey: apiKey.trim(), displayName: displayName.trim(), ...(custom ? { baseURL: baseURL.trim() } : {}) });

  async function test(): Promise<boolean> {
    setTesting(true); setFeedback(null);
    controller.current?.abort();
    controller.current = new AbortController();
    const body = editing ? config() : { provider: "opencode-go", modelId: shared?.model ?? "deepseek-v4.1-flash", apiKey: "" };
    try {
      const response = await fetch("/api/test-key", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: controller.current.signal });
      const data = await response.json().catch(() => ({}));
      const ok = response.ok;
      setFeedback(ok ? { ok, text: data.shared ? `Ready. The free ${modelName(data.model ?? shared?.model ?? "")} model answered.` : `Connected. ${meta?.name ?? "The provider"} answered with ${modelId}.` } : { ok, text: data.error || "That didn't connect. Check the key, model and endpoint." });
      if (editing && existing) persist({ ...config(), id: existing.id, label: label.trim() || undefined, ok });
      return ok;
    } catch {
      setFeedback({ ok: false, text: "Could not reach the server. Check your connection and try again." });
      return false;
    } finally { setTesting(false); }
  }

  function persist(entry: ProviderConfig & { id?: string; label?: string; ok?: boolean }): SavedKey {
    const { list, key } = upsertKey(loadKeyring(), entry);
    saveKeyring(list); setKeys(list); setSelected(key.id);
    return key;
  }

  function save(use: boolean) {
    const key = persist({ ...config(), id: existing?.id, label: label.trim() || undefined });
    if (use) onConnected({ provider: key.provider, modelId: key.modelId, apiKey: key.apiKey, displayName: displayName.trim(), ...(key.baseURL ? { baseURL: key.baseURL } : {}) });
  }

  function remove() {
    if (!existing) return;
    const list = loadKeyring().filter((k) => k.id !== existing.id);
    saveKeyring(list); setKeys(list);
    // Removing the key in use falls back to the free model.
    if (activeId === existing.id) onConnected({ provider: "opencode-go", modelId: shared?.model ?? "deepseek-v4.1-flash", apiKey: "", displayName: displayName.trim() });
    setSelected("free"); setFeedback(null);
  }

  const useFree = () => onConnected({ provider: "opencode-go", modelId: shared?.model ?? "deepseek-v4.1-flash", apiKey: "", displayName: displayName.trim() });
  const used = shared ? Math.max(0, shared.limit - shared.remaining) : 0;

  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="byok-title" onCancel={onCancel} onClick={(e) => { if (e.target === dialog.current) onCancel(); }}>
      <div className={styles.shell}>
        <aside className={styles.side}>
          <div><h2 id="byok-title">Model access</h2><p>Free to start. Bring your own key for unlimited answers with any model.</p></div>
          <div className={styles.group}>Included</div>
          <button type="button" className={styles.option} aria-current={selected === "free"} onClick={() => { setSelected("free"); setFeedback(null); }}>
            <Badge provider="opencode-go" />
            <span className={styles.name}>
              <b>Netra free · OpenCode</b>
              <span>{freeAvailable && shared ? `${modelName(shared.model)} · ${shared.remaining} of ${shared.limit} left` : "Not available on this server"}</span>
              {freeAvailable && shared && <span className={styles.meter}><i style={{ width: `${(used / Math.max(1, shared.limit)) * 100}%` }} /></span>}
            </span>
            {activeId === "free" && <span className={styles.active}>In use</span>}
          </button>
          <div className={styles.group}>Your keys · this device</div>
          {keys.map((k) => (
            <button type="button" key={k.id} className={styles.option} aria-current={selected === k.id} onClick={() => edit(k)}>
              <Badge provider={k.provider} />
              <span className={styles.name}><b>{k.label || providerName(k.provider)}</b><span>{k.modelId} · {maskKey(k.apiKey)}</span></span>
              {activeId === k.id ? <span className={styles.active}>In use</span> : k.ok === false ? <span className={styles.name}><span style={{ color: "#ff9b93" }}>failed</span></span> : null}
            </button>
          ))}
          <button type="button" className={styles.add} onClick={() => startNew()}>+ Add a key</button>
          <div className={styles.field} style={{ marginTop: 6 }}>
            <label className={styles.label} htmlFor="byok-name">Your name <span>optional</span></label>
            <input id="byok-name" className={styles.input} value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="What should Netra call you?" />
          </div>
        </aside>

        <section className={styles.main}>
          <div className={styles.head}>
            <div>
              <h3>{selected === "free" ? "Netra free" : existing ? `Edit ${existing.label || providerName(existing.provider)}` : "Add a key"}</h3>
              <p>{selected === "free" ? `${shared?.choice ? "OpenCode models" : modelName(shared?.model ?? "deepseek-v4.1-flash")} on Netra's key. Sign in for a daily allowance that follows you across devices.` : "Unlimited answers on any provider. The key is tested through Netra's server and then kept only in this browser."}</p>
            </div>
            <button type="button" className={styles.close} onClick={onCancel} aria-label="Close">×</button>
          </div>
          {pendingPrompt && <p className={styles.pending}>Ready to build: {pendingPrompt}</p>}

          {selected === "free" ? (
            <>
              <p className={styles.hint}>{freeAvailable && shared ? `${shared.limit} answers every ${Math.round(shared.windowSec / 60)} minutes per network, or 5 a day with a free account.${shared.choice ? " Images work on vision models." : canSeeImages(shared.model) ? " It reads images too." : ""}` : "This server has no shared key. Add your own key to start."}</p>
              <p className={styles.hint}><a href="/account">Sign in or create an account ↗</a> to sync chats and connect Netra to Claude, ChatGPT, Codex or Cursor.</p>
              {feedback && <p role="status" className={`${styles.status} ${feedback.ok ? styles.ok : styles.bad}`}>{feedback.text}</p>}
              <div className={styles.foot}>
                <button type="button" className={styles.btn} disabled={testing || !freeAvailable} onClick={() => void test()}>{testing ? "Testing…" : "Test"}</button>
                <span className={styles.spacer} />
                <button type="button" className={`${styles.btn} ${styles.primary}`} disabled={!freeAvailable} onClick={useFree}>{activeId === "free" ? "Keep using free" : "Use free model"}</button>
              </div>
            </>
          ) : (
            <form className={styles.field} style={{ gap: 14 }} onSubmit={(e) => { e.preventDefault(); save(true); }}>
              <div className={styles.field}>
                <span className={styles.label}>Provider</span>
                <div className={styles.providers} role="radiogroup" aria-label="Provider">
                  {PROVIDERS.map((p) => (
                    <button key={p.id} type="button" role="radio" aria-checked={p.id === provider} className={styles.provider}
                      onClick={() => { if (p.id !== provider) { setProvider(p.id); setModelId(p.defaultModel); setFeedback(null); if (!existing) setApiKey(""); } }}>
                      <Badge provider={p.id} />{p.name.replace("Any ", "")}
                    </button>
                  ))}
                </div>
              </div>
              {custom && (
                <div className={styles.field}>
                  <label className={styles.label} htmlFor="byok-url">Endpoint</label>
                  <input id="byok-url" className={`${styles.input} ${styles.mono}`} type="url" inputMode="url" spellCheck={false} value={baseURL} onChange={(e) => { setBaseURL(e.target.value); setFeedback(null); }} placeholder="https://api.example.com/v1" />
                  <p className={styles.hint}>{provider === "custom-anthropic" ? "Any service that speaks the Anthropic Messages API (base URL ending in /v1)." : "Any OpenAI Chat Completions API: Together, Fireworks, Mistral, xAI, Azure AI, vLLM, Ollama or LiteLLM behind https."}</p>
                </div>
              )}
              <div className={styles.field}>
                <label className={styles.label} htmlFor="byok-key">API key</label>
                <div className={styles.keywrap}>
                  <input id="byok-key" className={`${styles.input} ${styles.mono}`} type={showKey ? "text" : "password"} autoComplete="off" spellCheck={false} value={apiKey} onChange={(e) => { setApiKey(e.target.value); setFeedback(null); }} placeholder={meta?.hint} />
                  {apiKey && <button type="button" className={styles.show} onClick={() => setShowKey((v) => !v)}>{showKey ? "Hide" : "Show"}</button>}
                </div>
              </div>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="byok-model">Model</label>
                <input id="byok-model" className={`${styles.input} ${styles.mono}`} list="byok-models" value={modelId} required onChange={(e) => { setModelId(e.target.value); setFeedback(null); }} placeholder={meta?.defaultModel || "model id"} spellCheck={false} />
                <datalist id="byok-models">{suggestions.map((m) => <option key={m} value={m} />)}</datalist>
                <p className={styles.hint}>Any model your key can use. {meta?.docs ? <a href={meta.docs} target="_blank" rel="noreferrer">{meta.name} models ↗</a> : null}</p>
              </div>
              <div className={styles.field}>
                <label className={styles.label} htmlFor="byok-label">Label <span>optional</span></label>
                <input id="byok-label" className={styles.input} value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} placeholder={`e.g. ${providerName(provider)} work key`} />
              </div>
              {feedback && <p role="status" className={`${styles.status} ${feedback.ok ? styles.ok : styles.bad}`}>{feedback.text}</p>}
              <p className={styles.privacy}>Your key stays in this browser. It is sent only with your own requests, never stored on our servers or put into anything Netra makes.</p>
              <div className={styles.foot}>
                {existing && <button type="button" className={`${styles.btn} ${styles.danger}`} onClick={remove}>Remove</button>}
                <button type="button" className={styles.btn} disabled={testing || !valid} onClick={() => void test()}>{testing ? "Testing…" : "Test"}</button>
                <span className={styles.spacer} />
                <button type="button" className={styles.btn} disabled={!valid} onClick={() => save(false)}>Save</button>
                <button type="submit" className={`${styles.btn} ${styles.primary}`} disabled={!valid || testing}>{existing && activeId === existing.id ? "Save changes" : "Save & use"}</button>
              </div>
            </form>
          )}
        </section>
      </div>
    </dialog>
  );
}
