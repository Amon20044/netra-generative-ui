"use client";

import { useEffect, useState } from "react";
import { BrandMark, SignInForm } from "../../components/account/SignInForm";
import styles from "../../components/account/account.module.css";

const SCOPE_TEXT: Record<string, string> = {
  workspace: "Read, save and delete chats and canvases in your Netra workspace.",
  generate: "Generate answers with Netra's models, counted against your daily allowance.",
};

/** OAuth consent for an MCP client: sign in if needed, then allow or deny. Nothing is granted without the button. */
export function ConsentView() {
  const [info, setInfo] = useState<{ client: { name: string; redirectHost: string }; scopes: string[]; account: { email: string } | null } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const query = typeof window === "undefined" ? "" : window.location.search;

  const load = () => fetch(`/api/oauth/authorize${query}`, { cache: "no-store" }).then(async (r) => {
    const body = await r.json();
    if (!r.ok) setError(body.error ?? "This connection request is not valid."); else setInfo(body);
  }).catch(() => setError("Network error."));
  useEffect(() => { void load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function decide(decision: "allow" | "deny") {
    setBusy(true);
    const params = Object.fromEntries(new URLSearchParams(query));
    const res = await fetch("/api/oauth/authorize", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...params, decision }) });
    const body = await res.json().catch(() => ({})) as { redirect?: string; error?: string };
    if (body.redirect) window.location.assign(body.redirect); else { setError(body.error ?? "Could not complete the connection."); setBusy(false); }
  }

  return (
    <div className={styles.page}>
      <header className={styles.top}><a className={styles.brand} href="/"><BrandMark />Netra</a></header>
      <main className={styles.main}>
        <div className={styles.consent}>
          {error && <div className={styles.card}><h2>Cannot connect</h2><p className={styles.error}>{error}</p><p>Start the connection again from your AI app.</p></div>}
          {!error && info && !info.account && <SignInForm title={`Sign in to connect ${info.client.name}`} onSignedIn={() => void load()} />}
          {!error && info?.account && (
            <div className={styles.card}>
              <span className={styles.eyebrow}>Connect an app</span>
              <h2 style={{ fontSize: 22 }}>{info.client.name} wants to use your Netra account</h2>
              <p>Signed in as {info.account.email}. After you allow it, you return to <strong>{info.client.redirectHost}</strong>.</p>
              <ul className={styles.scopes}>{info.scopes.map((s) => <li key={s}>{SCOPE_TEXT[s] ?? s}</li>)}</ul>
              <p className={styles.hint}>You can revoke this connection at any time on your account page.</p>
              <div className={styles.row}>
                <button className={styles.btn} disabled={busy} onClick={() => void decide("allow")}>Allow</button>
                <button className={`${styles.btn} ${styles.secondary}`} disabled={busy} onClick={() => void decide("deny")}>Deny</button>
              </div>
            </div>
          )}
          {!error && !info && <p className={styles.hint}>Loading…</p>}
        </div>
      </main>
    </div>
  );
}
