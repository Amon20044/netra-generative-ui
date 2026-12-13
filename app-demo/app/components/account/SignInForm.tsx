"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Eye, EyeOff, LoaderCircle, Mail } from "lucide-react";
import { deviceId } from "../../lib/cloud-sync";
import { NetraLogo } from "../NetraLogo";
import s from "./signin.module.css";

export interface SignedInAccount {
  id: string;
  email: string;
  plan: string;
  createdAt: number;
}

type Reply = {
  method?: "code" | "password";
  account?: SignedInAccount;
  firstTime?: boolean;
  retryAfter?: number;
  devCode?: string;
  error?: string;
};
export function SignInForm({
  onSignedIn,
  title = "Sign in to Netra",
  subtitle = "Pick up your chats and 3D models on any device.",
}: {
  onSignedIn: (account: SignedInAccount, firstTime: boolean) => void;
  title?: string;
  subtitle?: string;
}) {
  const [step, go] = useState<"email" | "code" | "password">("email");
  const [email, address] = useState("");
  const [password, secret] = useState("");
  const [code, digits] = useState("");
  const [source, choose] = useState("");
  const [forgot, reset] = useState(false);
  const [visible, reveal] = useState(false);
  const [busy, lock] = useState(false);
  const [error, warn] = useState("");
  const [wait, delay] = useState(0);
  const [testCode, local] = useState("");
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    form.current?.querySelector<HTMLInputElement>("input:not([readonly])")?.focus();
  }, [step]);
  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => delay((n) => n - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function post(path: string, fields: Record<string, unknown>): Promise<Reply> {
    const res = await fetch("/api/auth/" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Device-Id": deviceId() },
      body: JSON.stringify({ email: email.trim(), ...fields }),
    });
    const data = (await res.json()) as Reply;
    if (data.retryAfter) delay(data.retryAfter);
    if (!res.ok) throw Error(data.error || "Please try again.");
    return data;
  }
  async function submit(sendCode = false) {
    if (busy) return;
    lock(true);
    warn("");
    try {
      if (step === "email" && !sendCode) {
        const data = await post("access", {});
        if (data.method === "password") {
          go("password");
          return;
        }
      }
      if (step === "email" || sendCode) {
        if (step === "password") {
          reset(true);
          secret("");
          reveal(false);
        }
        try {
          const data = await post("email", {});
          local(data.devCode ?? "");
        } catch (e) {
          if (!(e instanceof Error && e.message.startsWith("A code was just sent"))) throw e;
        }
        digits("");
        go("code");
        return;
      }
      const data =
        step === "code"
          ? await post("verify", { code, password, discovery: source })
          : await post("access", { password });
      if (!data.account) throw Error("Please sign in again.");
      onSignedIn(data.account, Boolean(data.firstTime));
    } catch (e) {
      warn(e instanceof Error && !(e instanceof TypeError) ? e.message : "Couldn’t connect. Please try again.");
    } finally {
      lock(false);
    }
  }
  const returning = step === "password";
  return (
    <div className={s.card}>
      <div className={s.mark}>
        <BrandMark />
      </div>
      <h1>
        {step === "email" ? title : returning ? "Welcome back" : forgot ? "Reset your password" : "Check your email"}
      </h1>
      <p>
        {step === "email"
          ? subtitle
          : returning
            ? "Enter your password to open your workspace."
            : "Enter the six-digit code we sent. It expires in 10 minutes."}
      </p>
      <form
        ref={form}
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label htmlFor="netra-email">Email address</label>
        <div className={s.field}>
          <Mail size={17} />
          <input
            id="netra-email"
            name="email"
            type="email"
            autoComplete="username"
            autoCapitalize="none"
            readOnly={step !== "email" || busy}
            required
            placeholder="you@example.com"
            value={email}
            onChange={(e) => address(e.target.value)}
          />
          {step !== "email" && (
            <>
              <Check className={s.tick} aria-label={returning ? "Account found" : "Code sent"} size={18} />
              <button
                disabled={busy}
                type="button"
                onClick={() => {
                  go("email");
                  warn("");
                  secret("");
                  digits("");
                  reset(false);
                  reveal(false);
                  local("");
                  delay(0);
                }}
              >
                Edit
              </button>
            </>
          )}
        </div>
        {step !== "email" && (
          <div key={step} className={s.expand}>
            {!returning && (
              <>
                <label htmlFor="netra-code">Verification code</label>
                <input
                  className={s.code}
                  id="netra-code"
                  autoComplete="one-time-code"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  placeholder="000000"
                  required
                  value={code}
                  onChange={(e) => digits(e.target.value.replace(/\D/g, "").slice(0, 6))}
                />
                <div className={s.help}>
                  {testCode ? <small>Local test code {testCode}</small> : null}
                  <button type="button" disabled={busy || wait > 0} onClick={() => void submit(true)}>
                    {wait > 0 ? "Resend in " + wait + "s" : "Resend code"}
                  </button>
                </div>
              </>
            )}
            <label htmlFor="netra-password">
              {returning ? "Password" : forgot ? "New password" : "Create a password"}
            </label>
            <div className={s.field}>
              <input
                id="netra-password"
                name="password"
                autoComplete={returning ? "current-password" : "new-password"}
                type={visible ? "text" : "password"}
                value={password}
                onChange={(e) => secret(e.target.value)}
                required
                minLength={returning ? 1 : 15}
                maxLength={256}
                placeholder={returning ? "Your password" : "At least 15 characters"}
              />
              <button
                type="button"
                aria-label={visible ? "Hide password" : "Show password"}
                onClick={() => reveal(!visible)}
              >
                {visible ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
            {returning ? (
              <div className={s.help}>
                <button type="button" disabled={busy} onClick={() => void submit(true)}>
                  Forgot password?
                </button>
              </div>
            ) : (
              !forgot && (
                <>
                  <label htmlFor="netra-source">
                    Where did you hear about Netra? <span>Optional</span>
                  </label>
                  <select value={source} onChange={(e) => choose(e.target.value)} id="netra-source">
                    <option value="">Choose an option</option>
                    <option value="friend">A friend or colleague</option>
                    <option value="github">GitHub</option>
                    <option value="search">Web search</option>
                    <option value="social">Social media</option>
                    <option value="event">An event or hackathon</option>
                    <option value="other">Somewhere else</option>
                  </select>
                </>
              )
            )}
          </div>
        )}
        {error && (
          <div className={s.error} role="alert">
            {error}
          </div>
        )}
        <button className={s.next} disabled={busy} type="submit">
          {busy ? (
            <>
              <LoaderCircle className={s.spin} size={17} />
              Please wait
            </>
          ) : (
            <>
              {step === "email"
                ? "Continue"
                : returning
                  ? "Sign in"
                  : forgot
                    ? "Save and sign in"
                    : "Verify and continue"}
              <ArrowRight size={17} />
            </>
          )}
        </button>
      </form>
    </div>
  );
}
export function BrandMark() {
  return <NetraLogo size={64} title="" />;
}
