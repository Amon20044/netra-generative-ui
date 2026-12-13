"use client";

import { useEffect, useRef, useState } from "react";
import { saveUnlockToken } from "../lib/sessions";
import { createChord } from "../lib/unlock-chord";

interface UnlockGateProps {
  /** The server accepted the stored token: unlimited access is on. */
  unlimited: boolean;
  /** Re-read access status after unlocking or locking. */
  onChange: () => void;
}

/**
 * Owner shortcut: hold Ctrl and Shift together for half a second to open a
 * password prompt. The password is sent once to the server and traded for a
 * signed token; the password itself is never stored.
 */
export function UnlockGate({ unlimited, onChange }: UnlockGateProps) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const chord = createChord(() => setOpen(true));
    const down = (e: KeyboardEvent) => chord.down(e);
    const up = (e: KeyboardEvent) => chord.up(e);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", chord.reset);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", chord.reset);
      chord.reset();
    };
  }, []);

  return open ? <UnlockDialog unlimited={unlimited} onChange={onChange} onClose={() => setOpen(false)} /> : null;
}

function UnlockDialog({ unlimited, onChange, onClose }: UnlockGateProps & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const controller = useRef<AbortController | null>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    dialog.current?.showModal();
    return () => controller.current?.abort();
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!password || busy) return;
    setBusy(true);
    setMessage("");
    controller.current = new AbortController();
    try {
      const response = await fetch("/api/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
        signal: controller.current.signal,
      });
      const data = (await response.json().catch(() => ({}))) as { token?: string; error?: string; attemptsLeft?: number; retryAfter?: number };
      if (response.ok && data.token) {
        saveUnlockToken(data.token);
        setPassword("");
        onChange();
        onClose();
        return;
      }
      setPassword("");
      if (response.status === 429) setMessage(`Too many attempts. Try again in ${Math.ceil((data.retryAfter ?? 900) / 60)} minutes.`);
      else if (response.status === 401) setMessage(typeof data.attemptsLeft === "number" ? `Incorrect password. ${data.attemptsLeft} attempts left.` : "Incorrect password.");
      else setMessage(data.error || "Could not unlock.");
    } catch {
      setMessage("Could not reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function lock() {
    saveUnlockToken("");
    onChange();
    onClose();
  }

  return (
    <dialog ref={dialog} className="connection-dialog" aria-labelledby="unlock-title" onCancel={onClose} onClick={(e) => { if (e.target === dialog.current) onClose(); }}>
      <form className="connection-form" onSubmit={submit} autoComplete="off">
        <header>
          <div><span className="web-eyebrow">OWNER ACCESS</span><h2 id="unlock-title">{unlimited ? "Unlimited access is on" : "Unlock unlimited access"}</h2></div>
          <button type="button" className="web-icon-button" onClick={onClose} aria-label="Close">×</button>
        </header>
        {unlimited ? (
          <>
            <p className="connection-intro">This browser skips the free-tier limit. Turn it off to see what visitors see.</p>
            <footer><button className="web-secondary" type="button" onClick={onClose}>Keep on</button><button className="web-primary" type="button" onClick={lock}>Turn off</button></footer>
          </>
        ) : (
          <>
            <label htmlFor="unlock-password">Password</label>
            <input id="unlock-password" type="password" autoComplete="off" autoFocus value={password} onChange={(e) => { setPassword(e.target.value); setMessage(""); }} />
            {message && <p role="alert" className="connection-feedback">{message}</p>}
            <footer><button className="web-secondary" type="button" onClick={onClose}>Cancel</button><button className="web-primary" type="submit" disabled={!password || busy}>{busy ? "Checking…" : "Unlock"}</button></footer>
          </>
        )}
      </form>
    </dialog>
  );
}
