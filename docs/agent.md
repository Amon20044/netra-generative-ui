---
title: Set up with a coding agent
description: Hand Claude Code, Codex, Cursor or any coding agent one brief and let it wire Netra into your app.
---
Netra ships plain-text integration files so a coding agent can inspect your codebase, reuse your existing components and wire a clean generative UI setup without manual boilerplate.

## Public reference files

- [/llms.txt](/llms.txt) is a short overview of every capability and export path.
- [/llms-full.txt](/llms-full.txt) contains this entire documentation site in one plain-text file.
- [/agent/SKILL.md](/agent/SKILL.md) is a skill for Claude Code.
- [/agent/netra-engine.md](/agent/netra-engine.md) is a drop-in guide for `AGENTS.md` and Codex.
- [/agent/netra-engine.mdc](/agent/netra-engine.mdc) is a project rule for Cursor.

## One-command install per agent

```bash title="Claude Code"
mkdir -p .claude/skills/netra-engine && curl -fsSL https://netra.arisyn.studio/agent/SKILL.md -o .claude/skills/netra-engine/SKILL.md
```

```bash title="Codex"
curl -fsSL https://netra.arisyn.studio/agent/netra-engine.md >> AGENTS.md
```

```bash title="Cursor"
mkdir -p .cursor/rules && curl -fsSL https://netra.arisyn.studio/agent/netra-engine.mdc -o .cursor/rules/netra-engine.mdc
```

## Copy-paste brief for any coding agent

Paste this into your agent session. Mention the components you want reused (for example your `components/ui/` shadcn folder) and your model provider.

```brief
Integrate Netra (netra-engine) into this project. Read /llms-full.txt first. Check which netra-engine version is installed and which export paths it exposes. Build from the repository if the registry release does not yet include netra-engine/ui.
Inspect our existing component library (such as shadcn/ui, Radix or Tailwind primitives), design tokens, spacing, typography, accessibility and light/dark themes.
Follow Netra's three-tier reuse hierarchy:
1. Register our existing domain and shadcn/ui React components with defineUiComponent and createUiCatalog so the model reuses them first with compact 1-line tuple signatures.
2. Compose answers with predefined spatial layouts (Split, TopSplit, Bento, Dashboard, Report, Compare, Detail, Guide) so the model places components in top, left, right or bento regions without writing CSS.
3. Keep custom HTML sandboxed as a last resort only when no reusable component and layout can explain the answer.
Use useUiDeltaStream and <NetraUi components={...} catalog={...} /> for incremental streaming updates without remounting React state. Map our light and dark tokens to the Netra theme so iframes match color-scheme and stay transparent.
Keep API keys strictly on the server inside createArtifactRoute. Add auth and rate limits.
Test keyboard navigation, 390px mobile width, light and dark modes, reduced motion, malformed props and stream reconnects. Report bundle impact and test results.
```
