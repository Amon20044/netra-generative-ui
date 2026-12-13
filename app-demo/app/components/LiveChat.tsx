"use client";

import { ArrowUpRight, ChevronDown } from "lucide-react";
import { useArtifactStream, AgentTrailView, RunWorkspaceView, DEFAULT_PROBE_BUILD } from "netra-engine/client";
import { useEffect, useMemo, useRef, useState } from "react";
import gsap from "gsap";
import { expects3D } from "netra-engine/three";
import { BuildingScene } from "./BuildingScene";
import { Composer } from "./Composer";
import { ErrorBanner } from "./ErrorBanner";
import { NetraLogo } from "./NetraLogo";
import { WaitRunner } from "./WaitRunner";
import { ChatMessageRow } from "./ChatMessageRow";
import type { ChatMessage, HtmlArtifact } from "netra-engine/client";
import { loadSharedModel, loadUnlockToken, saveSharedModel, type ProviderConfig } from "../lib/sessions";
import { ModelPicker } from "./ModelPicker";
import { AgentSettings } from "./AgentSettings";
import { OwnModelPicker } from "./OwnModelPicker";
import { agentBody, loadAgentPrefs, saveAgentPrefs, DEFAULT_AGENT_PREFS, type AgentPrefs } from "../lib/agent-settings";
import { friendlyError, hasOwnKey, modelLabel, requestHeaders, usesSharedModel, type SharedInfo } from "../lib/connection";
import { wireAttachments, type Attachment, rememberImage } from "../lib/attachments";
import { canSeeImages } from "../lib/models";
import { useBoardTheme } from "./ThemeControls";
import { readReasoning, REASONING_EVENT, type ReasoningEffort } from "../lib/reasoning";
import { storeQueryFor } from "../lib/graphql-demo";
import { canvasRefOf } from "../lib/cloud-sync";

const STARTERS: Array<{ id: string; label: string; icon: string; prompt: string; body?: Record<string, unknown> }> = [
  { id: "heart", icon: "heart", label: "How does a heart beat?", prompt: "How does the human heart pump blood? Show it in 3D with the four chambers and valves, and walk me through one heartbeat." },
  { id: "interest", icon: "sliders", label: "How do savings grow?", prompt: "Explain compound interest with a calculator I can play with: deposit, rate, years and a growth chart." },
  { id: "dna", icon: "dna", label: "How does DNA copy itself?", prompt: "Show DNA's double helix in 3D: the two strands, the base pairs A-T and G-C, and how it unzips so each strand can be copied." },
  { id: "flow", icon: "steps", label: "From click to delivery", prompt: "Show me how an online order goes from checkout to my door. Use a top-down flowchart with one branch for a failed payment." },
  { id: "jet", icon: "fan", label: "Inside a jet engine", prompt: "How does a jet engine work? Show the fan, compressor, combustor and turbine in 3D and follow the air through it." },
  { id: "quiz", icon: "check", label: "Quiz me on the solar system", prompt: "Quiz me on the solar system: 6 questions, mixed difficulty, explain each answer." },
  { id: "sales", icon: "chart", label: "This month's sales, live", prompt: "How much did we sell this month? Build a live sales dashboard from our store's GraphQL API.", body: { graphql: storeQueryFor("this month") } },
  { id: "falcon", icon: "rocket", label: "Falcon 9, launch to orbit", prompt: "Show how a Falcon 9 flies from the launch pad to orbit in 3D: lift-off, max-Q, stage separation and the booster landing back, with the sky darkening as it climbs." },
  { id: "roadster", icon: "car", label: "Tesla Roadster's ramp stunt", prompt: "Show in 3D how the new Tesla Roadster did its ramp demo: it drove up a curved ramp until it hung upside down, let go, rolled upright with its cold-gas thrusters and landed on its wheels. Explain the fans and thrusters." },
];

function StarterIcon({ name }: { name: string }) {
  const p: Record<string, React.ReactNode> = {
    rocket: <><path d="M5 15c-1.5 1.3-2 5-2 5s3.7-.5 5-2c.7-.8.7-2.1-.1-2.9a2.2 2.2 0 0 0-2.9-.1z" /><path d="M12 15l-3-3a22 22 0 0 1 2-3.9A12.9 12.9 0 0 1 22 2c0 2.7-.8 7.5-6 11a22.4 22.4 0 0 1-4 2z" /><path d="M9 12H4s.6-3 2-4c1.6-1.1 5 0 5 0M12 15v5s3-.6 4-2c1.1-1.6 0-5 0-5" /></>,
    chart: <><path d="M3 3v18h18" /><path d="m7 15 4-4 3 3 5-6" /></>,
    heart: <path d="M19 14c1.5-1.5 3-3.2 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.8 0-3 .5-4.5 2-1.5-1.5-2.7-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4 3 5.5l7 7z" />,
    check: <><circle cx="12" cy="12" r="9" /><path d="m8.5 12 2.5 2.5 4.5-5" /></>,
    steps: <><path d="M4 20h4v-4h4v-4h4V8h4" /></>,
    sliders: <><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></>,
    car: <><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2" /><circle cx="7" cy="17" r="2" /><path d="M9 17h6" /><circle cx="17" cy="17" r="2" /></>,
    dna: <><path d="m10 16 1.5 1.5" /><path d="m14 8-1.5-1.5" /><path d="M15 2c-1.8 2-2.52 4-2.81 6" /><path d="m16.5 10.5 1 1" /><path d="M17 6-2.89-2.89" /><path d="M2 15c6.67-6 13.33 0 20-6" /><path d="m20 9 .89.89" /><path d="M3.11 14.11 4 15" /><path d="m6.5 12.5 1 1" /><path d="m7 18 2.89 2.89" /><path d="M9 22c1.8-2 2.52-4 2.81-6" /></>,
    fan: <><path d="M10.83 16.38a6.08 6.08 0 0 1-8.62-7l5.41 1.45a6.08 6.08 0 0 1 7-8.62l-1.45 5.41a6.08 6.08 0 0 1 8.62 7l-5.41-1.45a6.08 6.08 0 0 1-7 8.62l1.45-5.41Z" /><path d="M12 12v.01" /></>,
  };
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden className="shrink-0">{p[name]}</svg>;
}

interface LiveChatProps {
  accountId?:string;
  sessionId: string;
  visible?: boolean;
  providerConfig: ProviderConfig | null;
  providerReady: boolean;
  shared: SharedInfo | null;
  onUsed: () => void;
  greeting: string;
  userName: string;
  autoSend: string | null;
  onPersist: (id: string, messages: ChatMessage[], artifacts: Record<string, HtmlArtifact>) => void;
  initialMessages?: ChatMessage[];
  initialArtifacts?: Record<string, HtmlArtifact>;
  onRequestProvider: (prompt: string) => void;
  onConfigure: () => void;
  onModelChange?: (modelId: string) => void;
  onAutoSendConsumed: () => void;
  onCost?: (cost: ChatCost) => void;
  onBusyChange?: (busy: boolean) => void;
}

export interface ChatCost { turn: number; session: number; allowance: number; tokens: number; calls: number; model?: string; answers: number }

/** ", back in 4 min" for the allowance line, from the limiter's reset time. */
function resetText(resetAt: number | null | undefined): string {
  if (!resetAt) return "";
  const min = Math.ceil((resetAt - Date.now()) / 60_000);
  return min > 0 ? `, back in ${min} min` : "";
}

export function LiveChat({
  accountId,
  sessionId,
  visible = true,
  providerConfig,
  providerReady,
  shared,
  onUsed,
  greeting,
  userName,
  autoSend,
  onPersist,
  initialMessages,
  initialArtifacts,
  onRequestProvider,
  onConfigure,
  onModelChange,
  onAutoSendConsumed,
  onCost,
  onBusyChange,
}: LiveChatProps) {
  const { artifactTheme } = useBoardTheme();
  const [moreIdeas, setMoreIdeas] = useState(false);
  const [sharedModel, setSharedModel] = useState("");
  useEffect(() => { setSharedModel(loadSharedModel()); }, []); // eslint-disable-line react-hooks/set-state-in-effect

  const [effort, setEffort] = useState<ReasoningEffort>("auto");
  useEffect(() => {
    setEffort(readReasoning()); // eslint-disable-line react-hooks/set-state-in-effect
    const on = (e: Event) => setEffort(((e as CustomEvent).detail as ReasoningEffort) ?? readReasoning());
    window.addEventListener(REASONING_EVENT, on);
    return () => window.removeEventListener(REASONING_EVENT, on);
  }, []);
  // The saved pick counts only where the server allows a choice (local development); the hosted site always answers with its default.
  const pick = shared?.choice ? sharedModel : "";
  const headers = useMemo(() => {
    const h:Record<string,string>=shared?.provider==="local-codex" ? {"X-Session-Id":sessionId} : requestHeaders(providerConfig,sessionId,loadUnlockToken(),pick);
    if(accountId)h["X-Netra-Account"]=accountId;
    return h;
  // Reload saved access and reasoning headers when the page controls change.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId,shared?.provider,providerConfig,sessionId,shared?.unlimited,pick,effort]);

  const [agentPrefs, setAgentPrefs] = useState<AgentPrefs>(DEFAULT_AGENT_PREFS);
  useEffect(() => { setAgentPrefs(loadAgentPrefs()); }, []); // eslint-disable-line react-hooks/set-state-in-effect
  const changeAgentPrefs = (next: AgentPrefs) => { setAgentPrefs(next); saveAgentPrefs(next); };
  const agentOverrides = useMemo(() => agentBody(agentPrefs), [agentPrefs]);

  const visualReviewConfig = useMemo(() => {
    if (shared?.provider === "local-codex" || !agentPrefs.repair || !agentPrefs["repair.model"]) return false as const;
    return {
      endpoint: "/api/review",
      headers,
      maxIterations: 1,
      background: artifactTheme.background ?? "#18181a",
      build: { ...DEFAULT_PROBE_BUILD, camouflage: true, theme: artifactTheme },
    };
  }, [shared?.provider, agentPrefs, headers, artifactTheme]);

  const { messages, artifacts, reviews, status, quiet, sendMessage, retry, stop, error, stages, run, runCommand } = useArtifactStream({
    endpoint: "/api/chat",
    runEndpoint: "/api/run",
    componentLibrary: true,
    body: agentOverrides ? { agent: agentOverrides } : undefined,
    headers,
    initialMessages,
    initialArtifacts,
    canvasRef: canvasRefOf,
    visualReview: visualReviewConfig,
  });

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const heroRef = useRef<HTMLDivElement | null>(null);
  const prevCount = useRef(0);
  const autoSentRef = useRef(false);
  const pendingBodyRef = useRef<Record<string, unknown> | undefined>(undefined);
  const stickToBottomRef = useRef(true);
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const busy = status === "submitted" || status === "streaming";
  useEffect(() => { onBusyChange?.(busy); }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onBusyChange?.(false), []); // eslint-disable-line react-hooks/exhaustive-deps

  const [longWait, setLongWait] = useState(false);
  useEffect(() => {
    if (!busy) { setLongWait(false); return; } // eslint-disable-line react-hooks/set-state-in-effect
    const t = setTimeout(() => setLongWait(true), 3200);
    return () => clearTimeout(t);
  }, [busy]);
  const empty = messages.length === 0;

  const last = messages[messages.length - 1];
  const lastArtifact = last?.artifactId ? artifacts[last.artifactId] : undefined;
  const lastHasContent =
    (last?.role === "assistant" && last.content.trim() !== "") ||
    !!(lastArtifact && (lastArtifact.html.trim() !== "" || lastArtifact.snapshot.trim() !== ""));
  const lastHasTrail = last?.role === "assistant" && Boolean(last.stages?.length || last.run?.lastSeq);
  const activeRun = last?.role === "assistant" ? last.run ?? run : run;
  const previewOps = useMemo<unknown[]>(() => [], []);
  const awaitingScene = busy && (
    activeRun?.plan?.medium === "scene3d" ||
    Object.values(activeRun?.nodes ?? {}).some((n) => n.role === "builder" && n.status === "running") ||
    (last?.stages ?? stages).some((stage) => stage.role === "builder" && stage.status === "start") ||
    (!activeRun?.plan && expects3D(messages.findLast((m) => m.role === "user")?.content ?? ""))
  ) && !last?.parts?.some((part) => {
    if (part.type !== "ui") return false;
    const item = artifacts[part.artifactId];
    return item && (item.live || item.source?.template === "scene3d" || /data-nx3d/.test(item.snapshot || item.html));
  });
  const showCooking = busy && !lastHasContent && !lastHasTrail;

  const withStyle = (body?: Record<string, unknown>) => body;
  const queuedRef = useRef<{ text: string; body?: Record<string, unknown> } | null>(null);
  useEffect(() => {
    if (!queuedRef.current || shared === null) return;
    const q = queuedRef.current;
    queuedRef.current = null;
    if (providerReady) void sendMessage(q.text, withStyle(q.body));
    else { pendingBodyRef.current = q.body; onRequestProvider(q.text); }
  });

  useEffect(() => () => { queuedRef.current = null; }, []);
  const [kept, setKept] = useState<Attachment[]>([]);
  const recentImage = useRef<{ image: Attachment; left: number } | null>(null);
  const sendWithFiles = (text: string, files: Attachment[]) => {
    const docs = files.filter((f) => f.kind !== "image");
    const newImage = files.find((f) => f.kind === "image");
    const carried = !newImage && recentImage.current && recentImage.current.left > 0 ? recentImage.current.image : null;
    if (newImage) recentImage.current = { image: newImage, left: 2 };
    else if (recentImage.current) recentImage.current = recentImage.current.left > 1 ? { ...recentImage.current, left: recentImage.current.left - 1 } : null;
    const all = [...files, ...(carried ? [carried] : []), ...kept.filter((k) => !docs.some((d) => d.name === k.name))];
    if (docs.length) setKept((prev) => [...prev.filter((k) => !docs.some((d) => d.name === k.name)), ...docs].slice(-4));
    for (const f of files) if (f.kind === "image") rememberImage(f.name, f.dataUrl);
    const label = files.length ? `${text}\n\nAttached: ${files.map((f) => f.name).join(", ")}` : text;
    send(label, all.length ? { attachments: wireAttachments(all) } : undefined);
  };
  const send = (text: string, body?: Record<string, unknown>) => {
    if (!providerReady && shared === null && !providerConfig?.apiKey) {
      queuedRef.current = { text, body };
      setTimeout(() => { const q = queuedRef.current; if (q && q.text === text) { queuedRef.current = null; pendingBodyRef.current = q.body; onRequestProvider(q.text); } }, 8000);
      return;
    }
    if (!providerReady) {
      pendingBodyRef.current = body;
      onRequestProvider(text);
      return;
    }
    void sendMessage(text, withStyle(body));
  };

  const handedOver = useRef(false);
  useEffect(() => {
    if (!visible || handedOver.current || messages.length) return;
    const q = new URLSearchParams(window.location.search).get("q")?.trim().slice(0, 600);
    if (!q) return;
    handedOver.current = true;
    window.history.replaceState(window.history.state, "", window.location.pathname);
    send(q);
  });

  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !busy) onUsed();
    wasBusy.current = busy;
  }, [busy, onUsed]);

  const onVisualAction = (a: { action: string; payload: Record<string, unknown> }) => {
    const text = typeof a.payload.text === "string" ? a.payload.text.trim().slice(0, 600) : "";
    if (a.action === "ask" && text && !busy) send(text);
  };

  const sharedMode = usesSharedModel(providerConfig, shared);
  const label = modelLabel(providerConfig, shared, pick);
  const sharedPicker = sharedMode && shared?.choice && shared.models ? <ModelPicker shared={shared} value={sharedModel} effort={effort} onChange={(id) => { setSharedModel(id); saveSharedModel(id); }} onConfigure={onConfigure} /> : undefined;
  const ownPicker = !sharedMode && providerConfig && hasOwnKey(providerConfig) && onModelChange ? <OwnModelPicker config={providerConfig} effort={effort} onChange={onModelChange} onConfigure={onConfigure} /> : undefined;
  const picker = sharedPicker ?? ownPicker;
  // The hosted free model is fixed, so it is named, not offered as a choice.
  const fixedModel = sharedMode && !picker ? <span className="px-2 text-[12px] text-[var(--bui-ink-2)]" title="Add your own key in Connections to use another model">{label}</span> : null;
  const controls = shared?.provider === "local-codex"
    ? <span className="px-2 text-[12px] text-[var(--bui-ink-2)]">{label}</span>
    : <><AgentSettings value={agentPrefs} onChange={changeAgentPrefs} thinking={!picker} />{picker ?? fixedModel}</>;
  const friendly = friendlyError(error, { usingSharedModel: sharedMode });
  const visionOk = sharedMode
    ? canSeeImages(pick || shared?.model || "")
    : canSeeImages(providerConfig?.modelId ?? "", { provider: providerConfig?.provider, allowUnknown: true });
  const tierName = pick && shared?.models?.free.some((m) => m.id === pick) ? "free" : "go";
  const tierInfo = shared?.tiers?.[tierName];
  const left = tierInfo?.remaining ?? shared?.remaining ?? 0;
  const cap = tierInfo?.limit ?? shared?.limit ?? 0;
  const allowance =
    sharedMode && shared ? (
      <p className="text-center text-[12px] text-[var(--bui-ink-3)]" aria-live="polite">
        {shared.unlimited ? (
          "Unlimited access"
        ) : (
          <>
            {left > 0 ? `${left} of ${cap} free answers left ·` : `Free answers used up${resetText(tierInfo?.resetAt ?? shared.resetAt)}.${shared.choice ? " Switch model, or" : ""}`}{" "}
            <button type="button" onClick={onConfigure} className="underline decoration-[var(--bui-line-strong)] underline-offset-2 transition-colors hover:text-[var(--bui-ink)]">
              {left > 0 ? "unlimited with your own key" : shared.choice ? "add your own key" : "Add your own key for unlimited answers"}
            </button>
          </>
        )}
      </p>
    ) : null;

  useEffect(() => {
    if (!autoSend) autoSentRef.current = false;
    if (providerReady && autoSend && !autoSentRef.current) {
      autoSentRef.current = true;
      void sendMessage(autoSend, withStyle(pendingBodyRef.current));
      pendingBodyRef.current = undefined;
      onAutoSendConsumed();
    }
  }, [providerReady, autoSend, sendMessage, onAutoSendConsumed]);

  // The first render is a read, including the hook's normalization of old
  // streaming artifacts. Strict Mode replays this effect with the same values.
  const savedView = useRef({ messages, artifacts });
  useEffect(() => {
    if (savedView.current.messages === messages && savedView.current.artifacts === artifacts) return;
    savedView.current = { messages, artifacts };
    if (messages.length) onPersist(sessionId, messages, artifacts);
  }, [messages, artifacts, sessionId, onPersist]);

  useEffect(() => {
    if (!onCost) return;
    const priced = messages.filter((m) => m.role === "assistant" && m.usage);
    const lastUsage = priced.at(-1)?.usage;
    onCost({
      turn: lastUsage?.usd ?? 0,
      session: priced.reduce((n, m) => n + (m.usage?.usd ?? 0), 0),
      allowance: priced.reduce((n, m) => n + (m.usage?.allowance ?? 0), 0),
      tokens: priced.reduce((n, m) => n + (m.usage?.inputTokens ?? 0) + (m.usage?.outputTokens ?? 0), 0),
      calls: priced.reduce((n, m) => n + (m.usage?.calls ?? 0), 0),
      model: lastUsage?.model,
      answers: priced.length,
    });
  }, [messages, onCost]);

  const scrollToBottom = (behavior: ScrollBehavior = "smooth") => {
    if (typeof window === "undefined") return;
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior });
  };

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!visible) return;
    const updateScrollState = () => {
      const doc = document.documentElement;
      const distance = doc.scrollHeight - window.innerHeight - window.scrollY;
      const nearBottom = distance < 180;
      stickToBottomRef.current = nearBottom;
      setShowScrollBottom(!nearBottom);
    };
    updateScrollState();
    window.addEventListener("scroll", updateScrollState, { passive: true });
    window.addEventListener("resize", updateScrollState);
    return () => {
      window.removeEventListener("scroll", updateScrollState);
      window.removeEventListener("resize", updateScrollState);
    };
  }, [visible]);

  useEffect(() => {
    if (!visible || !stickToBottomRef.current) return;
    scrollToBottom("smooth");
  }, [visible, messages, artifacts, status]);

  useEffect(() => {
    if (!empty || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        ".lov-hero-el",
        { opacity: 0, y: 14 },
        { opacity: 1, y: 0, duration: 0.45, stagger: 0.06, ease: "power2.out" },
      );
    }, heroRef);
    return () => ctx.revert();
  }, [empty]);

  useEffect(() => {
    if (messages.length > prevCount.current && scrollRef.current) {
      const items = scrollRef.current.querySelectorAll(".lov-msg");
      const lastEl = items[items.length - 1];
      if (lastEl) {
        gsap.fromTo(lastEl, { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.35, ease: "power2.out" });
      }
    }
    prevCount.current = messages.length;
  }, [messages.length]);

  if (empty) {
    return (
      <div ref={heroRef} className="netra-welcome">
        <div className="netra-start">
          <div className="lov-hero-el netra-intro">
            <div className="netra-signal" aria-hidden>
              <span/><NetraLogo size={52} color="var(--accent-text)" title="" /><span/>
            </div>
            <p>{greeting}{userName && userName !== "there" ? `, ${userName}` : ""}</p>
            <h1>What would you like to <em>explore?</em></h1>
          </div>

          <div className="lov-hero-el relative z-30">
            <Composer
              autoFocus
              large
              onSend={sendWithFiles}
              providerLabel={label}
              onConfigure={onConfigure}
              leading={controls}
              canSeeImages={visionOk}
              kept={kept}
              onDropKept={(n) => setKept((k) => k.filter((x) => x.name !== n))}
              placeholder="Ask a question or drop a file here…"
            />
            {allowance ? <div className="mt-2.5">{allowance}</div> : null}
          </div>

          <div className="lov-hero-el netra-suggestions">
            <div className="netra-ideas-head">
              <h2>Try a prompt</h2>
              <button type="button" onClick={() => setMoreIdeas(v => !v)} aria-controls="netra-ideas" aria-expanded={moreIdeas}>
                {moreIdeas ? "Show less" : "More ideas"} <ChevronDown size={14} />
              </button>
            </div>
            <div className="netra-ideas" id="netra-ideas">
              {STARTERS.slice(0, moreIdeas ? STARTERS.length : 3).map((p) => (
                <button key={p.id} type="button" onClick={() => send(p.prompt, p.body)}
                  title={p.prompt} data-idea={p.id}>
                  <span className="netra-sketch" aria-hidden>
                    {p.id === "heart" ? (
                      <svg viewBox="0 0 112 40"><path d="M1 24h22l5-5 4 5h8l5 8L52 6l7 29 5-11h10q7-12 14 0h23" /><circle cx="52" cy="6" r="2.4" /></svg>
                    ) : p.id === "interest" ? (
                      <svg viewBox="0 0 112 40">{[4,7,11,13,19,28].map((n,i)=><rect key={n} x={14+15*i} y={36-n} width="10" height={n} rx="2" opacity={.14+.11*i}/>)}<path d="M12 28Q66 24 96 3m-8 0h8l-1 7"/></svg>
                    ) : p.id === "dna" ? (
                      <svg viewBox="0 0 112 40">{Array.from({length:15},(_,i)=>{const h=13*Math.cos(i*Math.PI/7);return <path opacity=".42" key={i} d={`M${7+i*7} ${20-h}v${h*2}`} />;})}<path d="M7 7C28 7 34 33 56 33S84 7 105 7M7 33C28 33 34 7 56 7S84 33 105 33" /></svg>
                    ) : <StarterIcon name={p.icon} />}
                  </span>
                  <span>{p.label}</span><ArrowUpRight size={15} aria-hidden />
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[100dvh] flex-col">
      <div ref={scrollRef} className="mx-auto w-full max-w-[48rem] flex-1 px-3 pb-6 pt-16 sm:px-5 lg:pt-6">
        {messages.map((message) => (
          <ChatMessageRow
            key={message.id}
            message={message}
            artifact={message.artifactId ? artifacts[message.artifactId] : undefined}
            artifacts={artifacts}
            reviews={reviews}
            artifactTheme={artifactTheme}
            onAction={onVisualAction}
            working={busy && message.id === last?.id}
            onRunCommand={(command) => void runCommand(command)}
            onRetry={!busy && message.id === last?.id ? () => void retry() : undefined}
            onAddKey={onConfigure}
            hideError={Boolean(friendly) && message.id === last?.id}
          />
        ))}
        {showCooking ? (
          <div className="lov-msg flex gap-2.5 py-2.5 sm:gap-3.5 sm:py-3.5">
            <div className="mt-0.5 hidden shrink-0 sm:block">
              <NetraLogo size={26} title="" />
            </div>
            <div className="bui-trace min-w-0 flex-1 pt-0.5">
              {run?.lastSeq ? (
                <RunWorkspaceView run={run} working onCommand={(command) => void runCommand(command)} className="text-[var(--bui-ink-2)]" />
              ) : (
                <AgentTrailView stages={stages} working className="text-[var(--bui-ink-2)]" />
              )}
            </div>
          </div>
        ) : null}
        {busy && quiet ? (
          <div className="my-2 flex items-center justify-between gap-3 rounded-[12px] border border-[var(--bui-line)] bg-[var(--bui-surface)] px-3.5 py-2.5 text-[13px] text-[var(--bui-ink-2)]" role="status">
            <span>Still working. This one is taking longer than usual.</span>
            <button
              type="button"
              onClick={() => stop()}
              className="h-7 rounded-[8px] bg-[var(--bui-hover-2)] px-2.5 text-[12px] font-medium text-[var(--bui-ink)] hover:opacity-90"
            >
              Stop
            </button>
          </div>
        ) : null}
        {visible && busy && longWait && !lastHasContent && !awaitingScene ? <WaitRunner /> : null}
        {awaitingScene ? <BuildingScene ops={previewOps} theme={artifactTheme} /> : null}
        {friendly ? <ErrorBanner error={friendly} onRetry={() => void retry()} onAddKey={onConfigure} /> : null}
      </div>

      {showScrollBottom ? (
        <button
          type="button"
          onClick={() => {
            stickToBottomRef.current = true;
            setShowScrollBottom(false);
            scrollToBottom("smooth");
          }}
          className="fixed bottom-[126px] left-1/2 z-20 grid h-9 w-9 -translate-x-1/2 place-items-center rounded-full bg-[var(--bui-surface)] text-[var(--bui-ink-2)] transition-colors hover:bg-[var(--bui-hover)] hover:text-[var(--bui-ink)]"
          style={{ boxShadow: "var(--bui-shadow-raised)" }}
          aria-label="Scroll to bottom"
          title="Scroll to bottom"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
      ) : null}

      <div
        className="sticky bottom-0 z-10 px-3 pb-4 pt-6 sm:px-5"
        style={{ background: "linear-gradient(to bottom, transparent, var(--bui-page) 28px)" }}
      >
        <div className="relative mx-auto w-full max-w-[48rem]">
          <Composer
            onSend={sendWithFiles}
            onStop={stop}
            busy={busy}
            providerLabel={label}
            onConfigure={onConfigure}
            leading={controls}
            canSeeImages={visionOk}
            kept={kept}
            onDropKept={(n) => setKept((k) => k.filter((x) => x.name !== n))}
          />
          {allowance ? <div className="mt-2">{allowance}</div> : null}
        </div>
      </div>
    </div>
  );
}
