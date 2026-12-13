// Query understanding shared by research and Wikimedia reading: proper names and meaningful keywords from a learner's question.
export const STOP = new Set(("a an the and or of to in on at for with by from up down off out over under into onto its it is are was were be been being do does did done " +
  "how what why when where which who whom this that these those there here then than as so such very new latest show me explain describe visualise visualize " +
  "animate draw make create build give tell teach walk through help understand please can could would should will just about like using use 3d 2d step steps " +
  "work works working function functions functioning operate operates let lets get got until after before while also " +
  "compare comparing comparison contrast versus plot diagram diagrams list summarize summarise analyze analyse " +
  "outline calculate estimate predict generate sketch quiz dashboard visual visuals interactive " +
  "my mine your yours our ours their theirs his her him you we they them have has had want need if much many some any each every more most " +
  "change changes changed happen happens happened really actually im ive").split(" "));

/** A number, an amount or a measure ("600k", "6.5", "20", "30x"): noise for an encyclopedia search. Years and decades stay ("2008", "1990s"). */
const NUMBERISH = /^\d+(\.\d+)?(k|m|b|bn|mn|x|pc|st|nd|rd|th)?$/;
const YEARISH = /^(1[5-9]|20)\d\ds?$/;

/** Proper names in a question ("Tesla Roadster", "Falcon 9", "SpaceX"): runs of capitalised words, plus a number that belongs to the name. */
export function entitiesOf(question: string): string[] {
  const tokens = question.replace(/[^\p{L}\p{N}\s'’-]/gu, " ").split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let run: string[] = [];
  const flush = () => { if (run.length) { const name = run.join(" "); if (!out.includes(name)) out.push(name); } run = []; };
  tokens.forEach((t, i) => {
    const cap = /^\p{Lu}/u.test(t) && !STOP.has(t.toLowerCase()) && !/^\d+[dD]$/.test(t);
    const num = run.length > 0 && /^\d[\w-]*$/.test(t);
    if ((cap && !(i === 0 && STOP.has(t.toLowerCase()))) || num) run.push(t);
    else flush();
  });
  flush();
  return out.filter((e) => e.length > 1 && !/^(I|I'm|OK)$/.test(e)).slice(0, 4);
}

/** The words that carry meaning, in order, without filler or instruction words. */
export function keywordsOf(question: string, max = 6): string[] {
  const words = question.toLowerCase().replace(/[^\p{L}\p{N}\s.-]/gu, " ").replace(/\.(?!\d)/g, " ").split(/\s+/).map((w) => w.replace(/^-+|-+$/g, ""))
    .filter((w) => w.length > 1 && !STOP.has(w) && !/^\d+d$/.test(w) && (!NUMBERISH.test(w) || YEARISH.test(w)) && (w.length > 2 || /\d/.test(w)));
  return [...new Set(words)].slice(0, max);
}

