/**
 * Prompt library: ready-made, prefillable prompts for every kind of user. Each one
 * is written the way a real person would ask, states the outcome (not the
 * implementation) and is tagged so the director's behaviour on it is testable.
 * Use `promptsFor(persona)` for a persona's chips, `suggestPrompts(text)` for
 * "you might also ask", and prefill the composer with `prompt` (users can edit it
 * before sending).
 */

export type PersonaId =
  | "curious"
  | "student"
  | "teacher"
  | "developer"
  | "designer"
  | "scientist"
  | "ml"
  | "health"
  | "business"
  | "creator"
  | "kid"
  | "accessible";

export interface Persona {
  id: PersonaId;
  label: string;
  blurb: string;
}

export const PERSONAS: Record<PersonaId, Persona> = {
  curious: { id: "curious", label: "Just curious", blurb: "Understand how things around you work." },
  student: { id: "student", label: "Student", blurb: "Learn a topic step by step and check your understanding." },
  teacher: { id: "teacher", label: "Teacher", blurb: "Explanations and visuals you can put in front of a class." },
  developer: { id: "developer", label: "Developer", blurb: "Algorithms, systems and the code behind them." },
  designer: { id: "designer", label: "Designer", blurb: "Beautiful, spaced, on-brand interfaces." },
  scientist: { id: "scientist", label: "Scientist", blurb: "Physics, chemistry and the maths behind them." },
  ml: { id: "ml", label: "ML / data", blurb: "Models, spaces, loss surfaces and data." },
  health: { id: "health", label: "Biology & health", blurb: "Cells, organs and how bodies work." },
  business: { id: "business", label: "Business", blurb: "Numbers, comparisons and plans, clearly shown." },
  creator: { id: "creator", label: "Creator", blurb: "Atmosphere, stories and visual ideas." },
  kid: { id: "kid", label: "Young learner", blurb: "Friendly, simple, playful explanations." },
  accessible: { id: "accessible", label: "Text-first", blurb: "Calm, still, screen-reader-friendly answers." },
};

export interface LibraryPrompt {
  id: string;
  persona: PersonaId;
  label: string;
  hint: string;
  emoji: string;
  /** The full message to send (or to prefill into the composer). */
  prompt: string;
  /** Words used by `suggestPrompts`. */
  topics: string[];
  /** Request-body overrides, e.g. `{ preferences: { animation: "off" } }`. */
  body?: Record<string, unknown>;
}

const P = (persona: PersonaId, id: string, emoji: string, label: string, hint: string, prompt: string, topics: string[], body?: Record<string, unknown>): LibraryPrompt => ({ id: `${persona}-${id}`, persona, label, hint, emoji, prompt, topics, ...(body ? { body } : {}) });

export const PROMPT_LIBRARY: LibraryPrompt[] = [
  // ---- curious
  P("curious", "rocket", "🚀", "How a rocket works", "3D, narrated", "Explain how a SpaceX Falcon 9 rocket works. I'd love to see it in 3D, rotate it, take it apart and have each part explained as I go.", ["rocket", "spacex", "falcon", "space", "engine", "thrust"]),
  P("curious", "train", "🚆", "How a train works", "3D machine", "How does a steam train actually move? Show me the locomotive, the wheels and the carriages, and explain what each part does.", ["train", "locomotive", "wheels", "steam", "railway"]),
  P("curious", "propeller", "🌀", "How a propeller works", "Spinning 3D", "How does a propeller create thrust? Show me one spinning, and explain why the blades are twisted and how many there are.", ["propeller", "blades", "thrust", "fan", "rotor", "turbine"]),
  P("curious", "gps", "🛰️", "How GPS finds you", "Process, animated", "How does my phone know where I am using GPS? Walk me through it step by step.", ["gps", "satellite", "location", "trilateration", "signal"]),
  P("curious", "sky", "🌅", "Why sunsets are red", "Atmosphere", "Why is the sky blue at noon and red at sunset? Make it beautiful, with a sun I can watch setting.", ["sky", "sunset", "sunrise", "light", "atmosphere", "scattering"]),
  // ---- student
  P("student", "bubble", "🫧", "Bubble sort", "Step-through", "Explain how bubble sort works. I want to watch it compare and swap, and pause it whenever I need.", ["bubble", "sort", "algorithm", "swap", "array"]),
  P("student", "dna", "🧬", "DNA replication", "3D + steps", "Explain how DNA is copied. Show the double helix and walk me through what happens at each stage.", ["dna", "helix", "replication", "genes", "biology"]),
  P("student", "quadratic", "➗", "The quadratic formula", "Derivation", "Derive the quadratic formula from ax² + bx + c = 0, one line at a time, with the reason for each step.", ["quadratic", "formula", "equation", "algebra", "derive", "math"]),
  P("student", "photosynthesis", "🌿", "Photosynthesis", "Process", "Explain photosynthesis from sunlight to sugar. What goes in, what comes out, and where does it happen in the cell?", ["photosynthesis", "plant", "chlorophyll", "cell", "biology"]),
  P("student", "ww2", "🕰️", "Timeline of WWII", "Timeline", "Give me a clear timeline of the main events of World War II, with a sentence on why each mattered.", ["ww2", "history", "timeline", "war", "events"]),
  // ---- teacher
  P("teacher", "pendulum", "⏱️", "Pendulum lab", "Sliders", "I'm teaching simple harmonic motion. Show a pendulum where students can change the length, gravity and damping and see the period change.", ["pendulum", "period", "oscillation", "physics", "harmonic"]),
  P("teacher", "projectile", "🎯", "Projectile motion", "Sliders", "Show projectile motion with sliders for angle, speed and gravity, and a live readout of range and peak height, so a class can find the best angle.", ["projectile", "angle", "range", "gravity", "trajectory", "physics"]),
  P("teacher", "atom", "⚛️", "Inside an atom", "3D", "Show an atom in 3D with electrons orbiting, and explain the nucleus, protons, neutrons and electrons for 14 year olds.", ["atom", "electron", "nucleus", "proton", "chemistry"]),
  P("teacher", "solar", "🪐", "The solar system", "3D", "Explain the solar system with the planets orbiting the sun in 3D. Which are rocky, which are gas giants, and why?", ["solar", "planets", "sun", "orbit", "space", "astronomy"]),
  P("teacher", "quiz", "📝", "Make a quiz", "Interactive", "Make an interactive five-question quiz on the water cycle with tabs for each question and a hidden answer I can reveal.", ["quiz", "water", "cycle", "tabs", "questions"]),
  // ---- developer
  P("developer", "urlshort", "🔗", "URL shortener design", "System in 3D", "Do a system design of a URL shortener like bit.ly. Show the components in 3D with requests flowing between them, and explain the read path and the write path.", ["system", "design", "url", "shortener", "cache", "database", "architecture"]),
  P("developer", "dijkstra", "🗺️", "Dijkstra's algorithm", "Step-through", "Explain Dijkstra's shortest path algorithm on a small graph. Let me step through it and see the distances update.", ["dijkstra", "graph", "shortest", "path", "algorithm"]),
  P("developer", "tcp", "🤝", "TCP handshake", "Process", "How does the TCP three-way handshake work? Animate the packets between client and server.", ["tcp", "network", "handshake", "packets", "protocol"]),
  P("developer", "bigO", "📈", "Big-O compared", "Chart", "Show how O(1), O(log n), O(n), O(n log n) and O(n²) grow as n increases, in a chart that draws itself.", ["big-o", "complexity", "growth", "chart", "algorithms"]),
  P("developer", "caching", "⚡", "How caching works", "Pipeline", "Explain how a CDN and browser cache speed up a page load, from the first request to the cached one.", ["cache", "cdn", "browser", "latency", "performance"]),
  // ---- designer
  P("designer", "pricing", "💳", "Pricing page", "Component", "Design a pricing section with three plans, one highlighted as best value, clean spacing and subtle motion.", ["pricing", "plans", "landing", "ui", "design"], { mode: "flow" }),
  P("designer", "dashboard", "📊", "Analytics dashboard", "Artifact", "Build a dark, premium analytics dashboard: headline numbers, a revenue trend, a traffic breakdown and a recent activity table.", ["dashboard", "analytics", "chart", "kpi", "dark"], { mode: "artifact" }),
  P("designer", "hero", "🌄", "Hero with a sunrise", "Scene", "Create a hero banner with a sunrise rising behind the headline for a meditation app.", ["hero", "sunrise", "banner", "landing", "meditation"]),
  P("designer", "timeline", "🗓️", "Product roadmap", "Timeline", "Show a product roadmap for the next four quarters as a timeline with a short note on each milestone.", ["roadmap", "timeline", "product", "milestones"]),
  P("designer", "onboarding", "👋", "Onboarding steps", "Steps", "Design a three-step onboarding flow: create an account, connect a tool, invite a teammate.", ["onboarding", "steps", "flow", "signup", "ui"]),
  // ---- scientist
  P("scientist", "euler", "🔢", "Euler's identity", "Formula", "Show Euler's identity e^(iπ) + 1 = 0 typeset beautifully and explain why each symbol is there.", ["euler", "identity", "formula", "complex", "math"]),
  P("scientist", "maxwell", "⚡", "Maxwell's equations", "Formulas", "Present Maxwell's four equations, each typeset, with a plain-language sentence for what it says.", ["maxwell", "electromagnetism", "equations", "physics", "formula"]),
  P("scientist", "fourier", "🌊", "Fourier transform", "Formula + curve", "Explain the Fourier transform: show the formula and a curve built from sine waves so I can see the idea.", ["fourier", "transform", "waves", "frequency", "signal"]),
  P("scientist", "wave", "〰️", "A wave surface", "3D surface", "Plot the surface z = sin(sqrt(x² + y²)) that fades with distance, and explain what the formula does.", ["surface", "plot", "wave", "function", "3d", "math"]),
  P("scientist", "helix", "🌀", "A helix curve", "3D spline", "Show the parametric curve x = cos t, y = t/3, z = sin t as a 3D spline being drawn.", ["helix", "curve", "parametric", "spline", "3d"]),
  // ---- ml
  P("ml", "descent", "⛰️", "Gradient descent", "3D loss", "Explain gradient descent on a loss surface. Let me change the learning rate and watch the optimizer roll down.", ["gradient", "descent", "loss", "learning", "rate", "optimizer"]),
  P("ml", "nn", "🧠", "A neural network", "3D net", "Explain how a small neural network turns inputs into an output. Show the layers, the weights and a signal flowing through.", ["neural", "network", "layers", "weights", "forward", "deep"]),
  P("ml", "embeddings", "🗺️", "Embedding space", "3D clusters", "Explain what an embedding space is, with 3D clusters of similar items and labelled axes.", ["embedding", "space", "clusters", "vectors", "pca", "latent"]),
  P("ml", "attention", "👀", "How attention works", "Process", "Explain how self-attention in a transformer works, one step at a time.", ["attention", "transformer", "tokens", "query", "key", "llm"]),
  P("ml", "overfit", "📉", "Overfitting", "Chart", "Show overfitting: training loss falling while validation loss rises, as an animated chart, and explain how to spot it.", ["overfitting", "validation", "loss", "chart", "training"]),
  // ---- health
  P("health", "mito", "🔋", "Mitochondria", "3D organelle", "Explain how mitochondria make ATP. Show one in 3D with its membranes, folds and ATP synthase labelled.", ["mitochondria", "atp", "cell", "energy", "organelle", "biology"]),
  P("health", "neuron", "⚡", "How a neuron fires", "3D neuron", "Explain how a neuron sends a signal. Show the dendrites, axon and myelin, and the signal travelling.", ["neuron", "axon", "synapse", "signal", "brain", "nerve"]),
  P("health", "brain", "🧠", "The human brain", "3D anatomy", "Show the human brain in 3D and label the lobes: what does each one do?", ["brain", "lobes", "anatomy", "cortex", "cerebellum"]),
  P("health", "vaccine", "💉", "How vaccines work", "Process", "How do vaccines train the immune system? Walk through it step by step in plain language.", ["vaccine", "immune", "antibodies", "health", "virus"]),
  P("health", "heart", "❤️", "Blood flow", "Process", "Explain how blood flows through the heart, chamber by chamber.", ["heart", "blood", "chambers", "circulation", "anatomy"]),
  // ---- business
  P("business", "growth", "💹", "Revenue growth", "Chart", "Show our monthly recurring revenue growing over the past year in a chart that draws itself, with the headline number counting up.", ["revenue", "growth", "mrr", "chart", "trend"]),
  P("business", "compare", "⚖️", "Compare tools", "Compare", "Compare Notion, Obsidian and Roam for a team of five: strengths, weaknesses and who should pick which.", ["compare", "tools", "notion", "obsidian", "team"]),
  P("business", "share", "🥧", "Market share", "Donut", "Show browser market share as a donut chart and highlight the biggest slice.", ["market", "share", "donut", "browsers", "percent"]),
  P("business", "plan", "🧭", "A launch plan", "Steps", "Give me a six-step plan to launch a small SaaS product in 90 days.", ["launch", "plan", "saas", "steps", "startup"]),
  P("business", "ranking", "🏁", "Top companies over time", "Race", "Show the ranking of the five biggest tech companies by market cap over the last decade as a bar race.", ["ranking", "race", "market", "cap", "tech"]),
  // ---- creator
  P("creator", "aurora", "🌌", "An aurora scene", "Scene", "Describe the northern lights and show them as a calm aurora background with a short caption.", ["aurora", "northern", "lights", "night", "scene"]),
  P("creator", "story", "📖", "A story in steps", "Story", "Walk me through the hero's journey in twelve beats as a playable story I can step through.", ["story", "hero", "journey", "narrative", "steps"]),
  P("creator", "moodboard", "🎨", "Colour moods", "Cards", "Give me four colour palettes for a coffee brand, each with a mood and where to use it.", ["palette", "colour", "brand", "mood", "coffee"]),
  P("creator", "recipe", "🍳", "A recipe", "Steps", "Give me a simple carbonara recipe as clear steps with timings.", ["recipe", "cooking", "steps", "food", "carbonara"]),
  P("creator", "music", "🎹", "Music theory", "Visual", "Explain the major scale and how chords are built from it, with a visual I can follow.", ["music", "scale", "chords", "theory", "piano"]),
  // ---- kid
  P("kid", "volcano", "🌋", "Volcanoes!", "Fun", "How does a volcano erupt? Explain it like I'm eight, with something fun to look at.", ["volcano", "lava", "eruption", "earth", "kid"]),
  P("kid", "planets", "🪐", "Planets", "3D", "Show me the planets going around the sun and tell me one cool fact about each.", ["planets", "sun", "space", "facts", "kid"]),
  P("kid", "heart", "💓", "My heartbeat", "Simple", "Why does my heart beat, and why does it go faster when I run?", ["heart", "beat", "running", "body", "kid"]),
  P("kid", "rainbow", "🌈", "Rainbows", "Fun", "How do rainbows form? Make it colourful and easy.", ["rainbow", "light", "rain", "colours", "kid"]),
  P("kid", "dino", "🦖", "Dinosaurs", "Cards", "Tell me about three dinosaurs I should know, one card each.", ["dinosaurs", "cards", "animals", "kid", "history"]),
  // ---- accessible (still, text-first, no motion)
  P("accessible", "sorting", "🔤", "Sorting, still", "No animation", "Explain how bubble sort works in plain steps. No animations please, just clear text and a simple still diagram.", ["sorting", "bubble", "still", "text", "accessible"], { preferences: { animation: "off" } }),
  P("accessible", "rocket", "🚀", "Rocket, still", "No animation", "Explain how a rocket works with a labelled still picture. Please keep everything calm and static.", ["rocket", "still", "calm", "labelled", "accessible"], { preferences: { animation: "off" } }),
  P("accessible", "tldr", "⚡", "Short answer", "Quick", "In a few lines, what is a blockchain? Keep it short.", ["short", "quick", "blockchain", "summary", "accessible"]),
  P("accessible", "table", "🔢", "Plain comparison", "Table", "Compare SQL and NoSQL databases in a simple table I can read with a screen reader.", ["compare", "table", "sql", "nosql", "accessible"], { preferences: { animation: "off" } }),
  P("accessible", "textonly", "📄", "Text only", "No visuals", "Explain what inflation is, text only.", ["text", "inflation", "economics", "plain", "accessible"], { preferences: { visuals: "off" } }),
];

/** Prompts for one persona (or all), optionally filtered to a topic word. */
export function promptsFor(persona?: PersonaId, topic?: string): LibraryPrompt[] {
  const t = topic?.toLowerCase().trim();
  return PROMPT_LIBRARY.filter((p) => (!persona || p.persona === persona) && (!t || p.topics.some((w) => w.includes(t)) || p.label.toLowerCase().includes(t)));
}

/** Rank library prompts by overlap with free text ("you might also ask"). Deterministic. */
export function suggestPrompts(text: string, limit = 4): LibraryPrompt[] {
  const words = new Set(text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2));
  if (!words.size) return PROMPT_LIBRARY.slice(0, limit);
  return PROMPT_LIBRARY
    .map((p) => ({ p, score: p.topics.reduce((n, w) => n + (words.has(w) ? 2 : [...words].some((x) => w.includes(x) || x.includes(w)) ? 1 : 0), 0) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.p.id.localeCompare(b.p.id))
    .slice(0, limit)
    .map((x) => x.p);
}

/**
 * Assistant prefill for providers that support it (Anthropic): a short lead that
 * makes the answer open with prose before any visual, the format's key rule.
 * Pass `opener` to set your own first words. It is empty (a no-op) when the
 * director wants plain Markdown, so you can pass the result straight to the API.
 */
export function buildPrefill(plan: { visual: "none" | "static" | "animated" }, opener = ""): string {
  if (plan.visual === "none") return "";
  return opener.trim();
}
