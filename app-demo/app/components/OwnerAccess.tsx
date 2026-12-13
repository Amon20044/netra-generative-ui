"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { loadUnlockToken, saveUnlockToken } from "../lib/sessions";
import { NetraLogo } from "./NetraLogo";

/**
 * /owner: unlimited access for the owner. The password is sent once to /api/unlock and traded for a signed 30-day token
 * (guesses are rate limited on the server); the browser keeps only the token.
 */
export function OwnerAccess() {
  const [password, setPassword] = useState("");
  const [state, setState] = useState<"checking" | "locked" | "unlocked">("checking");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const token = loadUnlockToken();
    if (!token) { setState("locked"); return; } // eslint-disable-line react-hooks/set-state-in-effect
    fetch("/api/config", { cache: "no-store", headers: { "X-Unlimited-Token": token } })
      .then((r) => r.json())
      .then((d: { shared?: { unlimited?: boolean } }) => setState(d?.shared?.unlimited ? "unlocked" : "locked"))
      .catch(() => setState("locked"));
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/unlock", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
      const data = (await res.json().catch(() => ({}))) as { token?: string; error?: string; attemptsLeft?: number; retryAfter?: number };
      if (res.ok && data.token) {
        saveUnlockToken(data.token);
        setPassword("");
        setState("unlocked");
      } else if (res.status === 429) setMessage(`Too many attempts. Try again in ${Math.ceil((data.retryAfter ?? 900) / 60)} minutes.`);
      else setMessage(data.error === "Incorrect password." ? `Incorrect password${typeof data.attemptsLeft === "number" ? ` (${data.attemptsLeft} attempts left)` : ""}.` : data.error ?? "Could not unlock.");
    } catch {
      setMessage("Network error. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="grid min-h-[100dvh] place-items-center bg-[#212121] px-4 text-[#ececec]">
      <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#2a2a2a] p-6">
        <div className="mb-5 flex items-center gap-3">
          <NetraLogo size={30} color="#3392ff" title="" />
          <div>
            <h1 className="text-[17px] font-semibold">Owner access</h1>
            <p className="text-[13px] text-white/50">Unlimited generations on this browser for 30 days.</p>
          </div>
        </div>
        {state === "checking" ? (
          <p className="text-[14px] text-white/60">Checking…</p>
        ) : state === "unlocked" ? (
          <div className="space-y-4">
            <p className="flex items-center gap-2 text-[14px]"><span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden /> Unlimited access is on for this browser.</p>
            <div className="flex gap-2">
              <Link href="/demo" className="flex-1 rounded-xl bg-[#ececec] px-4 py-2.5 text-center text-[14px] font-medium text-[#171717] hover:bg-white">Open the app</Link>
              <button type="button" onClick={() => { saveUnlockToken(""); setState("locked"); }} className="rounded-xl border border-white/15 px-4 py-2.5 text-[14px] text-white/80 hover:bg-white/5">Lock</button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <label className="block text-[13px] text-white/70" htmlFor="owner-pw">Password</label>
            <input id="owner-pw" type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-xl border border-white/15 bg-[#212121] px-3.5 py-2.5 text-[15px] outline-none focus:border-[#d97757]" />
            {message && <p className="text-[13px] text-[#f0a48b]" role="alert">{message}</p>}
            <button type="submit" disabled={busy || !password} className="w-full rounded-xl bg-[#ececec] px-4 py-2.5 text-[14px] font-medium text-[#171717] transition hover:bg-white disabled:opacity-50">{busy ? "Checking…" : "Unlock"}</button>
          </form>
        )}
      </div>
    </main>
  );
}
