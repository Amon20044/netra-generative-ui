"use client";

import * as React from "react";

export interface ArtifactBoundaryProps {
  children: React.ReactNode;
  /** Source shown (and copyable) when rendering fails, so nothing is ever lost. */
  source?: string;
  title?: string;
  /** Called once per failure, e.g. to log. */
  onError?: (error: Error) => void;
}

interface State {
  error: Error | null;
  showSource: boolean;
}

/**
 * The reconciling layer's last line of defence on the client: if one visual
 * throws while rendering, only that visual is replaced by a calm fallback with a
 * code view, and the rest of the conversation keeps working. A new `source`
 * (e.g. the stream delivered the final version) resets it and tries again.
 */
export class ArtifactBoundary extends React.Component<ArtifactBoundaryProps, State> {
  override state: State = { error: null, showSource: false };

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  override componentDidCatch(error: Error): void {
    try {
      this.props.onError?.(error);
    } catch {
      /* a logger must never throw into React */
    }
  }

  override componentDidUpdate(prev: ArtifactBoundaryProps): void {
    if (this.state.error && prev.source !== this.props.source) this.setState({ error: null, showSource: false });
  }

  override render(): React.ReactNode {
    if (!this.state.error) return this.props.children;
    const { source, title } = this.props;
    return (
      <div
        role="status"
        style={{
          border: "1px solid rgba(255,255,255,.12)",
          borderRadius: 16,
          padding: 16,
          fontSize: 14,
          lineHeight: 1.5,
          color: "inherit",
          background: "rgba(255,255,255,.04)",
        }}
      >
        <div style={{ fontWeight: 600 }}>{title ? `“${title}” couldn’t be displayed` : "This visual couldn’t be displayed"}</div>
        <div style={{ opacity: 0.7, marginTop: 4 }}>The rest of the answer is unaffected.</div>
        {source ? (
          <>
            <button
              type="button"
              onClick={() => this.setState((s) => ({ showSource: !s.showSource }))}
              style={{ marginTop: 10, font: "inherit", fontSize: 13, background: "transparent", color: "inherit", border: "1px solid rgba(255,255,255,.2)", borderRadius: 999, padding: "6px 14px", cursor: "pointer" }}
            >
              {this.state.showSource ? "Hide code" : "Show code"}
            </button>
            {this.state.showSource && (
              <pre style={{ marginTop: 10, maxHeight: 280, overflow: "auto", fontSize: 12, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>{source}</pre>
            )}
          </>
        ) : null}
      </div>
    );
  }
}
