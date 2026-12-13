"use client";

import { useEffect, useState } from "react";
import { createUiCatalog, defineUiComponent, type UiDelta } from "netra-engine/ui";
import { NetraUi, useUiDeltaStream, type CustomUiComponentProps } from "netra-engine/ui/react";
import type { ArtifactTheme } from "netra-engine/client";
import { Icon } from "./icons";
import s from "./landing.module.css";

/**
 * Real custom React component registered straight into Netra's catalogue.
 * Its local "pinned" state survives every streaming delta patch with zero remounting.
 */
function ServiceCard({ name, status, latency, region, onAsk }: CustomUiComponentProps) {
  const [pinned, setPinned] = useState(false);
  const label = String(name ?? "Service");
  const state = String(status ?? "healthy");
  const p95 = String(latency ?? "24ms");
  const reg = String(region ?? "us-east-1");
  const toneClass =
    state === "degraded"
      ? "board-chip-amber"
      : state === "down"
        ? "board-chip-rose"
        : "board-chip-lime";

  return (
    <div
      className="board-panel"
      style={{
        padding: "12px 14px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        flexWrap: "wrap",
      }}
    >
      <div style={{ display: "grid", gap: 3, minWidth: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
          <strong style={{ fontSize: 13.5, fontWeight: 600, color: "var(--fg)" }}>{label}</strong>
          <span className={`board-chip ${toneClass}`}>{state}</span>
          {pinned ? <span className="board-chip board-chip-blue">Pinned</span> : null}
        </div>
        <span style={{ fontSize: 12, color: "var(--fg-muted)", fontVariantNumeric: "tabular-nums" }}>
          {reg} · p95 {p95}
        </span>
      </div>
      <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
        <button
          type="button"
          className="board-btn board-btn-secondary"
          style={{ height: 30, paddingInline: 10, fontSize: 12 }}
          onClick={() => setPinned((p) => !p)}
        >
          {pinned ? "Unpin" : "Pin"}
        </button>
        <button
          type="button"
          className="board-btn board-btn-soft"
          style={{ height: 30, paddingInline: 10, fontSize: 12 }}
          onClick={() => onAsk?.(`Show recent error logs for ${label} in ${reg}`)}
        >
          Inspect
        </button>
      </div>
    </div>
  );
}

const SERVICE_CATALOG = createUiCatalog([
  defineUiComponent({
    name: "ServiceCard",
    args: ["name", "status", "latency", "region"],
    description: "Live service status row with region, p95 latency and inspect action",
  }),
]);

const CUSTOM_COMPONENTS = { ServiceCard };

/** Uses Netra's predefined TopSplit layout: KPIs on top, custom React ServiceCards on left, live status card on right. */
const INITIAL_SPEC = {
  type: "TopSplit",
  ratio: "60/40",
  gap: "md",
  top: {
    type: "Grid",
    id: "kpis",
    children: [
      { type: "Stat", id: "stat-up", label: "Availability", value: "99.94%", delta: 0.012, icon: "activity" },
      { type: "Stat", id: "stat-p95", label: "Global p95", value: "42ms", delta: -0.14, invert: true, icon: "gauge" },
    ],
  },
  left: {
    type: "Stack",
    id: "services",
    gap: "sm",
    children: [
      { type: "ServiceCard", id: "svc-edge", name: "Edge Router", status: "healthy", latency: "18ms", region: "global" },
      { type: "ServiceCard", id: "svc-bill", name: "Billing API", status: "degraded", latency: "284ms", region: "eu-west-1" },
    ],
  },
  right: {
    type: "Card",
    id: "status-panel",
    title: "Rollout status",
    children: [
      {
        type: "Steps",
        id: "rollout-steps",
        items: [
          { title: "Traffic shifted off eu-west-1", status: "done" },
          { title: "Warming Billing API cache", status: "current" },
          { title: "Verify p95 below 50ms", status: "todo" },
        ],
      },
    ],
  },
};

const DELTA_STEPS: Array<{ label: string; delta: UiDelta }> = [
  {
    label: "1. Add a custom React component into TopSplit.left",
    delta: [
      "add",
      "services",
      { type: "ServiceCard", id: "svc-search", name: "Search Index", status: "healthy", latency: "31ms", region: "us-east-1" },
    ],
  },
  {
    label: "2. Patch Billing API props without remounting",
    delta: ["patch", "svc-bill", { status: "healthy", latency: "36ms" }],
  },
  {
    label: "3. Patch Global p95 KPI in TopSplit.top",
    delta: ["patch", "stat-p95", { value: "27ms", delta: -0.36 }],
  },
  {
    label: "4. Add recovery confirmation into TopSplit.right",
    delta: [
      "add",
      "status-panel",
      {
        type: "Alert",
        id: "recovered",
        tone: "good",
        title: "All services healthy",
        text: "Billing API p95 fell from 284ms to 36ms. Pinned state stayed intact.",
      },
    ],
  },
];

/** Live interactive proof of Reuse-First Custom React + TopSplit Spatial Layout + Streaming Tuple Deltas. */
export function DeltaShowcase({ theme }: { theme?: ArtifactTheme }) {
  const { tree, apply, reset, version } = useUiDeltaStream(INITIAL_SPEC, SERVICE_CATALOG);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [asked, setAsked] = useState<string | null>(null);

  useEffect(() => {
    if (!playing) return;
    if (typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setPlaying(false); // eslint-disable-line react-hooks/set-state-in-effect
      return;
    }
    const id = window.setInterval(() => {
      setStep((cur) => {
        if (cur >= DELTA_STEPS.length) {
          reset(INITIAL_SPEC);
          return 0;
        }
        apply(DELTA_STEPS[cur]!.delta);
        return cur + 1;
      });
    }, 2200);
    return () => window.clearInterval(id);
  }, [playing, apply, reset]);

  const applyNext = () => {
    setPlaying(false);
    if (step >= DELTA_STEPS.length) {
      reset(INITIAL_SPEC);
      setStep(0);
      return;
    }
    apply(DELTA_STEPS[step]!.delta);
    setStep((c) => c + 1);
  };

  const replay = () => {
    reset(INITIAL_SPEC);
    setStep(0);
    setPlaying(true);
  };

  return (
    <div className={`board-shell ${s.deltaShell}`}>
      <div className={s.deltaGrid}>
        <div className={s.deltaCodePane}>
          <div className={s.paneHead}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <b>Delta stream</b>
              <span className="board-chip board-chip-blue">v{version}</span>
            </div>
            <div className={s.frameControls}>
              <button type="button" className={`board-btn board-btn-ghost ${s.frameAction}`} onClick={applyNext}>
                {step >= DELTA_STEPS.length ? "Reset" : "Step"}
              </button>
              <button
                type="button"
                className={`board-btn board-btn-ghost ${s.frameAction}`}
                onClick={() => (step >= DELTA_STEPS.length ? replay() : setPlaying((p) => !p))}
              >
                <Icon name={step >= DELTA_STEPS.length ? "replay" : playing ? "pause" : "play"} />
                <span className={s.ghostBtnText}>{step >= DELTA_STEPS.length ? "Replay" : playing ? "Pause" : "Play"}</span>
              </button>
            </div>
          </div>

          <div className={s.deltaFeed}>
            <div className={s.deltaPromptLine}>
              <span className={s.deltaMetaLabel}>1-line signature sent to the model</span>
              <code>ServiceCard(name, status, latency, region)</code>
            </div>
            {DELTA_STEPS.map((item, idx) => {
              const active = idx < step;
              const current = idx === step - 1;
              return (
                <div
                  key={item.label}
                  className={s.deltaRow}
                  data-applied={active}
                  data-current={current}
                >
                  <span className={s.deltaRowLabel}>{item.label}</span>
                  <code>{JSON.stringify(item.delta)}</code>
                </div>
              );
            })}
          </div>
        </div>

        <div className={s.deltaPreviewPane}>
          <div className={s.paneHead}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
              <b>TopSplit + Custom React</b>
              <span className="board-chip board-chip-neutral">Live</span>
            </div>
            <span className={s.meter}>Click Pin while deltas run</span>
          </div>
          <div className={s.deltaStage}>
            <NetraUi
              spec={tree}
              theme={theme}
              catalog={SERVICE_CATALOG}
              components={CUSTOM_COMPONENTS}
              onAsk={(text) => {
                setAsked(text);
                window.setTimeout(() => setAsked(null), 4000);
              }}
            />
            {asked ? (
              <div className={s.note} role="status" style={{ marginTop: 12 }}>
                <span>Action raised: &quot;{asked}&quot;</span>
                <a className={s.textLink} href={`/demo?q=${encodeURIComponent(asked)}`}>
                  Run in chat <Icon name="arrow" />
                </a>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
