"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { BrandMark, SignInForm, type SignedInAccount } from "../components/account/SignInForm";
import { listCloudChats, type CloudChat } from "../lib/cloud-sync";
import styles from "../components/account/account.module.css";

type Usage = Record<"generate" | "mcp" | "studio", { used: number; limit: number }>;
interface Key { id: string; name: string; kind: string; prefix: string; scopes: string; createdAt: number; lastUsedAt: number | null; clientName?: string | null }

const when = (t: number | null) => (t ? new Date(t).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "never");

function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return <button className={styles.copy} onClick={() => { void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }}>{done ? "Copied" : "Copy"}</button>;
}

function Snippet({ code }: { code: string }) {
  return <pre className={styles.snippet}><Copy text={code} />{code}</pre>;
}

const CLIENTS = ["Claude Code", "Codex", "Cursor", "VS Code", "Claude.ai & ChatGPT", "Local engine"] as const;
type Client = (typeof CLIENTS)[number];

function connectSnippet(client: Client, url: string, key: string): { code: string; note: string } {
  const k = key || "nk_live_…";
  switch (client) {
    case "Claude Code": return { code: `claude mcp add --transport http netra ${url} \\\n  --header "Authorization: Bearer ${k}"`, note: "Or leave out the header and run /mcp inside Claude Code to sign in with your browser (OAuth)." };
    case "Codex": return { code: `# ~/.codex/config.toml\n[mcp_servers.netra]\nurl = "${url}"\nbearer_token_env_var = "NETRA_API_KEY"\n\n# then, in your shell\nexport NETRA_API_KEY=${k}`, note: "Codex reads the key from the environment, so it never sits in the config file." };
    case "Cursor": return { code: JSON.stringify({ mcpServers: { netra: { url, headers: { Authorization: `Bearer ${k}` } } } }, null, 2), note: "Add to ~/.cursor/mcp.json (or .cursor/mcp.json in a project)." };
    case "VS Code": return { code: JSON.stringify({ servers: { netra: { type: "http", url, headers: { Authorization: "Bearer ${input:netra-key}" } } }, inputs: [{ type: "promptString", id: "netra-key", description: "Netra connector key", password: true }] }, null, 2), note: "Save as .vscode/mcp.json. VS Code asks for the key once and stores it securely." };
    case "Claude.ai & ChatGPT": return { code: url, note: "Settings → Connectors → Add custom connector, paste this URL, then sign in to Netra and approve. No key needed: the connection uses OAuth and shows up below, where you can revoke it." };
    case "Local engine": return { code: `npx -y -p netra-engine netra-mcp\n\n# Claude Code\nclaude mcp add netra-local -- npx -y -p netra-engine netra-mcp`, note: "The 3D engine (import, mesh edits, booleans, splines, rigs, GLB/STL/STEP export) runs on your machine over stdio. No account, no network, no limits." };
  }
}

export function AccountView() {
  const [state, setState] = useState<"loading" | "out" | "in">("loading");
  const [account, setAccount] = useState<SignedInAccount | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);
  const [features, setFeatures] = useState<{ accounts: boolean; email: boolean } | null>(null);
  const [keys, setKeys] = useState<Key[]>([]);
  const [chats, setChats] = useState<CloudChat[] | null>(null);
  const [welcome, setWelcome] = useState(false);
  const [client, setClient] = useState<Client>("Claude Code");
  const [newKey, setNewKey] = useState<{ token: string; name: string } | null>(null);
  const [keyName, setKeyName] = useState("");
  const [error, setError] = useState("");
  const url = useMemo(() => (typeof window === "undefined" ? "https://netra.arisyn.studio/mcp" : `${window.location.origin}/mcp`), []);

  const refresh = useCallback(async () => {
    const res = await fetch("/api/auth/session", { cache: "no-store" });
    const body = await res.json() as { account: SignedInAccount | null; usage?: Usage; features: { accounts: boolean; email: boolean } };
    setFeatures(body.features);
    if (!body.account) { setState("out"); setAccount(null); return; }
    setAccount(body.account); setUsage(body.usage ?? null); setState("in");
    const k = await fetch("/api/account/keys", { cache: "no-store" });
    if (k.ok) setKeys(((await k.json()) as { keys: Key[] }).keys);
    setChats(await listCloudChats());
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  async function createKey(e: React.FormEvent) {
    e.preventDefault(); setError("");
    const res = await fetch("/api/account/keys", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: keyName || client }) });
    const body = await res.json() as { token?: string; error?: string };
    if (!res.ok || !body.token) { setError(body.error ?? "Could not create a key."); return; }
    setNewKey({ token: body.token, name: keyName || client }); setKeyName(""); void refresh();
  }
  async function revoke(id: string) {
    if (!confirm("Revoke this connection? Apps using it stop working immediately.")) return;
    await fetch(`/api/account/keys?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    void refresh();
  }
  async function signOut() {
    await fetch("/api/auth/session", { method: "DELETE" });
    setNewKey(null); setKeys([]); void refresh();
  }

  const snippet = connectSnippet(client, url, newKey?.token ?? "");

  return (
    <div className={styles.page}>
      <header className={styles.top}>
        <a className={styles.brand} href="/"><BrandMark />Netra</a>
        <nav className={styles.nav}>
          <a href="/demo">Chat</a><a href="/studio">Studio</a><a href="/docs">Docs</a>
          {state === "in" && <button className={styles.ghost} onClick={() => void signOut()}>Sign out</button>}
        </nav>
      </header>
      {state === "loading" && <main className={styles.main}><p className={styles.hint}>Loading…</p></main>}
      {state === "out" && (
        <main className={styles.main}>
          <div className={styles.signin}>
            {features && !features.accounts
              ? <div className={styles.card}><h2>Accounts are off on this server</h2><p>Cloud storage (D1) is not configured, so sign-in is unavailable. Chats still save in this browser.</p></div>
              : <SignInForm onSignedIn={(a, first) => { setAccount(a); setWelcome(first); void refresh(); }} subtitle="Your chats and canvases sync to the cloud, you get a daily allowance on Netra's models, and you can connect Netra to Claude, ChatGPT, Codex or Cursor." />}
          </div>
        </main>
      )}
      {state === "in" && account && (
        <main className={styles.main}>
          <div className={styles.hero}>
            <span className={styles.eyebrow}>{welcome ? "Account created" : "Your workspace"}</span>
            <h1>{welcome ? "Welcome to Netra" : "Account"}</h1>
            <p>{account.email} · member since {new Date(account.createdAt).toLocaleDateString(undefined, { dateStyle: "medium" })}</p>
          </div>

          <section className={styles.card} aria-labelledby="usage-h">
            <h2 id="usage-h">Today</h2>
            <div className={styles.meters}>
              {usage && (["generate", "mcp", "studio"] as const).map((k) => (
                <div className={styles.meter} key={k}>
                  <span>{k === "generate" ? "Generations" : k === "mcp" ? "MCP tool calls" : "Studio AI edits"}</span>
                  <b>{usage[k].used}<span style={{ fontSize: 14 }}> / {usage[k].limit}</span></b>
                  <div className={styles.bar}><i style={{ width: `${Math.min(100, (usage[k].used / Math.max(1, usage[k].limit)) * 100)}%` }} /></div>
                </div>
              ))}
            </div>
            <p className={styles.hint}>Allowances reset at 00:00 UTC. With your own model key (Connections in the chat) generations are unlimited.</p>
          </section>

          <section className={styles.card} aria-labelledby="connect-h">
            <h2 id="connect-h">Connect your AI</h2>
            <p>Netra is an MCP server. Your assistant can generate interactive answers, validate OpenUI lessons and 3D scenes, and read or save your workspace.</p>
            <div className={styles.tabs} role="tablist">
              {CLIENTS.map((c) => <button key={c} role="tab" aria-selected={client === c} className={styles.tab} onClick={() => setClient(c)}>{c}</button>)}
            </div>
            <Snippet code={snippet.code} />
            <p className={styles.hint}>{snippet.note}</p>
            {client !== "Claude.ai & ChatGPT" && client !== "Local engine" && !newKey && <p className={styles.hint}>Create a key below and it is filled in here.</p>}
          </section>

          <div className={styles.grid2}>
            <section className={styles.card} aria-labelledby="keys-h">
              <h2 id="keys-h">Connections</h2>
              <form className={styles.row} onSubmit={createKey}>
                <input className={styles.input} style={{ flex: 1, minWidth: 160 }} placeholder={`Key name, e.g. ${client}`} value={keyName} maxLength={60} onChange={(e) => setKeyName(e.target.value)} />
                <button className={styles.btn}>Create key</button>
              </form>
              {error && <p className={styles.error}>{error}</p>}
              {newKey && (
                <div className={styles.secret}>
                  <strong>Copy “{newKey.name}” now. It is shown only once.</strong>
                  <Snippet code={newKey.token} />
                </div>
              )}
              <ul className={styles.keys}>
                {keys.length === 0 && <li className={styles.meta}>No connections yet.</li>}
                {keys.map((k) => (
                  <li key={k.id}>
                    <span className={`${styles.pill} ${k.kind === "oauth" ? styles.oauth : ""}`}>{k.kind === "oauth" ? "OAuth" : "Key"}</span>
                    <div style={{ display: "grid", flex: 1, minWidth: 0 }}>
                      <strong style={{ fontSize: 14 }}>{k.kind === "oauth" ? k.clientName ?? k.name : k.name}</strong>
                      <span className={styles.meta}><code>{k.prefix}…</code> · created {when(k.createdAt)} · last used {when(k.lastUsedAt)}</span>
                    </div>
                    <button className={`${styles.btn} ${styles.danger}`} onClick={() => void revoke(k.id)}>Revoke</button>
                  </li>
                ))}
              </ul>
            </section>

            <section className={styles.card} aria-labelledby="chats-h">
              <h2 id="chats-h">Cloud chats</h2>
              <p>Saved automatically from every browser you sign in on. Canvases are stored once and reused by reference.</p>
              <ul className={styles.chats}>
                {chats === null && <li className={styles.meta}>Loading…</li>}
                {chats?.length === 0 && <li className={styles.meta}>Nothing saved yet. Start a chat.</li>}
                {chats?.slice(0, 12).map((c) => (
                  <li key={c.id}><a href={`/view/${encodeURIComponent(c.id)}`}><span>{c.title || "Untitled"}</span><span className={styles.meta}>{c.canvases} canvases · {new Date(c.updatedAt).toLocaleDateString()}</span></a></li>
                ))}
              </ul>
            </section>
          </div>
        </main>
      )}
    </div>
  );
}
