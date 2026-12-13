// Netra quiz: deterministic grading + a self-contained live runtime. No dependencies, no eval.
// Grading is pure (testable in Node); the runtime renders a question at a time with instant feedback,
// rubric-scored open answers, a final score and a reviewable breakdown. Hosts get `ask` events to send answers to a model for richer feedback.

// ---------------------------------------------------------------- text helpers
export function normText(s) {
  return String(s == null ? "" : s).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9À-￿.%\-+/\s]/g, " ").replace(/\s+/g, " ").trim();
}
export function stem(w) {
  if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 4 && w.endsWith("ed")) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("es")) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}
const STOP = new Set("a an the of to in on at is are was were be been it its this that these those and or but for with as by from into than then so such can will would should could do does did not no".split(" "));
const tokens = (s) => normText(s).split(" ").filter(Boolean);
const keyTokens = (s) => tokens(s).filter((w) => !STOP.has(w)).map(stem);

export function editDistance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i]; let best = i;
    for (let j = 1; j <= b.length; j++) { const v = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row.push(v); if (v < best) best = v; }
    if (best > max) return max + 1;
    prev = row;
  }
  return prev[b.length];
}

/** Does `answer` express this phrase? Whole phrase, or every key word present (stemmed, with a one-letter typo allowed on long words). */
export function mentions(answer, phrase) {
  const a = normText(answer), p = normText(phrase);
  if (!p) return false;
  if ((" " + a + " ").includes(" " + p + " ") || a.includes(p)) return true;
  const have = keyTokens(a), need = keyTokens(p);
  if (!need.length) return false;
  // Long phrases (4+ key words) are matched when most of their words appear: a student rarely repeats a whole sentence.
  const required = need.length >= 4 ? Math.ceil(need.length * 0.6) : need.length;
  return need.filter((w) => have.some((h) => h === w || (w.length > 5 && h.length > 5 && editDistance(h, w, 1) <= 1) || (w.length > 4 && (h.startsWith(w) || w.startsWith(h)) && Math.min(h.length, w.length) >= 4))).length >= required;
}

// ---------------------------------------------------------------- grading
const clamp01 = (v) => Math.max(0, Math.min(1, v));

/** Grade one response. Returns { score 0..1, correct, partial, matched, missed, feedback }. Never throws. */
export function gradeQuestion(q, response) {
  try {
    const type = q.type;
    if (response === undefined || response === null || response === "" || (Array.isArray(response) && !response.length)) return { score: 0, correct: false, partial: false, matched: [], missed: [], feedback: "No answer given." };
    if (type === "mcq" || type === "truefalse") {
      const ok = type === "truefalse" ? Boolean(response === true || response === "true") === Boolean(q.answer) : Number(response) === Number(q.answer);
      return { score: ok ? 1 : 0, correct: ok, partial: false, matched: [], missed: [], feedback: ok ? "Correct." : "Not quite." };
    }
    if (type === "multi") {
      const right = new Set(q.answer), picked = new Set(response);
      let good = 0, bad = 0;
      picked.forEach((i) => (right.has(i) ? good++ : bad++));
      const score = clamp01((good - bad) / Math.max(1, right.size));
      const exact = good === right.size && bad === 0;
      return { score, correct: exact, partial: !exact && score > 0, matched: [], missed: [], feedback: exact ? "Correct." : score > 0 ? "Partly right: " + good + " of " + right.size + " correct" + (bad ? ", " + bad + " wrong" : "") + "." : "Not quite." };
    }
    if (type === "short") {
      const text = String(response);
      if (q.numeric !== undefined) {
        const n = parseFloat(String(text).replace(/,/g, "")), tol = q.tolerance === undefined ? 0 : q.tolerance;
        const ok = Number.isFinite(n) && Math.abs(n - q.numeric) <= tol;
        return { score: ok ? 1 : 0, correct: ok, partial: false, matched: [], missed: [], feedback: ok ? "Correct." : "Not quite." };
      }
      const accept = q.accept || [];
      const t = normText(text).replace(/[.,;:!?]+$/, "");
      for (const a of accept) {
        const n = normText(a);
        if (t === n || (n.length > 4 && editDistance(t, n, n.length >= 9 ? 2 : 1) <= (n.length >= 9 ? 2 : 1)) || (n.split(" ").length > 1 && mentions(t, n) && t.split(" ").length <= n.split(" ").length + 3)) return { score: 1, correct: true, partial: false, matched: [], missed: [], feedback: "Correct." };
      }
      return { score: 0, correct: false, partial: false, matched: [], missed: [], feedback: "Not quite." };
    }
    // open: rubric of concepts, each satisfied by any of its phrases
    const text = String(response), concepts = q.concepts || [];
    const words = tokens(text).length, min = q.minWords === undefined ? 6 : q.minWords;
    if (!concepts.length) return { score: words >= min ? 1 : 0.5, correct: words >= min, partial: words < min, matched: [], missed: [], feedback: words >= min ? "Thanks. There is no automatic key for this one, so compare with the model answer." : "Say a little more." };
    let got = 0, total = 0; const matched = [], missed = [];
    concepts.forEach((c) => { const w = c.weight || 1; total += w; if ((c.any || [c.name]).some((p) => mentions(text, p))) { got += w; matched.push(c.name); } else missed.push(c.name); });
    let score = clamp01(got / (total || 1));
    if (words < min) score = Math.min(score, 0.5);
    const full = score >= 0.99, mostly = score >= 0.6;
    return { score, correct: full, partial: !full && score > 0, matched, missed, feedback: full ? "Excellent: you covered every key idea." : mostly ? "Good: you covered most of the key ideas." : score > 0 ? "A start: some key ideas are missing." : "None of the key ideas appeared yet." };
  } catch (e) {
    return { score: 0, correct: false, partial: false, matched: [], missed: [], feedback: "Could not grade this answer." };
  }
}

/** Total a finished attempt. `responses` is an array aligned with `quiz.questions`. */
export function gradeQuiz(quiz, responses) {
  let got = 0, total = 0;
  const items = quiz.questions.map((q, i) => {
    const pts = q.points || 1, r = gradeQuestion(q, responses[i]);
    got += r.score * pts; total += pts;
    return Object.assign({ points: pts, earned: Math.round(r.score * pts * 100) / 100 }, r);
  });
  const pct = total ? Math.round((got / total) * 100) : 0, pass = quiz.passMark === undefined ? 60 : quiz.passMark;
  const label = pct >= 90 ? "Outstanding" : pct >= 75 ? "Strong" : pct >= pass ? "Passed" : pct >= 40 ? "Getting there" : "Keep practising";
  return { items, earned: Math.round(got * 100) / 100, total, percent: pct, passed: pct >= pass, label };
}

// ---------------------------------------------------------------- runtime
const LETTERS = "ABCDEF";
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
function post(action, payload) { try { parent.postMessage({ type: "netra-artifact:action", action, payload }, "*"); } catch (e) { /* standalone */ } }

export function mountQuiz(host, quiz) {
  if (!host || !quiz || !Array.isArray(quiz.questions) || !quiz.questions.length) return null;
  const qs = quiz.questions, n = qs.length, responses = new Array(n), checked = new Array(n).fill(false), results = new Array(n);
  let i = 0, live = 0;
  host.classList.add("nx-quiz"); host.textContent = "";
  const head = el("div", "nxq-head"), title = el("div", "nxq-title", quiz.title || "Quiz"), score = el("div", "nxq-score"), bar = el("div", "nxq-bar");
  const segs = qs.map(() => { const s = el("i"); bar.appendChild(s); return s; });
  head.appendChild(title); head.appendChild(score);
  const card = el("div", "nxq-card"), foot = el("div", "nxq-foot");
  host.appendChild(head); host.appendChild(bar); host.appendChild(card); host.appendChild(foot);
  const reduced = (() => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } })();

  const earnedSoFar = () => qs.reduce((s, q, k) => s + (checked[k] ? results[k].score * (q.points || 1) : 0), 0);
  const refresh = () => {
    const done = checked.filter(Boolean).length;
    score.textContent = done ? "Score " + (Math.round(earnedSoFar() * 10) / 10) + " / " + qs.reduce((s, q) => s + (q.points || 1), 0) : n + " question" + (n === 1 ? "" : "s");
    segs.forEach((s, k) => { s.className = k === i && !finalShown ? "on" : checked[k] ? (results[k].correct ? "ok" : results[k].partial ? "part" : "bad") : ""; });
  };
  let finalShown = false;

  function button(label, cls, fn, primary) { const b = el("button", "nxq-btn" + (primary ? " nxq-primary" : "") + (cls ? " " + cls : ""), label); b.type = "button"; b.addEventListener("click", fn); return b; }

  function showQuestion() {
    finalShown = false; card.textContent = ""; foot.textContent = "";
    const q = qs[i];
    const meta = el("div", "nxq-meta", "Question " + (i + 1) + " of " + n + (q.points && q.points !== 1 ? " · " + q.points + " pts" : "") + (q.type === "multi" ? " · select all that apply" : q.type === "open" ? " · explain in your own words" : ""));
    const text = el("div", "nxq-q", q.q); text.id = "nxq-q" + i;
    const fb = el("div", "nxq-fb"); fb.setAttribute("aria-live", "polite"); fb.setAttribute("role", "status");
    card.appendChild(meta); card.appendChild(text);
    let getResponse, lock = () => {}, opts = [];
    const finish = () => { if (checked[i]) return; const r = getResponse(); if (r === undefined || r === "" || (Array.isArray(r) && !r.length)) { fb.className = "nxq-fb nxq-warn"; fb.textContent = "Choose or write an answer first."; return; } responses[i] = r; results[i] = gradeQuestion(q, r); checked[i] = true; lock(); showFeedback(q, fb); refresh(); renderFoot(); };
    if (q.type === "mcq" || q.type === "truefalse" || q.type === "multi") {
      const list = el("div", "nxq-opts"); list.setAttribute("role", q.type === "multi" ? "group" : "radiogroup"); list.setAttribute("aria-labelledby", text.id);
      const options = q.type === "truefalse" ? ["True", "False"] : q.options;
      const selected = new Set();
      options.forEach((label, k) => {
        const value = q.type === "truefalse" ? (k === 0) : k;
        const b = el("button", "nxq-opt"); b.type = "button"; b.setAttribute("role", q.type === "multi" ? "checkbox" : "radio"); b.setAttribute("aria-checked", "false");
        const badge = el("span", "nxq-badge", q.type === "truefalse" ? (k === 0 ? "T" : "F") : LETTERS[k]), t = el("span", "nxq-opt-t", label);
        b.appendChild(badge); b.appendChild(t); opts.push({ b, value, k });
        b.addEventListener("click", () => {
          if (checked[i]) return;
          if (q.type === "multi") { selected.has(k) ? selected.delete(k) : selected.add(k); b.setAttribute("aria-checked", String(selected.has(k))); b.classList.toggle("sel", selected.has(k)); }
          else { responses[i] = value; opts.forEach((o) => { o.b.setAttribute("aria-checked", String(o === opts[k])); o.b.classList.toggle("sel", o === opts[k]); }); finishSingle(value); }
        });
        list.appendChild(b);
      });
      const finishSingle = (value) => { if (checked[i]) return; responses[i] = value; results[i] = gradeQuestion(q, value); checked[i] = true; lock(); showFeedback(q, fb); refresh(); renderFoot(); };
      getResponse = () => (q.type === "multi" ? [...selected].sort() : responses[i]);
      lock = () => opts.forEach((o) => {
        o.b.disabled = true;
        const right = q.type === "multi" ? q.answer.indexOf(o.k) !== -1 : q.type === "truefalse" ? o.value === Boolean(q.answer) : o.k === q.answer;
        const chose = q.type === "multi" ? (responses[i] || []).indexOf(o.k) !== -1 : responses[i] === o.value;
        if (right) o.b.classList.add("right"); else if (chose) o.b.classList.add("wrong");
      });
      card.appendChild(list);
      if (q.type === "multi") foot.appendChild(button("Check answer", "", finish, true));
    } else {
      const field = q.type === "open" ? document.createElement("textarea") : document.createElement("input");
      field.className = "nxq-field"; if (q.type === "open") field.rows = 5; else field.type = "text";
      field.setAttribute("aria-labelledby", text.id); field.placeholder = q.type === "open" ? "Write your answer…" : q.numeric !== undefined ? "A number" : "Your answer";
      field.autocomplete = "off"; field.maxLength = 1200;
      getResponse = () => field.value.trim();
      lock = () => { field.disabled = true; };
      card.appendChild(field);
      field.addEventListener("keydown", (e) => { if (e.key === "Enter" && (q.type !== "open" || e.ctrlKey || e.metaKey)) { e.preventDefault(); finish(); } });
      foot.appendChild(button("Check answer", "", finish, true));
      setTimeout(() => { try { field.focus({ preventScroll: true }); } catch (e) { /* */ } }, 50);
    }
    card.appendChild(fb);
    if (checked[i]) { /* revisiting */ }
    refresh();
  }

  function showFeedback(q, fb) {
    const r = results[i];
    fb.className = "nxq-fb " + (r.correct ? "nxq-good" : r.partial ? "nxq-part" : "nxq-bad"); fb.textContent = "";
    const h = el("div", "nxq-fb-h", (r.correct ? "✓ " : r.partial ? "◐ " : "✗ ") + r.feedback + (q.type === "open" || q.type === "multi" ? "  (" + Math.round(r.score * 100) + "%)" : ""));
    fb.appendChild(h);
    if (q.type === "open") {
      if (r.matched.length) fb.appendChild(el("div", "nxq-fb-l", "Covered: " + r.matched.join(", ")));
      if (r.missed.length) fb.appendChild(el("div", "nxq-fb-l", "Missing: " + r.missed.join(", ")));
      if (q.sample) { const s = el("div", "nxq-sample"); s.appendChild(el("b", "", "A strong answer: ")); s.appendChild(document.createTextNode(q.sample)); fb.appendChild(s); }
      const askRow = el("div", "nxq-ask");
      askRow.appendChild(button("Ask for feedback on my answer", "", () => post("ask", { text: "Please give me feedback on my answer to this quiz question, and score it out of 10 against the key ideas.\nQuestion: " + q.q + "\nMy answer: " + responses[i] }), false));
      fb.appendChild(askRow);
    } else if (!r.correct && q.type === "short" && q.accept && q.accept[0]) fb.appendChild(el("div", "nxq-fb-l", "Answer: " + q.accept[0]));
    else if (!r.correct && q.numeric !== undefined) fb.appendChild(el("div", "nxq-fb-l", "Answer: " + q.numeric));
    if (q.explain) fb.appendChild(el("div", "nxq-explain", q.explain));
    if (!reduced) { fb.style.animation = "none"; void fb.offsetWidth; fb.style.animation = ""; }
  }

  function renderFoot() {
    foot.textContent = "";
    if (!checked[i]) return;
    foot.appendChild(button(i < n - 1 ? "Next question" : "See my score", "", () => { if (i < n - 1) { i++; showQuestion(); } else showFinal(); }, true));
  }

  function showFinal() {
    finalShown = true; card.textContent = ""; foot.textContent = "";
    const g = gradeQuiz(quiz, responses); live = g.percent;
    const big = el("div", "nxq-big"), num = el("span", "nxq-pct", "0%");
    big.appendChild(num); big.appendChild(el("div", "nxq-label", g.label));
    big.appendChild(el("div", "nxq-sub", g.earned + " of " + g.total + " points · " + (g.passed ? "pass mark reached" : "below the pass mark (" + (quiz.passMark === undefined ? 60 : quiz.passMark) + "%)")));
    big.classList.add(g.passed ? "pass" : "fail");
    card.appendChild(big);
    const t0 = performance.now(), dur = reduced ? 0 : 900;
    (function tick(now) { const p = dur ? Math.min(1, (now - t0) / dur) : 1; num.textContent = Math.round(g.percent * (1 - Math.pow(1 - p, 3))) + "%"; if (p < 1) requestAnimationFrame(tick); })(t0);
    const list = el("ol", "nxq-review");
    g.items.forEach((it, k) => { const li = el("li", it.correct ? "ok" : it.partial ? "part" : "bad"); li.appendChild(el("span", "nxq-mark", it.correct ? "✓" : it.partial ? "◐" : "✗")); const body = el("div", "nxq-rv"); body.appendChild(el("div", "nxq-rq", qs[k].q)); body.appendChild(el("div", "nxq-rs", it.earned + " / " + it.points + " · " + it.feedback)); li.appendChild(body); list.appendChild(li); });
    card.appendChild(list);
    const wrong = g.items.map((it, k) => (it.correct ? null : qs[k].q)).filter(Boolean);
    foot.appendChild(button("Try again", "", () => { for (let k = 0; k < n; k++) { responses[k] = undefined; checked[k] = false; results[k] = undefined; } i = 0; showQuestion(); }, true));
    if (wrong.length) foot.appendChild(button("Explain what I missed", "", () => post("ask", { text: "I took a quiz and got " + g.percent + "%. Please explain the answers to the questions I missed, simply:\n- " + wrong.join("\n- ") })));
    post("quiz-complete", { percent: g.percent, earned: g.earned, total: g.total, passed: g.passed });
    refresh();
  }

  host.addEventListener("keydown", (e) => {
    if (finalShown || checked[i] || e.target.matches("input,textarea")) return;
    const k = parseInt(e.key, 10);
    if (k >= 1 && k <= 6) { const b = card.querySelectorAll(".nxq-opt")[k - 1]; if (b) b.click(); }
  });
  showQuestion();
  return { get percent() { return live; }, restart() { for (let k = 0; k < n; k++) { responses[k] = undefined; checked[k] = false; } i = 0; showQuestion(); } };
}

if (typeof window !== "undefined") { window.NXQ = window.NXQ || {}; window.NXQ.mount = mountQuiz; window.NXQ.grade = gradeQuiz; }
