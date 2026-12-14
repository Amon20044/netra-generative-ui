/**
 * The decision graph: the director's logic as DATA, not as nested ifs.
 *
 *   message + history + host config  ──►  SIGNALS  ──►  RULES (ordered, prioritised)  ──►  FEATURES
 *
 * Every optional capability (animation, narrated playback, charts, scenes, icons,
 * reusable components, interaction, follow-ups) is a feature flag that a rule must
 * switch ON for a reason, and that a veto can always switch OFF. Nothing is
 * "on everywhere": a greeting gets plain text, "no animations" is honoured for the
 * rest of the conversation, "quick" answers stay lean, and a host preference
 * (`animation: "off"`) beats everything.
 *
 * Evaluation is deterministic: rules run in ascending priority, later rules
 * override earlier ones, vetoes (priority >= 90) run last. The trace of fired rules
 * ships with the plan, so every decision is explainable and testable.
 */

export type Tri = "auto" | "on" | "off";

export type PlanIntent =
  | "chat"
  | "algorithm"
  | "process"
  | "math"
  | "compare"
  | "data"
  | "timeline"
  | "howto"
  | "concept"
  | "ui"
  | "model3d";

export type PlanVisual = "none" | "static" | "animated";
export type PlanMotion = "none" | "subtle" | "step-through";

/** Everything the director can switch for one answer. */
export interface FeatureFlags {
  visual: PlanVisual;
  motion: PlanMotion;
  /** Reel-style playback: play button, segmented timeline, word-by-word reading, focus camera (`NX.story`). */
  narrate: boolean;
  /** Animated data primitives (`NX.line`, `barChart`, `donut`, `race`, `odometer`). */
  charts: boolean;
  /** A live quiz (`use="quiz"`): instant feedback, rubric-scored open answers, score. */
  quiz: boolean;
  /** Look it up first: a web search brief is added to the prompt (needs a `search` function). */
  research: boolean;
  /** A real-time 3D scene (`use="scene3d"`): rotate / zoom / pan, explode, narrated camera. */
  scene3d: boolean;
  /** Atmospheric backgrounds (`nx-sunrise`, `nx-aurora`, ...). */
  scenes: boolean;
  /** Lucide icon catalogue. */
  icons: boolean;
  /** Design-once components (`<netra-template>`, `source="data..."`). */
  components: boolean;
  /** Tabs / toggles / copy / ask actions. */
  interactive: boolean;
  /** Clickable follow-up chips at the end. */
  followUps: boolean;
}

export interface UserPreferences {
  /** `off`: never animate. `on`: animate every visual that can. */
  animation?: Tri;
  /** `off`: never use the narrated player. `on`: use it for every explanation that has steps. */
  narrate?: Tri;
  followUps?: Tri;
  /** `off`: never use 3D scenes. */
  scene3d?: Tri;
  /** `off`: never search the web for this user. */
  research?: Tri;
  /** `off`: plain Markdown for everything. */
  visuals?: Tri;
}

export interface PlanContext {
  /** Cancellation for optional planner work. */
  signal?: AbortSignal;
  /** Features the host can actually deliver. Omitted capabilities stay available. */
  capabilities?: Partial<Record<"scene3d" | "quiz" | "narrate" | "followUps", boolean>>;
  /** Latest user message. */
  query: string;
  /** Earlier user messages (oldest first); opt-outs stay sticky across turns. */
  history?: string[];
  /** Number of earlier assistant turns. */
  turns: number;
  hasData: boolean;
  hasTemplates: boolean;
  /** The host supplied a web `search` function. */
  hasSearch?: boolean;
  /** Host policy: `always` forbids `visual: "none"` for substantive questions. */
  visuals: "always" | "auto";
  preferences?: UserPreferences;
  /** How many editable 3D scenes the conversation already holds. */
  scenes?: number;
}

// ----------------------------------------------------------------- signals

export interface Signals {
  /** The message asks for a flat medium (chart, table, timeline, flowchart) and not 3D. */
  explicit2d: boolean;
  /** A follow-up that refers to the scene already on screen. */
  followUpRef: boolean;
  /** The message asks to change something that exists (make it, remove, add, bigger, recolour, hollow...). */
  editVerb: boolean;
  greeting: boolean;
  empty: boolean;
  substantive: boolean;
  quick: boolean;
  wantsExplain: boolean;
  wantsAnimation: boolean;
  optOutVisual: boolean;
  optOutMotion: boolean;
  optOutNarrate: boolean;
  optOutFollowUps: boolean;
  optOut3d: boolean;
  optOutResearch: boolean;
  researchable: boolean;
  hasSearch: boolean;
  threeD: boolean;
  wantsQuiz: boolean;
  visualAndQuiz: boolean;
  optOutQuiz: boolean;
  algorithm: boolean;
  process: boolean;
  math: boolean;
  compare: boolean;
  data: boolean;
  trend: boolean;
  share: boolean;
  ranking: boolean;
  timeline: boolean;
  howto: boolean;
  ui: boolean;
  scenic: boolean;
  interactive: boolean;
  hasData: boolean;
  hasTemplates: boolean;
  longConversation: boolean;
  intent: PlanIntent;
}

const GREETING = /^\s*(hi|hello|hey|yo|thanks?|thank you|thx|ok(ay)?|cool|great|nice|bye|good (morning|evening|night)|sup)\b[\s!.?]*$/i;
const OPT_OUT_VISUAL = /\b(no (visuals?|diagrams?|ui|widgets?|graphics?)|text only|just (text|code|words)|code only|without (a |any )?(visuals?|diagrams?|ui)|plain text|don'?t (show|use|make|add|give me) (any )?(visuals?|diagrams?|ui|widgets?|graphics?)|stop (the )?(visuals?|diagrams?|widgets?))\b/i;
const OPT_OUT_MOTION = /\b(no (animations?|motion|moving)|without (any )?animations?|don'?t (animate|add animations?)|stop (the )?animat\w*|static (only|please)|no autoplay|reduce motion|less motion)\b/i;
const OPT_IN_VISUAL = /\b((show|give|make|draw|add) (me )?(a |an |the )?(visual|diagram|picture|chart|illustration|ui|widget|graphic)|with (a )?(visual|diagram|picture|chart)|visuali[sz]e (it|this)|you can (use|show) (visuals?|diagrams?))\b/i;
const OPT_IN_MOTION = /\b(animate (it|this|that)|with animations?|use animations?|you can animate|animations? (are )?(fine|ok|okay|welcome)|play (it|the animation))\b/i;
const OPT_OUT_NARRATE = /\b(no (narration|walkthrough|playback|play button)|don'?t (narrate|walk me through)|skip the (walkthrough|playback)|just show me)\b/i;
const OPT_OUT_FOLLOWUPS = /\b(no (follow-?ups?|suggestions?)|don'?t suggest)\b/i;
const OPT_OUT_3D = /\b(no 3d|without 3d|2d only|flat only|don'?t (use|show|make) (a )?3d)\b/i;
const THREE_D = /\b(scene3d|3d|three[- ]?d(imensional)?|rocket|spacecraft|spaceship|space shuttle|satellite|planets?|solar system|orbits?|orbiting|atoms?|atomic|molecules?|dna|double helix|gears?|cogs?|turbine|anatomy|exploded view|assembly|mechanism|centrifugal pump|helical spring|threaded fastener|parametric cad|gradient descent|loss (landscape|surface)|neural networks?|embeddings?|latent space|\bpca\b|pendulums?|projectile|surface plot|3d plot|paraboloid|saddle point|mitochondri\w+|neurons?|brain|propellers?|rotors?|helicopters?|human hearts?|heart anatomy|cardiac|ventricles?|atrium|aorta|(?:car|vehicle|truck)s? (?:collisions?|crash(?:es)?)|collision physics|elastic collisions?|conservation of momentum|crash test|robots?|airplanes?|aeroplanes?|aircraft|airliner|skyscraper|castle|locomotives?|(?:steam|bullet|passenger|freight|toy|metro|electric) trains?|trains? (?:engines?|wheels?|tracks?|brakes?)|how (?:do|does) (?:a )?trains? (?:work|move|run)|railway|spacex|falcon ?9|starship|jet engine|airplane|aircraft|submarine|pistons?|crankshaft|wind turbine|system design|architecture|microservices?|distributed system|load balanc\w*|infrastructure|topology)\b/i;
const OPT_OUT_RESEARCH = /\b(no (web )?search|don'?t (search|look (it )?up|browse)|offline|from memory|without (searching|the web))\b/i;
// Other languages. `\b` does not work for CJK or Arabic, so these use the unicode flag and plain substrings.
const GREETING_X = /^\s*(hola|buenos (d[ií]as|tardes|noches)|bonjour|bonsoir|salut|merci|gracias|hallo|guten (tag|morgen|abend)|danke|ciao|grazie|ol[aá]|obrigad[oa]|namaste|नमस्ते|धन्यवाद|你好|您好|谢谢|こんにちは|ありがとう|привет|здравствуйте|спасибо|مرحبا|شكرا|안녕하세요|감사합니다|merhaba|teşekkürler)[\s!.。！？?]*$/iu;
const EXPLAIN_X = /(explica|expl[ií]came|c[oó]mo funciona|explique|comment (ça |ca )?fonctionne|erkl[aä]re|erkl[aä]r mir|wie funktioniert|spiega|come funziona|como funciona|कैसे काम|समझाओ|समझाइए|解释|讲解|怎么工作|是如何工作|原理|説明して|どうやって|仕組み|объясни|как работает|설명해|어떻게 작동|اشرح|كيف يعمل|nasıl çalışır)/iu;
const OPT_OUT_MOTION_X = /(sin animaci[oó]n|sans animation|keine animation|ohne animation|无动画|不要动画|不要动效|アニメーションなし|アニメなし|без анимации|एनिमेशन नहीं|애니메이션 없이|animasyonsuz)/iu;
const OPT_OUT_VISUAL_X = /(solo texto|sin im[aá]genes|texte seulement|sans visuel|nur text|ohne bilder|只要文字|不要图|テキストのみ|только текст|सिर्फ टेक्स्ट|텍스트만)/iu;
const THREE_D_X = /(cohete|fus[ée]e|rakete|foguete|razzo|火箭|ロケット|ракет|h[eé]lice|propulseur|hubschrauber|helic[oó]ptero|螺旋桨|プロペラ|tren |zug|trem |列车|火车|列車|поезд|mitocondria|mitochondrie|mitochondrien|线粒体|ミトコンドリア|митохондри|cerebro|cerveau|gehirn|c[eé]rebro|大脑|脳|мозг|neurona|neurone|neuron |神经元|ニューロン|[aá]tomo|atome|atom |原子|атом|adn |dna |系外|planeta|plan[eè]te|planet |行星|惑星|планет|sistema solar|syst[eè]me solaire|sonnensystem|太阳系|太陽系)/iu;
// Short acknowledgements are conversation, not questions: they stay plain Markdown.
const ACK = /^\s*(ok(ay)?|k+|thanks?|thank you|thx|ty|got it|i see|makes sense|sounds good|nice|cool|great|awesome|wow|lol|haha+|yes|no|yep|nope|sure|alright|fine|perfect|good|bad|hm+|yeah|nah|please|sorry|right|exactly|true|really|oh|ah|nvm|never ?mind|go on|continue|next|more|and|so|then)([\s,.!?…]+(thanks?|thank you|a lot|so much|very much|that works|lol|man|bro|please|it is|it's)?)*$/i;
const WANTS_QUIZ = /\b(quiz( me)?|give me \d+ questions?|\d+ (?:quick |practice )?questions? (?:on|about)|ask me (?:\d+ )?questions?|test me|test my (knowledge|understanding)|exam( me)?|mcq|multiple[- ]choice|flash ?cards?|practice (questions?|problems?|test)|assess (me|my)|check my (understanding|knowledge)|self[- ]?test|grade my|pop quiz|true or false)\b|(?:cuestionario|examen|prueba de|questionnaire|fragebogen|quiz sur|测验|小测|测试我|クイズ|テストして|викторин|тест по|퀴즈|اختبار)/iu;
const OPT_OUT_QUIZ = /\b(no quiz(zes)?|don'?t quiz|skip the quiz)\b/i;
const QUICK = /\b(quick(ly)?|brief(ly)?|short|tl;?dr|one[- ]liner|in a (sentence|nutshell)|just (tell|answer|give)|real fast|summar(y|ise|ize) in)\b/i;
const EXPLAIN = /\b(explain|walk me through|walkthrough|teach me|help me understand|how (does|do|is|are|can)\b[^?]*\bwork|step[- ]by[- ]step|break (it )?down|show me how|what happens when|intuition|visuali[sz]e)\b/i;
const ANIMATE = /\b(animate|animation|animated|visuali[sz]e|simulate|simulation|demo(nstrate)?|show me (how|what)|play)\b/i;
const ALGORITHM = /\b(algorithms?|data structures?|sort(ing)?|bubble|merge sort|quick ?sort|heap(sort)?|binary search|linear search|bfs|dfs|breadth[- ]first|depth[- ]first|dijkstra|a\*|graph traversal|shortest path|spanning tree|linked list|binary tree|bst|trie|stack|queue|hash ?(map|table)|recursion|backtracking|dynamic programming|\bdp\b|memoi[sz]ation|two pointers?|sliding window|big[- ]?o|time complexity|leetcode|knapsack|fibonacci|topological|union[- ]find|kmp)\b/i;
/**
 * Concrete physical things whose shape, parts or movement is the point (organs, cells, machines, vehicles, structures, landforms,
 * fireworks, spacecraft). A "how does X work" question about one of these is answered best in 3D, not as a flat flow. Optics and
 * circuits stay 2D on purpose (ray and circuit diagrams teach better flat); "cell" only counts in its biological sense.
 */
const PHYSICAL = /\b(lungs?|alveol\w*|trachea|diaphragm|kidneys?|liver|stomach|intestines?|skeleton|skull|spine|vertebra\w*|knee joint|hip joint|eyeballs?|human eyes?|retina|inner ear|cochlea|teeth|tooth|(?:animal|plant|human|nerve|blood|red blood|white blood|stem|eukaryotic|prokaryotic|bacterial) cells?|cell (?:membrane|nucleus|division|structure|organelles?)|chloroplasts?|ribosomes?|virus(?:es)?|flowers?|insects?|honey ?bees?|bird(?:s)? (?:fl\w+|wings?)|engines?|motors?|generators?|alternators?|pumps?|compressors?|valves?|gear ?box(?:es)?|clutch(?:es)?|disc brakes?|brakes?|suspension|axles?|bicycles?|bikes?|motorcycles?|cars?|trucks?|buses|tractors?|ships?|boats?|drones?|jets?|planes?|gliders?|parachutes?|hot air balloons?|lifts?|elevators?|escalators?|cranes?|bridges?|dams?|towers?|domes?|arch bridges?|tunnels?|volcano(?:es)?|tornado(?:es)?|glaciers?|fireworks?|anar|crackers?|sparklers?|diyas?|oil lamps?|lanterns?|kites?|pinwheels?|spinning tops?|lattus?|tablas?|dhols?|drums?|guitars?|pianos?|clocks?|watches|springs?|levers?|pulleys?|screws?|hinges?|door locks?|windmills?|washing machines?|refrigerators?|fridges?|pressure cookers?|microwaves?|magnets?|electromagnets?|dynamos?|solenoids?|crystals?|diamonds?|graphite|methane|ammonia|benzene|glucose|proteins?|hemoglobin|haemoglobin|chromosomes?|space stations?|\biss\b|rovers?|landers?|capsules?|nozzles?|wings?|hydraulic (?:jacks?|press(?:es)?|lifts?)|car jacks?|fountains?|siphons?|water towers?|syringes?|pichkari|cricket balls?|footballs?|golf balls?|helmets?|jugs?|kettles?|beakers?|flasks?|bottles?|buckets?|the eye\b|eyes? focus|eclipses?|phases of the moon|moon phases|cameras?|shutters?|locks?|padlocks?|bones?|skeletons?|layers of the earth|earth'?s (?:core|crust|mantle|layers|interior)|nuclear reactors?|reactors?|boosters?|walls?\b(?=.{0,40}\b(?:insulation|studs?|bricks?|layers?))|studs?|insulation|bricks?|stoves?|burners?|bunsen)\b/i;

const PROCESS = /\b(how (does|is|are)|how (do|can) (?!i\b|we\b|you\b)|how.*\bwork|lifecycle|pipeline|workflow|handshake|protocol|tcp|udp|dns|http|tls|oauth|jwt|request flow|event loop|garbage collect|cache|caching|load balanc|consensus|raft|paxos|kubernetes|docker|ci\/cd|architecture|under the hood|sequence|photosynthesis|mitosis|digestion|water cycle|blockchain|neural network|backprop|transformer|attention|gradient descent|compiler|virtual memory|paging|scheduler)\b/i;
const MATH = /\b(derivative|integral|limit|matrix|matrices|eigen|vector|probability|bayes|distribution|theorem|proof|geometry|trigonometry|sine|cosine|fourier|logarithm|exponential|statistics|variance|regression|gravity|orbit|wave|pendulum|projectile|velocity|acceleration|force|energy|momentum|circuit|resistor|voltage|quantum|relativity|thermodynamics|entropy)\b/i;
const COMPARE = /\b(vs\.?|versus|compare|comparison|difference between|differences|pros and cons|trade-?offs?|which is better|better than|alternatives?)\b/i;
const DATA = /\b(chart|graph|plot|statistics|stats|metrics?|kpi|dashboard|table of|breakdown|market share|revenue|growth rate|forecast|numbers|server health|health status|uptime|latency|error rate|monitoring|unhealthy|active alerts?)\b/i;
const CALCULATE = /\b(calculat(e|or)|estimate|cost(s)?|pricing|budget|mortgage|loan|compound interest|\broi\b|split (the )?bill)\b/i;
const CONFIRM_ACTION = /\b(delete|destroy|drop|terminate|purge|wipe|revoke|shut ?down|cancel subscription)\b[\s\S]{0,28}\b(this |the |my |all )?(server|database|db|cluster|account|user|project|bucket|instance|production|prod|table|deployment)\b/i;
const SHORT_DEFINE = /^\s*(what (is|are|does|do) [^.?!]{1,42}( mean)?|define [^.?!]{1,36})\s*[?？]?\s*$/i;
const TREND = /\b(trend|over time|growth|decline|year over year|history of (the )?(price|sales|revenue|population)|historical)\b/i;
const SHARE = /\b(share of|breakdown|composition|percent(age)? of|split|distribution of|proportion|makeup)\b/i;
const RANKING = /\b(ranking|rank(ed)?|top \d+|leaderboard|race|biggest|largest|most popular|over the years)\b/i;
const TIMELINE = /\b(timeline|history of|evolution of|roadmap|milestones?|chronolog)\b/i;
const HOWTO = /\b(how to|how do i|guide|tutorial|steps to|set ?up|install|getting started|checklist|plan for|recipe)\b/i;
const UI = /\b(build|create|design|make|generate|mock ?up)\b[\s\S]{0,40}\b(page|landing|dashboard|card|form|ui|screen|component|widget|pricing)\b/i;
const SCENIC = /\b(sunrise|sunset|aurora|night sky|starry|landing page|hero (section|banner|image)|stunning|atmospheric|cinematic|dawn|dusk)\b/i;
const EDIT_VERB = /\b(make (it|the|them|that|this)|change|edit|modify|update|remove|delete|get rid of|drop|add (a|an|some|more|another|the)|replace|swap|resize|bigger|larger|smaller|taller|shorter|wider|thinner|thicker|longer|recolou?r|paint|colou?r (it|the)|rotate|move|reparent|reuse|import|duplicate|flip|mirror|hollow|round(ed)?|smooth(er)?|sharper|pointed|blunt|bevel|subtract|union|combine|merge|cut (a|the|out)|punch|more|fewer|less)\b/i;
const INTERACTIVE = /\b(quiz|tabs?|toggle|calculator|interactive|try it|play with|playground|switch between|copy)\b/i;
const QUESTION = /[?？؟]|\b(what|why|when|where|who|which|explain|describe|define|teach|show|tell me|help me understand|walk me through|summari[sz]e|overview)\b/i;

function detectIntent(s: Pick<Signals, "algorithm" | "ui" | "math" | "process" | "timeline" | "compare" | "data" | "trend" | "share" | "ranking" | "howto">): PlanIntent {
  if (s.algorithm) return "algorithm";
  if (s.ui) return "ui";
  if (s.math) return "math";
  if (s.process) return "process";
  if (s.timeline) return "timeline";
  if (s.compare) return "compare";
  if (s.data || s.trend || s.share || s.ranking) return "data";
  if (s.howto) return "howto";
  return "concept";
}

/** Everything the rules can ask about, computed once. Opt-outs are sticky across the conversation. */
export function readSignals(ctx: PlanContext): Signals {
  const q = ctx.query.trim();
  const turns = [...(ctx.history ?? []), q];
  const all = turns.join("\n");
  // The most recent explicit preference survives neutral follow-ups. A refusal wins within a turn.
  let optOutVisual = false, optOutMotion = false, optOut3d = false;
  for (const turn of turns) {
    if (OPT_OUT_VISUAL.test(turn) || OPT_OUT_VISUAL_X.test(turn)) optOutVisual = true;
    else if (OPT_IN_VISUAL.test(turn)) optOutVisual = false;
    if (OPT_OUT_MOTION.test(turn) || OPT_OUT_MOTION_X.test(turn)) optOutMotion = true;
    else if (OPT_IN_MOTION.test(turn) || ANIMATE.test(turn)) optOutMotion = false;
    if (OPT_OUT_3D.test(turn)) optOut3d = true;
    else if (/\b(3d|three[- ]?d)\b/i.test(turn)) optOut3d = false;
  }
  const calculateHit = CALCULATE.test(q);
  const confirmHit = (ctx.scenes ?? 0) === 0 && CONFIRM_ACTION.test(q);
  const filterFollowUp = ctx.turns > 0 && /\b(show only|filter( by)?|only (show|unhealthy|healthy|active|failed|failing|open|closed)|sort by|group by)\b/i.test(q);
  const base = {
    algorithm: ALGORITHM.test(q),
    process: PROCESS.test(q),
    math: MATH.test(q),
    compare: COMPARE.test(q),
    data: DATA.test(q) || filterFollowUp,
    trend: TREND.test(q),
    share: SHARE.test(q),
    ranking: RANKING.test(q),
    timeline: TIMELINE.test(q),
    howto: HOWTO.test(q),
    ui: UI.test(q) || calculateHit || confirmHit,
  };
  // An explicit flat medium (a chart, a table, a timeline, a cost calculator) is what the person asked for, even if a word like "infrastructure" appears; "in 3D" overrides it.
  const explicit3d = /\b(in 3d|3d|three[- ]?d(imensional)?|3d model|rotate it|from every angle)\b/i.test(q);
  const explicit2d = !explicit3d && (calculateHit || confirmHit || /\b(bar chart|pie chart|line (?:chart|graph)|chart|graph of|plot of|histogram|table of|as a table|flow ?chart|timeline|infographic|venn diagram|mind map|2d diagram)\b/i.test(q));
  const threeDHit = !explicit2d && (THREE_D.test(q) || THREE_D_X.test(q) || PHYSICAL.test(q));
  // A follow-up about what is already on screen ("explain step 2 again", "what does that part do", "slow it down") stays with that scene.
  const ackOnly = /^\s*(thanks|thank you|thx|ok(?:ay)?|great|cool|nice|got it|awesome|perfect)\b/i.test(q) && q.length < 40;
  const followUpRef = (ctx.scenes ?? 0) > 0 && ctx.turns > 0 && !explicit2d && !ackOnly && q.length < 120 && (EDIT_VERB.test(q) || /\b(it|this|that|these|those|the (?:same|model|scene|part|step|labels?)|step \d+|again|part|bit|piece|zoom|closer|slow(?:er)? (?:it )?down|replay|show me (?:how|why)|what does|why does|how (?:does|do|did)|what happens|hide|show|labels?|highlight|explode|spin|open|close)\b/i.test(q));
  const intent0 = detectIntent(base);
  const intent: PlanIntent = intent0 === "concept" && threeDHit ? "model3d" : intent0;
  return {
    ...base,
    intent,
    greeting: GREETING.test(q) || GREETING_X.test(q),
    empty: q.length === 0,
    substantive: QUESTION.test(q) || EXPLAIN_X.test(q) || q.length > 40 || intent !== "concept" || (q.split(/\s+/).filter(Boolean).length >= 2 && !ACK.test(q) && !GREETING.test(q) && !GREETING_X.test(q)),
    quick: QUICK.test(q),
    wantsExplain: EXPLAIN.test(q) || EXPLAIN_X.test(q),
    wantsAnimation: ANIMATE.test(q),
    // Refusals stick across the conversation, but people change their minds: an explicit new request in THIS message wins over an older refusal.
    optOutVisual,
    optOutMotion,
    optOutNarrate: OPT_OUT_NARRATE.test(all),
    optOutFollowUps: OPT_OUT_FOLLOWUPS.test(all),
    wantsQuiz: WANTS_QUIZ.test(q),
    visualAndQuiz: WANTS_QUIZ.test(q) && /\b(scene3d|3d|three[- ]?dimensional)\b/i.test(q) && /\b(and|then|followed by|afterwards)\b/i.test(q),
    optOutQuiz: OPT_OUT_QUIZ.test(q),
    optOut3d,
    optOutResearch: OPT_OUT_RESEARCH.test(all),
    researchable: !!(EXPLAIN.test(q) || EXPLAIN_X.test(q) || PROCESS.test(q) || threeDHit || /\b(what is|who (is|was)|history of|facts? about|tell me about)\b/i.test(q)),
    hasSearch: Boolean(ctx.hasSearch),
    threeD: threeDHit || followUpRef,
    explicit2d,
    followUpRef,
    scenic: SCENIC.test(q),
    interactive: INTERACTIVE.test(q) || calculateHit || confirmHit,
    editVerb: EDIT_VERB.test(q),
    hasData: ctx.hasData,
    hasTemplates: ctx.hasTemplates,
    longConversation: ctx.turns > 10,
  };
}

// ------------------------------------------------------------------- rules

export interface Rule {
  id: string;
  /** Ascending. >= 90 are vetoes and always run last. */
  priority: number;
  /** One line: why this rule exists. Shown in docs and traces. */
  why: string;
  when: (s: Signals, ctx: PlanContext, f: FeatureFlags) => boolean;
  set: Partial<FeatureFlags> | ((f: FeatureFlags) => Partial<FeatureFlags>);
}

export const OFF: FeatureFlags = {
  visual: "none",
  motion: "none",
  narrate: false,
  charts: false,
  quiz: false,
  research: false,
  scene3d: false,
  scenes: false,
  icons: false,
  components: false,
  interactive: false,
  followUps: false,
};

export const DECISION_RULES: Rule[] = [
  { id: "substantive", priority: 10, why: "A real question deserves at least a picture in the answer, except brief factual definitions in auto mode.", when: (s, ctx) => s.substantive && !s.greeting && !s.empty && !(ctx.visuals === "auto" && s.intent === "concept" && !s.wantsExplain && !s.wantsAnimation && !s.interactive && !s.wantsQuiz && !s.threeD && SHORT_DEFINE.test(ctx.query)), set: { visual: "static", motion: "subtle", icons: true } },
  { id: "sequence-topic", priority: 20, why: "Algorithms, processes and maths unfold over time: show them moving, step by step.", when: (s) => s.algorithm || s.process || s.math, set: { visual: "animated", motion: "step-through" } },
  { id: "data-topic", priority: 20, why: "Numbers are clearest as an animated chart.", when: (s) => s.data || s.trend || s.share || s.ranking, set: { visual: "animated", motion: "subtle", charts: true } },
  { id: "structured-topic", priority: 20, why: "Comparisons, how-tos and timelines are repeated shapes: use components.", when: (s) => s.compare || s.howto || s.timeline, set: { components: true } },
  { id: "host-data", priority: 20, why: "Host JSON or templates exist: render them deterministically instead of re-typing data.", when: (s, _ctx, f) => f.visual !== "none" && (s.hasData || s.hasTemplates), set: { components: true } },
  { id: "ui-request", priority: 20, why: "The user asked for an interface.", when: (s) => s.ui, set: { visual: "static", motion: "subtle", components: true, scenes: true } },
  { id: "atmosphere", priority: 25, why: "The request is about mood, a hero or a landing: allow a scene background.", when: (s) => s.scenic, set: { scenes: true } },
  { id: "interactive-request", priority: 25, why: "Quizzes, tabs and calculators need interaction.", when: (s) => s.interactive || s.compare, set: { interactive: true } },
  { id: "explicit-animation", priority: 30, why: "The user asked for an animation or demo.", when: (s) => s.wantsAnimation, set: (f) => ({ visual: "animated", motion: f.motion === "none" ? "subtle" : f.motion }) },
  { id: "quiz-request", priority: 27, why: "The user asked to be quizzed or tested: build a live quiz with instant feedback and scoring, not a static list.", when: (s) => s.wantsQuiz, set: { quiz: true, interactive: true, visual: "static", motion: "subtle", icons: true } },
  { id: "three-d-topic", priority: 28, why: "A physical object, mechanism, place or system teaches better in 3D than as a flat picture.", when: (s) => s.threeD && !s.algorithm && (!s.wantsQuiz || s.visualAndQuiz), set: (f) => ({ scene3d: true, interactive: true, visual: "animated", motion: f.motion === "none" ? "subtle" : f.motion }) },
  { id: "research", priority: 32, why: "A question about how something real works is answered from a live web brief, not from memory.", when: (s, _ctx, f) => f.visual !== "none" && s.hasSearch && s.researchable && s.substantive && !s.quick && !s.greeting, set: { research: true } },
  { id: "narrated-explanation", priority: 35, why: "\"Explain / walk me through\" on a sequential topic earns the narrated, playable walkthrough.", when: (s) => s.wantsExplain && (s.algorithm || s.process || s.math || s.howto || s.timeline || s.threeD), set: { narrate: true, visual: "animated", motion: "step-through" } },
  { id: "scene-edit", priority: 29, why: "A 3D scene is already on screen and the user asks to change it: edit it in place (create, update, delete nodes) instead of starting over.", when: (s, ctx) => (ctx.scenes ?? 0) > 0 && s.editVerb && !s.greeting && !s.empty && !s.optOut3d, set: (f) => ({ scene3d: true, interactive: true, visual: "animated", motion: f.motion === "none" ? "subtle" : f.motion }) },
  { id: "interactive-by-default", priority: 38, why: "A visual the reader can only look at teaches less: every visual gets something to touch (steps, tabs, a toggle, sliders, hover or reveal).", when: (s, _ctx, f) => f.visual !== "none" && s.substantive && !s.greeting && !s.empty, set: { interactive: true } },
  { id: "follow-ups", priority: 40, why: "Substantive answers end with specific next questions.", when: (s, _ctx, f) => f.visual !== "none" && s.substantive && !s.greeting, set: { followUps: true } },
  { id: "quick", priority: 50, why: "The user wants it short: no walkthrough, no scene, no follow-ups, one visual at most.", when: (s) => s.quick, set: { narrate: false, scenes: false, followUps: false, motion: "subtle" } },
  { id: "pref-3d-on", priority: 52, why: "Host preference: use a 3D scene whenever the topic is physical.", when: (s, ctx) => ctx.preferences?.scene3d === "on" && s.threeD && !s.optOut3d, set: { scene3d: true } },
  { id: "quiz-focus", priority: 56, why: "A quiz is the whole answer: no research detour, no follow-up chips after it, no narration.", when: (s) => s.wantsQuiz && !s.visualAndQuiz, set: { research: false, followUps: false, narrate: false } },
  { id: "long-conversation", priority: 55, why: "Deep into a chat the user wants substance, not ceremony.", when: (s) => s.longConversation, set: { narrate: false, scenes: false } },
  // ---- vetoes: always win
  { id: "veto-motion", priority: 90, why: "The user (or host) turned animation off: nothing moves, nothing plays.", when: (s, ctx) => s.optOutMotion || ctx.preferences?.animation === "off", set: (f) => ({ motion: "none", narrate: false, scenes: false, visual: f.visual === "animated" ? "static" : f.visual }) },
  { id: "veto-research", priority: 90, why: "The user (or host) does not want web lookups.", when: (s, ctx) => s.optOutResearch || ctx.preferences?.research === "off" || !s.hasSearch, set: { research: false } },
  { id: "veto-quiz", priority: 90, why: "The user does not want a quiz.", when: (s, ctx) => s.optOutQuiz || ctx.capabilities?.quiz === false, set: { quiz: false } },
  { id: "veto-3d", priority: 90, why: "The user (or host) does not want 3D scenes.", when: (s, ctx) => s.optOut3d || ctx.preferences?.scene3d === "off" || ctx.capabilities?.scene3d === false, set: { scene3d: false } },
  { id: "veto-narrate", priority: 91, why: "The user (or host) does not want playback walkthroughs.", when: (s, ctx) => s.optOutNarrate || ctx.preferences?.narrate === "off" || ctx.capabilities?.narrate === false, set: { narrate: false } },
  { id: "veto-follow-ups", priority: 92, why: "No follow-up suggestions.", when: (s, ctx) => s.optOutFollowUps || ctx.preferences?.followUps === "off" || ctx.capabilities?.followUps === false, set: { followUps: false } },
  { id: "pref-animation-on", priority: 93, why: "Host preference: animate whatever can be animated.", when: (s, ctx, f) => ctx.preferences?.animation === "on" && f.visual !== "none" && !s.optOutMotion, set: (f) => ({ visual: "animated", motion: f.motion === "none" ? "subtle" : f.motion }) },
  { id: "pref-narrate-on", priority: 94, why: "Host preference: narrate every explanation that has steps.", when: (s, ctx, f) => ctx.preferences?.narrate === "on" && ctx.capabilities?.narrate !== false && ctx.preferences?.animation !== "off" && f.visual !== "none" && (s.wantsExplain || s.algorithm || s.process || s.howto || s.timeline || s.threeD) && !s.optOutNarrate && !s.optOutMotion, set: { narrate: true, motion: "step-through", visual: "animated" } },
  { id: "veto-plain", priority: 100, why: "Greeting, empty message, \"text only\" or a host that wants no visuals: plain Markdown.", when: (s, ctx) => s.greeting || s.empty || s.optOutVisual || ctx.preferences?.visuals === "off", set: { ...OFF } },
];

/** What the answer is mainly made of. The director picks exactly one. */
export type Medium = "text" | "ui" | "3d" | "chart" | "quiz";

export interface Decision {
  medium: Medium;
  /** `high` when explicit signals fired; `low` when the topic was only recognised as "a question" (worth a model's second opinion). */
  confidence: "high" | "low";
  features: FeatureFlags;
  intent: PlanIntent;
  signals: Signals;
  /** Ids of the rules that fired, in evaluation order. */
  trace: string[];
}

function applyRules(rules: Rule[], ctx: PlanContext, signals: Signals, initial: FeatureFlags, trace: string[]): FeatureFlags {
  let features = initial;
  for (const rule of rules) {
    if (!rule.when(signals, ctx, features)) continue;
    trace.push(rule.id);
    features = { ...features, ...(typeof rule.set === "function" ? rule.set(features) : rule.set) };
  }
  return features;
}

/** Reapply exactly the graph's final veto and preference rules to a planner proposal. */
export function enforcePlanPolicy(ctx: PlanContext, features: FeatureFlags, read?: Partial<Signals>): FeatureFlags {
  const policy = DECISION_RULES.filter((r) => r.priority >= 90).sort((a, b) => a.priority - b.priority);
  return applyRules(policy, ctx, { ...readSignals(ctx), ...read }, features, []);
}

/** What a user can decline for an answer. A model planner reports these, read from the conversation in any language. */
export type Refusal = "visuals" | "3d" | "animation" | "narration" | "followUps" | "quiz" | "research";
export const REFUSALS: readonly Refusal[] = ["visuals", "3d", "animation", "narration", "followUps", "quiz", "research"];

/**
 * The refusal signals as a model planner read them. They replace the English keyword reading (and its greeting guess, which the
 * model's own medium choice covers), so the same vetoes apply to what the model understood, in any language. Host preferences and
 * capabilities are not signals and are applied as before.
 */
export function refusalSignals(declined: readonly string[] = []): Partial<Signals> {
  const no = new Set(declined);
  return {
    greeting: false,
    optOutVisual: no.has("visuals"),
    optOut3d: no.has("3d"),
    optOutMotion: no.has("animation"),
    optOutNarrate: no.has("narration"),
    optOutFollowUps: no.has("followUps"),
    optOutQuiz: no.has("quiz"),
    optOutResearch: no.has("research"),
  };
}

/** Evaluate the graph. Pure and deterministic. `read` replaces signals another reader (a model planner) supplied. */
export function decide(ctx: PlanContext, read?: Partial<Signals>): Decision {
  const signals = { ...readSignals(ctx), ...read };
  const trace: string[] = [];
  const ordered = [...DECISION_RULES].sort((a, b) => a.priority - b.priority);
  let features = applyRules(ordered, ctx, signals, { ...OFF }, trace);
  // The host's "always" policy: a substantive question is never left without a visual
  // unless the user (or a preference) explicitly refused visuals.
  const refused = signals.optOutVisual || ctx.preferences?.visuals === "off" || signals.greeting || signals.empty;
  if (ctx.visuals === "always" && features.visual === "none" && signals.substantive && !refused) {
    features = { ...features, visual: "static", motion: features.motion === "none" && !signals.optOutMotion && ctx.preferences?.animation !== "off" ? "subtle" : features.motion };
    trace.push("policy-always");
  }
  const medium: Medium = features.visual === "none" ? "text" : features.quiz ? "quiz" : features.scene3d ? "3d" : features.charts ? "chart" : "ui";
  const specific = signals.algorithm || signals.process || signals.math || signals.compare || signals.data || signals.trend || signals.share || signals.ranking || signals.timeline || signals.howto || signals.ui || signals.threeD || signals.wantsQuiz || signals.wantsAnimation || signals.wantsExplain || signals.interactive;
  const confidence: "high" | "low" = features.visual === "none" || specific ? "high" : "low";
  return { medium, confidence, features, intent: signals.intent, signals, trace };
}

/** The graph as a Mermaid flowchart, for docs and debugging. */
export function decisionGraphMermaid(): string {
  const lines = ["flowchart TD", "  Q[message + history + host config] --> S[signals]"];
  for (const r of [...DECISION_RULES].sort((a, b) => a.priority - b.priority)) {
    const veto = r.priority >= 90;
    lines.push(`  S --> ${r.id.replace(/-/g, "_")}["${veto ? "VETO " : ""}${r.id}"]`);
    const set = typeof r.set === "function" ? "adjusts features" : Object.entries(r.set).map(([k, v]) => `${k}=${String(v)}`).join(", ");
    lines.push(`  ${r.id.replace(/-/g, "_")} --> F_${r.id.replace(/-/g, "_")}["${set.replace(/"/g, "'")}"]`);
  }
  return lines.join("\n");
}

/** The rules as a Markdown table (priority, id, why). */
export function decisionRulesMarkdown(): string {
  const rows = [...DECISION_RULES].sort((a, b) => a.priority - b.priority).map((r) => `| ${r.priority} | \`${r.id}\` | ${r.why} |`);
  return ["| Priority | Rule | Why |", "|---|---|---|", ...rows].join("\n");
}
