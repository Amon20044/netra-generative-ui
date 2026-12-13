import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RunWorkspaceView, AgentTrailView } from "../dist/client/index.js";
import { foldRunEvents } from "../dist/agent/index.js";

const mk = (seq, type, payload = {}, channel = "execution", source = { manager_id: "m" }) => ({ event_id: `e${seq}`, run_id: "run_ui", seq, timestamp: new Date(1_700_000_000_000 + seq * 1000).toISOString(), type, channel, source, payload });
const events = [
  mk(1, "run.started", {}, "control"),
  mk(2, "graph.updated", { nodes: [{ id: "intent", label: "Understanding the question", status: "done", needs: [], ms: 40 }], edges: [] }),
  mk(3, "graph.updated", { nodes: [{ id: "swarm", label: "Agents", status: "running", needs: ["intent"] }], edges: [{ from: "intent", to: "swarm" }] }),
  mk(4, "narration.message", { text: "Let me research this for you…" }, "narration"),
  mk(5, "tool.started", { call_id: "c1", tool_name: "web.search", summary: "Searching for “propeller”" }),
  mk(6, "tool.completed", { call_id: "c1", tool_name: "web.search", summary: "Searching for “propeller”", ms: 120, result: "2 sources", attempts: 1 }),
  mk(7, "approval.requested", { call_id: "ap1", tool_name: "mail.send", summary: "Send the summary by email" }, "control"),
];
const render = (state, props = {}) => renderToStaticMarkup(React.createElement(RunWorkspaceView, { run: state, ...props }));

test("workspace: while running it is one line, \"Thinking\", plus the approval card; opened, the manager's sentences, lookups and Stop", () => {
  const html = render(foldRunEvents(events), { working: true, onCommand: () => {} });
  assert.match(html, />Thinking</);
  assert.doesNotMatch(html, /Let me research this for you/, "closed: only the one line");
  assert.doesNotMatch(html, /tool call|web\.search|\d+ of \d+ steps|>Stop</, "no technical words, counters or buttons in the closed view");
  assert.match(html, /Needs your approval/); assert.match(html, /Send the summary by email/);
  assert.match(html, />Approve</); assert.match(html, />Deny</);
  const open = render(foldRunEvents(events), { working: true, onCommand: () => {}, expanded: true });
  assert.match(open, /Searching for “propeller”: 2 sources\./); assert.match(open, />Stop</);
  assert.doesNotMatch(open, /Let me research this for you/, "a starting line is dropped once something newer is said");
  assert.doesNotMatch(open, /web\.search|Technical details/);
  assert.doesNotMatch(render(foldRunEvents(events), { working: true, expanded: true }), />Stop<|>Approve</, "no commands without a handler");
});

test("workspace: finished it reads \"Thought for\"; the inspector is opt-in and shows seq, tools and the log", () => {
  const state = foldRunEvents([...events, mk(8, "run.completed", {}, "control")]);
  assert.match(render(state), /Thought for 7s/, "finished: one quiet line");
  assert.doesNotMatch(render(state), />Stop<|Thinking</);
  const calm = render(state, { expanded: true });
  assert.match(calm, /Searching for/); assert.match(calm, />Done</);
  assert.doesNotMatch(calm, /Technical details|seq 8|web\.search/);
  assert.match(render(state, { expanded: true, inspector: true }), /Technical details/);
  const tech = render(state, { expanded: true, technical: true });
  assert.match(tech, /seq 8/); assert.match(tech, /web\.search/); assert.match(tech, /intent/); assert.match(tech, /#4 narration\.message/);
});

test("workspace: nothing to show means nothing rendered; failed and stopped runs say so", () => {
  assert.equal(render(null), ""); assert.equal(render(foldRunEvents([])), "");
  assert.match(render(foldRunEvents([mk(1, "run.started", {}, "control"), mk(2, "run.failed", { summary: "boom" }, "control")])), /Ran into a problem/);
  assert.match(render(foldRunEvents([mk(1, "run.started", {}, "control"), mk(2, "run.cancelled", {}, "control")])), /Stopped/);
});

const trail = (stages, props = {}) => renderToStaticMarkup(React.createElement(AgentTrailView, { stages, ...props }));
const st = (id, role, status, extra = {}) => ({ id, role, label: id, status, ...extra });

test("trail: one \"Thinking\" line while working, even before the first step; opened, plain sentences and the pages read", () => {
  assert.match(trail([], { working: true }), />Thinking</);
  assert.equal(trail([]), "");
  const live = [st("intent", "intent", "done", { detail: "3d", at: 1000, ms: 400 }), st("research", "research", "start", { at: 1400 })];
  const closed = trail(live, { working: true });
  assert.match(closed, />Thinking</); assert.doesNotMatch(closed, /Manager|Researcher|Intent|→|research this/);
  const open = trail(live, { working: true, expanded: true });
  assert.match(open, /I&#x27;ll put together a scene you can turn around\./); assert.match(open, /Looking into this…/);
  assert.match(open, /data-status="running"/);
  assert.doesNotMatch(open, /Manager:|Researcher:/, "no agent names");
});

test("trail: finished reads \"Thought for\", lists sources as links; a saved answer cut short says so", () => {
  const done = [st("intent", "intent", "done", { detail: "chart", at: 1000, ms: 500 }), st("research", "research", "done", { at: 1500, ms: 4000, sources: [{ title: "Roadster", url: "https://example.org/r" }] })];
  assert.match(trail(done), /Thought for 5s/);
  const open = trail(done, { expanded: true });
  assert.match(open, /I read 1 source, mainly “Roadster”\./); assert.match(open, /href="https:\/\/example\.org\/r"/); assert.match(open, />Done</);
  assert.match(trail([st("builder", "builder", "start", { at: 1000 })]), /Stopped before it finished/);
});
