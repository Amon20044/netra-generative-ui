"use client";

import { useEffect, useState } from "react";
import { BrandMark } from "../../components/account/SignInForm";
import { ChatMessageRow } from "../../components/ChatMessageRow";
import { loadCloudChat } from "../../lib/cloud-sync";
import type { ChatSession } from "../../lib/sessions";
import styles from "../../components/account/account.module.css";

/** A saved chat from the cloud (yours, by account or this browser), rendered read-only with its live canvases. */
export function ChatViewer({ id }: { id: string }) {
  const [chat, setChat] = useState<ChatSession | null | "missing">(null);
  useEffect(() => { void loadCloudChat(id).then((c) => setChat(c ?? "missing")); }, [id]);
  return (
    <div className={styles.page}>
      <header className={styles.top}>
        <a className={styles.brand} href="/"><BrandMark />Netra</a>
        <nav className={styles.nav}><a href="/demo">New chat</a><a href="/account">Account</a></nav>
      </header>
      <main className={styles.viewer}>
        {chat === null && <p className={styles.hint}>Loading…</p>}
        {chat === "missing" && <div className={styles.card}><h2>Not found</h2><p>This chat does not exist or belongs to another account. <a href="/account" style={{ color: "var(--accent)" }}>Sign in</a> with the account that saved it.</p></div>}
        {chat && chat !== "missing" && (
          <>
            <h1 style={{ fontSize: 26, letterSpacing: "-.02em", margin: "8px 0 20px" }}>{chat.title || "Untitled chat"}</h1>
            {chat.messages.map((m) => <ChatMessageRow key={m.id} message={m} artifact={m.artifactId ? chat.artifacts[m.artifactId] : undefined} artifacts={chat.artifacts} />)}
          </>
        )}
      </main>
    </div>
  );
}
