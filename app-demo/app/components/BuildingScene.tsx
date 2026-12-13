"use client";

import { HtmlArtifactPreview, type ArtifactTheme } from "netra-engine/client";
import { CHAT_THEMES } from "../lib/theme";

const empty = '<div class="nx3d" data-nx3d="1" data-spec="{&quot;live&quot;:true}"></div>';
const options = { allowScripts: true, allowInlineStyles: true, allowStyleTags: true, autoResize: true, minHeight: 380 };

export function BuildingScene({ ops, theme = CHAT_THEMES.dark }: { ops?: unknown[]; theme?: ArtifactTheme }) {
  return (
    <div
      aria-label="Building 3D scene"
      aria-busy="true"
      style={{
        minHeight: 380,
        borderRadius: 16,
        backgroundImage: "radial-gradient(var(--bui-line-strong) 1px, transparent 1px)",
        backgroundSize: "20px 20px",
      }}
    >
      {ops ? (
        <HtmlArtifactPreview html={empty} options={options} bare title="3D build preview" theme={theme} liveOps={ops} />
      ) : (
        <span role="status" className="inline-flex items-center gap-2 p-4 text-sm text-[var(--bui-ink-2)]">
          <span className="h-2 w-2 rounded-full bg-[var(--bui-accent)] motion-safe:animate-pulse" />
          Preparing the 3D scene...
        </span>
      )}
    </div>
  );
}
