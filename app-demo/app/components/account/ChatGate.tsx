"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { ChatExperience } from "../ChatExperience";
import { SignInForm, type SignedInAccount } from "./SignInForm";
import s from "./signin.module.css";

export function ChatGate({ initialId, local = false }: { initialId?: string; local?: boolean }) {
  const [account, set] = useState<SignedInAccount | null | undefined>(undefined);
  const [guest, setGuest] = useState(false);
  const [offline, failed] = useState(false);
  useEffect(() => {
    if (local) return;
    let active = true,
      seq = 0;
    async function refresh() {
      const id = ++seq;
      try {
        const res = await fetch("/api/auth/session", { cache: "no-store" });
        if (!res.ok) throw Error();
        const data = await res.json();
        if (active && id === seq) {
          setGuest(!data.account && data.features?.localChat === true);
          set(data.account ?? null);
          failed(false);
        }
      } catch {
        if (active && id === seq) failed(true);
      }
    }
    const wake = () => {
      if (!document.hidden) void refresh();
    };
    void refresh();
    window.addEventListener("pageshow", wake);
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("netra:expired", wake);
    window.addEventListener("online", wake);
    const id = setInterval(wake, 60000);
    return () => {
      active = false;
      clearInterval(id);
      window.removeEventListener("pageshow", wake);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("netra:expired", wake);
      window.removeEventListener("online", wake);
    };
  }, [local]);
  if (local || guest || account)
    return <ChatExperience key={account?.id ?? "local"} accountId={account?.id} initialId={initialId} />;
  return (
    <main className={s.wall}>
      <Link href="/">
        <ArrowLeft size={16} />
        Back to Netra
      </Link>
      {offline ? (
        <div className={s.card}>
          <h1>We couldn’t reach Netra</h1>
          <button className={s.next} onClick={() => location.reload()}>
            Retry
          </button>
        </div>
      ) : account === undefined ? (
        <div role="status" className="text-center">
          Opening Netra…
        </div>
      ) : (
        <SignInForm
          onSignedIn={(a) => {
            set(a);
            window.dispatchEvent(new Event("netra:expired"));
          }}
        />
      )}
      <footer>
        <Link href="/ui">Explore components</Link> · <Link href="/docs">Read the docs</Link>
      </footer>
    </main>
  );
}
