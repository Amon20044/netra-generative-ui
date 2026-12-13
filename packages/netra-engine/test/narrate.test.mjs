// The manager's voice: every step reads as a first-person sentence from the agent doing it.
import test from "node:test";
import assert from "node:assert/strict";
import { narrate, formatWorked, agentName } from "../dist/client/index.js";

test("narration: the agents speak in the first person, while working and when done", () => {
  assert.equal(narrate({ id: "research", label: "Researching", status: "start", role: "research" }), "Looking into this…");
  assert.equal(narrate({ id: "research", label: "Researching", status: "done", role: "research", sources: [{ title: "Tesla Roadster (second generation)", url: "u" }, { title: "Elon Musk's Tesla Roadster", url: "v" }, { title: "Tesla", url: "w" }] }),
    "I read 3 sources, mainly “Tesla Roadster (second generation)” and “Elon Musk's Tesla Roadster”.");
  assert.match(narrate({ id: "research", label: "Researching", status: "done", role: "research", detail: "no results" }), /couldn't find solid sources/);
  assert.equal(narrate({ id: "intent", label: "Understanding", status: "done", role: "intent", detail: "3D scene" }), "I'll put together a scene you can turn around.");
  assert.equal(narrate({ id: "intent", label: "Understanding", status: "done", role: "intent", detail: "interactive visual (intent engine)" }), "I'll lay this out so you can try it yourself.", "no internal names, and nothing says a screen is being made");
  assert.equal(narrate({ id: "design", label: "Sketching the layout", status: "done", detail: "input → process → result flow; 4 columns on desktop, reflowing to a vertical spine on phones" }), "Sketched the layout.", "layout specs stay out of the trail");
  assert.equal(narrate({ id: "build-x", label: "Building the 3D model", status: "start", role: "builder" }), "Constructing the scene…");
  assert.equal(narrate({ id: "repairs-x", label: "Checking", status: "done", role: "tester", detail: "3 fixed automatically" }), "Tidied 3 small things.");
  assert.equal(narrate({ id: "look-1", label: "Review", status: "done", role: "reviewer", detail: "1 fix applied" }), "Checked it over and tidied 1 small thing.", "no 'Review: ...' prefix");
  assert.equal(narrate({ id: "x", label: "Weather lookup", status: "error", detail: "Timed out" }), "Weather lookup took too long, so I carried on without it.");
  assert.doesNotMatch(narrate({ id: "design", label: "Sketching the layout", status: "error", detail: "design timed out after 4000ms" }), /ms|design timed/, "no raw error text reaches the reader");
  assert.match(narrate({ id: "x", label: "Lookup", status: "error", detail: "TypeError: x is undefined" }), /^Lookup didn't work out this time/);
  assert.equal(narrate({ id: "policy", label: "Policy", status: "done", detail: "Applied" }), "Policy: applied.");
  assert.equal(agentName({ id: "research", label: "", status: "done", role: "research" }), "Researcher");
});

test("narration never says a screen, visual or component is being made", () => {
  const steps = [
    { id: "compose", label: "Writing the answer", status: "start", role: "composer" },
    { id: "compose", label: "Writing the answer", status: "done", role: "composer", detail: "2 visuals" },
    { id: "enrich", label: "Adding the visual", status: "done", role: "composer", detail: "added" },
    { id: "check", label: "Checking every visual", status: "start", role: "reviewer" },
    { id: "check", label: "Checking every visual", status: "done", role: "reviewer", detail: "1 fixed, 0 removed" },
    { id: "check", label: "Checking every visual", status: "done", role: "reviewer", detail: "no issues" },
    { id: "model3d", label: "Building the 3D model", status: "done", role: "builder", detail: "14 parts" },
    { id: "model3d", label: "Building the 3D model", status: "error", role: "builder", detail: "Unexpected token } in JSON" },
    { id: "reference", label: "Finding a reference photo", status: "start", role: "research" },
    { id: "reference", label: "Finding a reference photo", status: "done", role: "research", detail: "photo of Tesla Roadster (Wikipedia)" },
    { id: "intent", label: "Understanding", status: "done", role: "intent", detail: "generative UI component" },
  ].map(narrate);
  for (const line of steps) assert.doesNotMatch(line, /visual|component|\bui\b|html|3d model|json|token|render|widget/i, line);
  assert.deepEqual(steps.slice(6, 10), ["The scene is ready, 14 parts in all.", "The scene didn't work out this time, so I carried on without it.", "Finding a photo to work from…", "Found a photo of Tesla Roadster to work from."]);
});

test("worked-for times read like a person would say them", () => {
  assert.equal(formatWorked(8_400), "8s");
  assert.equal(formatWorked(72_000), "1m 12s");
  assert.equal(formatWorked(120_000), "2m");
  assert.equal(formatWorked(3_900_000), "1h 5m");
});
