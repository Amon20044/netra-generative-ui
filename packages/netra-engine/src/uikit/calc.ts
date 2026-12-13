/**
 * The live-calculator evaluator: arithmetic over named values, nothing else (no property access, no calls outside a fixed list,
 * no strings), so a model-written formula can never run code. The SAME function runs on the server (first paint) and in the
 * browser (embedded into the kit runtime with `toString()`), so it is written self-contained in plain ES2017.
 *
 * Grammar: cmp := add (('<'|'>'|'<='|'>='|'=='|'!=') add)?; add := mul (('+'|'-') mul)*; mul := un (('*'|'/'|'%') un)*;
 * un := ('-'|'+') un | pow; pow := atom (('^'|'**') un)?; atom := number | name | fn(args) | (cmp). Percent literals: 5% = 0.05.
 */
export function nxkCalc(src: string, vars: Record<string, number>): number {
  // "{down}" placeholders (as in submit.ask) read as the plain name.
  const s = String(src).replace(/\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}/g, "$1").slice(0, 400);
  let i = 0;
  const F: Record<string, (...a: number[]) => number> = {
    min: Math.min, max: Math.max, abs: Math.abs, sqrt: Math.sqrt, cbrt: Math.cbrt, exp: Math.exp, ln: Math.log, log: (x: number, b?: number) => (b ? Math.log(x) / Math.log(b) : Math.log10(x)),
    log10: Math.log10, log2: Math.log2, pow: Math.pow, floor: Math.floor, ceil: Math.ceil, sin: Math.sin, cos: Math.cos, tan: Math.tan, atan: Math.atan, atan2: Math.atan2,
    round: (x: number, d?: number) => { const k = Math.pow(10, d || 0); return Math.round(x * k) / k; },
    clamp: (x: number, a: number, b: number) => Math.min(Math.max(x, a), b),
    if: (c: number, a: number, b: number) => (c ? a : b),
    // the payment that clears a loan of p at monthly rate r over n months (r = 0 is plain division)
    // Also accepts the loan order models often write, pmt(principal, annualRate%, years): a monthly rate above 1 cannot be meant.
    // A payment is shown as what you pay: Excel's sign habit, pmt(r, n, -400000), gives the same positive amount.
    pmt: (r: number, n: number, p: number) => {
      p = Math.abs(p);
      if (r > 1 && p > 0 && p <= 100) { const P = r, rate = n > 1 ? n / 100 : n, months = p <= 60 ? p * 12 : p; r = rate / 12; n = months; p = P; }
      return r ? (p * r) / (1 - Math.pow(1 + r, -n)) : p / n;
    },
    // the future value of p growing at rate r per period for n periods, plus a deposit d each period
    fv: (r: number, n: number, p: number, d?: number) => p * Math.pow(1 + r, n) + (d || 0) * (r ? (Math.pow(1 + r, n) - 1) / r : n),
  };
  const sp = () => { while (s[i] === " " || s[i] === "\t" || s[i] === "\n") i++; };
  const fail = (): never => { throw new Error("calc"); };
  const atom = (): number => {
    sp();
    const rest = s.slice(i);
    const m = /^(\d[\d_]*\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(rest);
    if (m) { i += m[0].length; let v = parseFloat(m[0].replace(/_/g, "")); if (s[i] === "%") { i++; v /= 100; } return v; }
    const w = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest);
    if (w) {
      i += w[0].length; sp();
      const name = w[0];
      if (s[i] === "(") {
        i++; const args: number[] = []; sp();
        if (s[i] !== ")") { args.push(cmp()); sp(); while (s[i] === ",") { i++; args.push(cmp()); sp(); } }
        if (s[i] !== ")") fail();
        i++;
        const f = Object.prototype.hasOwnProperty.call(F, name.toLowerCase()) ? F[name.toLowerCase()] : undefined;
        return f ? f.apply(null, args) : fail();
      }
      if (Object.prototype.hasOwnProperty.call(vars, name)) return Number(vars[name]);
      if (name === "pi" || name === "PI") return Math.PI;
      if (name === "e") return Math.E;
      return fail();
    }
    if (s[i] === "(") { i++; const v = cmp(); sp(); if (s[i] !== ")") fail(); i++; return v; }
    return fail();
  };
  const pow = (): number => { const b = atom(); sp(); if (s[i] === "^" || (s[i] === "*" && s[i + 1] === "*")) { i += s[i] === "^" ? 1 : 2; return Math.pow(b, un()); } return b; };
  const un = (): number => { sp(); if (s[i] === "-") { i++; return -un(); } if (s[i] === "+") { i++; return un(); } return pow(); };
  const mul = (): number => { let v = un(); for (;;) { sp(); const c = s[i]; if (c === "*" && s[i + 1] !== "*") { i++; v *= un(); } else if (c === "/") { i++; v /= un(); } else if (c === "%") { i++; v %= un(); } else return v; } };
  const add = (): number => { let v = mul(); for (;;) { sp(); const c = s[i]; if (c === "+") { i++; v += mul(); } else if (c === "-") { i++; v -= mul(); } else return v; } };
  const cmp = (): number => {
    const a = add(); sp();
    const op = /^(<=|>=|==|!=|<|>)/.exec(s.slice(i));
    if (!op) return a;
    i += op[0].length;
    const b = add();
    return op[0] === "<" ? +(a < b) : op[0] === ">" ? +(a > b) : op[0] === "<=" ? +(a <= b) : op[0] === ">=" ? +(a >= b) : op[0] === "==" ? +(a === b) : +(a !== b);
  };
  const v = cmp(); sp();
  if (i < s.length) fail();
  return v;
}

/** A result value as text: currency, percent, compact or plain, with a prefix and suffix. Non-finite values show a dash. */
export function nxkFormat(v: number, f: { format?: string; currency?: string; decimals?: number; prefix?: string; suffix?: string }): string {
  if (typeof v !== "number" || !isFinite(v)) return "–";
  const d = typeof f.decimals === "number" ? Math.max(0, Math.min(6, f.decimals)) : Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2;
  let out: string;
  try {
    if (f.format === "currency") out = new Intl.NumberFormat("en-US", { style: "currency", currency: f.currency || "USD", maximumFractionDigits: typeof f.decimals === "number" ? d : Math.abs(v) >= 1000 ? 0 : 2 }).format(v);
    else if (f.format === "compact") out = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v);
    else if (f.format === "percent") out = new Intl.NumberFormat("en-US", { maximumFractionDigits: d }).format(v) + "%";
    else out = new Intl.NumberFormat("en-US", { maximumFractionDigits: d }).format(v);
  } catch (_e) {
    out = v.toFixed(d);
  }
  return (f.prefix || "") + out + (f.suffix || "");
}

/** A live chart's line and area paths for values ys in a w×h box (anchored at zero unless the values sit in a thin band). */
export function nxkCalcPath(ys: number[], w: number, h: number): { line: string; area: string; min: number; max: number } {
  const ok = ys.filter((y) => isFinite(y));
  if (ok.length < 2) return { line: "", area: "", min: 0, max: 0 };
  let lo = Math.min.apply(null, ok), hi = Math.max.apply(null, ok);
  if (lo > 0 && lo < hi * 0.6) lo = 0;
  if (hi < 0 && hi > lo * 0.6) hi = 0;
  if (hi === lo) hi = lo + 1;
  const pad = 6, n = ys.length;
  let line = "";
  for (let k = 0; k < n; k++) {
    const y = isFinite(ys[k]!) ? ys[k]! : lo;
    line += (k ? "L" : "M") + ((k / (n - 1)) * w).toFixed(1) + " " + (h - pad - ((y - lo) / (hi - lo)) * (h - pad * 2)).toFixed(1);
  }
  return { line, area: line + "L" + w + " " + h + "L0 " + h + "Z", min: lo, max: hi };
}
