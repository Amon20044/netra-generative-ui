/**
 * The intent engine, decision-style: a language model (DeepSeek V4.1 Flash, large context) answers a few narrow, typed questions about the
 * student's message in context (earlier turns, scenes on screen, attached data), each in its own small parallel call that returns a JSON
 * choice with a confidence: which medium, how it relates to what is on screen, which kind of 2D or 3D answer, and yes/no checks (a physical
 * thing? needs research? a recent event? something that moves?). The answers are combined in code (not by another model); when confidence
 * is low or a call fails, the rule engine decides. Hard vetoes (a refusal of visuals, host capabilities) still win in the plan merge.
 */
import type { Planner, PlannerProposal } from 'netra-engine/server';

export type IntentMedium = '3d' | 'ui' | 'chart' | 'quiz' | 'text';

export type Kind3d = 'object_device' | 'mechanism' | 'vehicle_flight' | 'molecule_crystal' | 'anatomy_biology' | 'astronomy_orbit' | 'structure_building' | 'earth_weather' | 'physics_experiment';
export type Kind2d = 'process_flow' | 'labelled_diagram' | 'algorithm' | 'math_graph' | 'simulation' | 'comparison' | 'timeline';

export interface IntentDecision {
  /** The branch under the medium (which kind of 3D or 2D answer), chosen in the same call. */
  kind3d?: Kind3d;
  kind2d?: Kind2d;
  medium: IntentMedium | null;
  mediumConfidence: number;
  relation: 'new_topic' | 'continue_scene' | 'edit_scene' | 'edit_visual' | 'chit_chat';
  physical: number;
  research: number;
  recent: number;
  animate: number;
  probabilities: Record<string, number>;
}

export interface IntentInput {
  query: string;
  history?: string[];
  scenes?: number;
  hasData?: boolean;
}

const MEDIUM: Record<string, string> = {
  model3d: 'A 3D model the student can rotate: the subject is a concrete physical thing whose shape, parts, arrangement or motion matter (organs, cells, molecules, crystals, machines, engines, motors, pumps, vehicles, aircraft, spacecraft, structures, landforms, weather systems, fireworks, instruments, mechanisms, orbits). "How does X work" about such a thing is a 3D model.',
  diagram: 'An interactive or animated 2D diagram: abstract processes and cycles, optics ray diagrams, circuits, algorithms, proofs, maths, economics, history, comparisons of ideas, calculators.',
  chart: 'A chart, graph, plot, table or timeline of data or numbers.',
  quiz: 'A quiz or practice questions to test the student.',
  text: 'Plain text only: greetings, thanks, small talk or a one-line fact.',
};
const RELATION: Record<string, string> = {
  new_topic: 'A new question, not about anything already on screen.',
  continue_scene: 'Asks about or continues the 3D scene already on screen (it, this, that part, step 2, again, what does the X do, how does that part move).',
  edit_scene: 'Asks to change the 3D scene on screen (make it bigger, recolour, add or remove a part, hide labels, slow it down).',
  edit_visual: 'Asks to change a 2D visual on screen.',
  chit_chat: 'Thanks, greetings or small talk.',
};

const KIND3D: Record<Kind3d, string> = {
  object_device: 'A single object or device and its parts (a pen, a camera, a phone, a lamp, a tool).',
  mechanism: 'Linked moving parts: gears, cranks, pistons, levers, pulleys, hinges, valves, locks, clocks, engine internals.',
  vehicle_flight: 'Something that travels or flies: cars, trains, ships, aircraft, drones, rockets, spacecraft, a ball in flight.',
  molecule_crystal: 'Molecules, atoms, bonds, crystal lattices, DNA, proteins.',
  anatomy_biology: 'Organs, cells, tissues, plants, animals, the body.',
  astronomy_orbit: 'Planets, moons, stars, orbits, eclipses, seasons, tides.',
  structure_building: 'Buildings, bridges, dams, towers, tunnels, cranes.',
  earth_weather: 'Landforms, volcanoes, earthquakes, rivers, storms, tornadoes, clouds.',
  physics_experiment: 'A physics setup that moves by its laws: projectiles, pendulums, springs, collisions, inclined planes, pressure, buoyancy, fluids, fireworks.',
};
const KIND2D: Record<Kind2d, string> = {
  process_flow: 'A process, cycle or pipeline in steps.',
  labelled_diagram: 'A labelled flat diagram: optics rays, circuits, forces, maps.',
  algorithm: 'An algorithm or data structure stepping through.',
  math_graph: 'A maths idea: graphs of functions, geometry, proofs, calculus.',
  simulation: 'An interactive calculator or simulation with inputs.',
  comparison: 'A comparison of options or concepts.',
  timeline: 'Events in time order.',
};
const QUESTIONS = {
  medium: { instructions: 'How should a visual AI tutor for class 11-12 science and engineering answer the latest student message? An explicit request for a medium (in 3D, as a chart, quiz me) wins.' },
  relation: { instructions: 'How does the latest message relate to what is already on screen?' },
  physical: { instructions: 'Is the subject of the latest message a concrete physical object, organism or system whose 3D shape, parts or motion matter?' },
  research: { instructions: 'Would a good answer need facts, numbers, names or events looked up from sources?' },
  recent: { instructions: 'Is the latest message about events, products or results from the last two years?' },
  animate: { instructions: 'Does the answer involve something moving, flowing, changing or happening in steps?' },
};

/** Send one system + user prompt to a language model and return its text (the route binds DeepSeek V4.1 Flash). */
export type AskModel = (system: string, prompt: string, signal: AbortSignal) => Promise<string>;

function contextOf(i: IntentInput): string {
  const lines = [`Latest student message: ${i.query.slice(0, 2000)}`];
  if (i.history?.length) lines.push(`Earlier student messages, oldest first: ${i.history.slice(-6).map((h) => JSON.stringify(h.slice(0, 400))).join(' | ')}`);
  lines.push(`3D scenes already on screen: ${i.scenes ?? 0}`);
  if (i.hasData) lines.push('The student attached a data file.');
  return lines.join('\n');
}

const JUDGE = 'You are a careful classifier for a visual AI tutor (class 11-12 science, maths and engineering). Read the context, then answer ONLY with the JSON object asked for: no prose, no code fences.';

function choicePrompt(question: string, options: Record<string, string>, ctx: string): string {
  return `${ctx}\n\nQuestion: ${question}\nOptions:\n${Object.entries(options).map(([k, v]) => `- ${k}: ${v}`).join('\n')}\nReply with {"choice": "<one option key>", "confidence": <0..1, how sure you are>}`;
}

const parseJson = (t: string): Record<string, unknown> | null => { try { const m = /\{[\s\S]*\}/.exec(t); return m ? (JSON.parse(m[0]) as Record<string, unknown>) : null; } catch { return null; } };
const clamp01 = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : d);

/**
 * Four narrow questions, asked in parallel (latency is the slowest one, not the sum): medium, relation to what is on screen, the kind of
 * 3D and 2D answer, and the yes/no flags. Null when the medium question itself fails; the other answers fall back to neutral values.
 */
export async function decideIntent(input: IntentInput, opts: { ask: AskModel; timeoutMs?: number; signal?: AbortSignal }): Promise<IntentDecision | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 4500);
  const onAbort = () => controller.abort();
  opts.signal?.addEventListener('abort', onAbort, { once: true });
  const ctx = contextOf(input);
  const ask = (prompt: string) => opts.ask(JUDGE, prompt, controller.signal).then(parseJson).catch(() => null);
  try {
    const [m, r, k, f] = await Promise.all([
      ask(choicePrompt(QUESTIONS.medium.instructions, MEDIUM, ctx)),
      ask(choicePrompt(QUESTIONS.relation.instructions, RELATION, ctx)),
      ask(`${ctx}\n\nQuestion A: if this were answered with a 3D model, which kind?\n${Object.entries(KIND3D).map(([key, v]) => `- ${key}: ${v}`).join('\n')}\nQuestion B: if it were answered with a 2D visual, which kind?\n${Object.entries(KIND2D).map(([key, v]) => `- ${key}: ${v}`).join('\n')}\nReply with {"kind3d": "<key>", "kind2d": "<key>"}`),
      ask(`${ctx}\n\nAnswer each with a probability from 0 to 1 that the answer is yes:\nphysical: ${QUESTIONS.physical.instructions}\nresearch: ${QUESTIONS.research.instructions}\nrecent: ${QUESTIONS.recent.instructions}\nanimate: ${QUESTIONS.animate.instructions}\nReply with {"physical": p, "research": p, "recent": p, "animate": p}`),
    ]);
    const pick: Record<string, IntentMedium> = { model3d: '3d', diagram: 'ui', chart: 'chart', quiz: 'quiz', text: 'text' };
    const choice = typeof m?.choice === 'string' ? m.choice : '';
    if (!pick[choice]) return null;
    const rel = typeof r?.choice === 'string' && r.choice in RELATION ? (r.choice as IntentDecision['relation']) : 'new_topic';
    return {
      kind3d: typeof k?.kind3d === 'string' && k.kind3d in KIND3D ? (k.kind3d as Kind3d) : undefined,
      kind2d: typeof k?.kind2d === 'string' && k.kind2d in KIND2D ? (k.kind2d as Kind2d) : undefined,
      medium: pick[choice] ?? null,
      mediumConfidence: clamp01(m?.confidence, 0.6),
      relation: rel,
      physical: clamp01(f?.physical, 0.5),
      research: clamp01(f?.research, 0.5),
      recent: clamp01(f?.recent, 0),
      animate: clamp01(f?.animate, 0.5),
      probabilities: { [choice]: clamp01(m?.confidence, 0.6) },
    };
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
  }
}

/** Combine the calibrated answers into one medium (code, not another model call). Null = let the rules decide. */
export function chooseMedium(d: IntentDecision, scenes = 0): IntentMedium | null {
  // A follow-up about the scene on screen stays with that scene.
  if (scenes > 0 && (d.relation === 'continue_scene' || d.relation === 'edit_scene') && d.medium !== 'chart' && d.medium !== 'quiz') return '3d';
  if (d.relation === 'chit_chat' && d.mediumConfidence < 0.9) return 'text';
  // Calibrated: at or above even odds the decision stands; below it the rule engine (its fallback) decides.
  return d.medium && d.mediumConfidence >= 0.5 ? d.medium : null;
}

/**
 * How to build each branch: which tools, which rig, which physics. Added to the plan's "form", which the composer follows. Model first
 * (correct parts, proportions and hierarchy), then motion on that hierarchy about the right pivots and axes, then narration.
 */
export const BUILD_GUIDE: Record<Kind3d | Kind2d, string> = {
  object_device: 'a 3D model of the object: real proportions, every named part as its own child of the body, a cutaway or explode for the inside, labels on the parts the answer names',
  mechanism: 'a 3D mechanism: each moving link is a child of what drives it, pivots at the real joint centres (hinge, axle, crank pin), spin/swing about the true axis, one driver motion that every link follows; no parts floating apart',
  vehicle_flight: 'a 3D vehicle rig: one root (body) with wheels, wings, engines, nozzles and plumes as children; motion on the ROOT (a path track for a route or arc, gravity-correct arcs, ease in on launch); centre of mass inside the body; thrust and lift arrows that appear while acting and fade after',
  molecule_crystal: 'a 3D molecule: atoms as spheres in standard CPK colours and relative sizes, bonds as spans between atom centres, real bond angles (VSEPR), lone pairs if they matter, slow turntable spin',
  anatomy_biology: 'a 3D anatomy model: organic shapes (sphere, capsule, lathe, smooth SDF), a translucent outer layer over the inner parts, cutaway to show inside, labels with short roles, the flow (blood, air, food) as moving particles or arrows',
  astronomy_orbit: 'a 3D orbit scene: bodies with orbit paths (path tracks on circles), correct order and direction, tilt where it matters, a note that sizes and distances are not to scale',
  structure_building: 'a 3D structure: load-bearing members as spans between joints, real proportions, forces as arrows (compression in, tension out), ground contact solid',
  earth_weather: 'a 3D earth-science scene: a cutaway block or landform, layers in section, the moving agent (magma, wind, water) as particles or arrows along paths',
  physics_experiment: 'a 3D physics setup whose motion follows the law exactly: closed-form keyframes (projectile y = v0 t sin a - g t^2/2, pendulum angle, spring x = A cos wt), the numbers shown, vectors drawn to scale; never animate by eye',
  process_flow: 'the built-in Flowchart (use="flowchart", or a Flowchart node in use="ui"): card nodes with icons, branches and labelled links, laid out for you. Hand-write only a looping animation it cannot show',
  labelled_diagram: 'a clean labelled 2D diagram (SVG) with arrows and a short caption per label',
  algorithm: 'an animated step-through the student can play and pause',
  math_graph: 'an interactive graph or construction that changes with a slider',
  simulation: 'a live calculator: the UI catalogue Form with sliders, results (formulas such as pmt) and a chart; it recomputes as the reader drags with no custom code. Hand-write code only for a moving physical simulation',
  comparison: 'the built-in Compare layout or a Table in use="ui", key differences marked with tones. Hand-write only when the data is not rows or columns',
  timeline: 'the built-in Timeline component in use="ui" (events in order, each with a date and one line)',
};

/** The decision as a proposal for the package's planner merge (the rules' vetoes and host capabilities still apply). */
export function proposalOf(medium: IntentMedium, d: IntentDecision): PlannerProposal {
  const animated = d.animate >= 0.5;
  const research = d.research >= 0.5;
  const form3d = d.kind3d ? BUILD_GUIDE[d.kind3d] : undefined, form2d = d.kind2d ? BUILD_GUIDE[d.kind2d] : undefined;
  switch (medium) {
    case '3d': return { features: { scene3d: true, interactive: true, quiz: false, charts: false, research }, visual: 'animated', motion: animated ? 'step-through' : 'subtle', intent: 'model3d', ...(form3d ? { form: form3d } : {}), source: 'model' } as PlannerProposal;
    case 'chart': return { features: { scene3d: false, charts: true, quiz: false, research }, visual: animated ? 'animated' : 'static', motion: animated ? 'subtle' : 'none', source: 'model' } as PlannerProposal;
    case 'quiz': return { features: { quiz: true, scene3d: false, research: false }, source: 'model' } as PlannerProposal;
    case 'text': return { visual: 'none', features: { scene3d: false, quiz: false, research: false }, source: 'model' } as PlannerProposal;
    default: return { features: { scene3d: false, quiz: false, research }, visual: animated ? 'animated' : 'static', motion: animated ? 'step-through' : 'none', ...(form2d ? { form: form2d } : {}), source: 'model' } as PlannerProposal;
  }
}

/** A planner for createArtifactStreamResponse: the decision-style model judge decides; the rules decide when it is unsure or unreachable. */
export function decisionPlanner(opts: { ask: AskModel; timeoutMs?: number; fallback?: Planner; onDecision?: (d: IntentDecision | null, medium: IntentMedium | null, ms: number) => void }): Planner {
  return async (context: Parameters<Planner>[0]) => {
    const t0 = Date.now();
    const d = await decideIntent({ query: context.query, history: context.history, scenes: context.scenes, hasData: context.hasData }, { ask: opts.ask, timeoutMs: opts.timeoutMs, signal: context.signal });
    const medium = d ? chooseMedium(d, context.scenes ?? 0) : null;
    opts.onDecision?.(d, medium, Date.now() - t0);
    if (d && medium) return proposalOf(medium, d);
    // Unsure or unreachable: an optional second planner, else the rules alone.
    if (opts.fallback) { try { return await opts.fallback(context); } catch { /* rules */ } }
    return {};
  };
}
