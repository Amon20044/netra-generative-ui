/**
 * A tiny, dependency-free GraphQL endpoint over a demo store, so "how much did we sell this month?" can be answered from a real
 * query and turned into a dashboard on the fly. The numbers are generated from the clock: deterministic for a given day and range,
 * and today's figures grow minute by minute, so the data is live without a database.
 *
 * Supported GraphQL: one query operation (optionally named, `query` keyword optional), nested selection sets, aliases, inline
 * arguments (Int, Float, String, Boolean, enum) and `$variables`. No fragments, directives or mutations.
 */

export const STORE_SCHEMA = `type Query {
  sales(range: Range = MONTH): SalesReport
  products(limit: Int = 5, sort: ProductSort = REVENUE): [Product]
  regions: [Region]
  orders(limit: Int = 6): [Order]
}
enum Range { TODAY WEEK MONTH QUARTER YEAR }
enum ProductSort { REVENUE UNITS TREND }
type SalesReport { range: Range, from: String, to: String, currency: String, revenue: Float, orders: Int, averageOrder: Float,
  conversion: Float, growth: Float, series: [Point], byChannel: [Slice], byCategory: [Slice] }
type Point { label: String, revenue: Float, orders: Int }
type Slice { label: String, value: Float }
type Product { name: String, category: String, units: Int, revenue: Float, stock: Int, trend: Float, image: String }
type Region { name: String, revenue: Float, growth: Float }
type Order { id: String, customer: String, city: String, total: Float, items: Int, status: String, placedAt: String }`;

export type Range = 'TODAY' | 'WEEK' | 'MONTH' | 'QUARTER' | 'YEAR';
const RANGES: Range[] = ['TODAY', 'WEEK', 'MONTH', 'QUARTER', 'YEAR'];

/* ---------- data ---------- */

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
const dayKey = (d: Date) => d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
const round = (n: number, p = 2) => Math.round(n * 10 ** p) / 10 ** p;
const DAY = 86_400_000;

const PRODUCTS = [
  { name: 'Aurora Desk Lamp', category: 'Home', price: 89, image: 'lamp' },
  { name: 'Trailrunner Pro', category: 'Footwear', price: 139, image: 'shoe' },
  { name: 'Nimbus Headphones', category: 'Audio', price: 249, image: 'headphones' },
  { name: 'Pocket Espresso', category: 'Kitchen', price: 119, image: 'coffee' },
  { name: 'Linen Overshirt', category: 'Apparel', price: 74, image: 'shirt' },
  { name: 'Orbit Smartwatch', category: 'Wearables', price: 299, image: 'watch' },
  { name: 'Canvas Weekender', category: 'Bags', price: 165, image: 'bag' },
  { name: 'Studio Mug Set', category: 'Kitchen', price: 36, image: 'mug' },
];
const REGIONS = ['North America', 'Europe', 'India', 'Southeast Asia', 'Latin America'];
const CHANNELS = ['Online store', 'Mobile app', 'Marketplace', 'Retail'];
const NAMES = ['Aarav', 'Maya', 'Liam', 'Sofia', 'Kenji', 'Zara', 'Noah', 'Isha', 'Lucas', 'Amara', 'Ethan', 'Priya'];
const CITIES = ['Austin', 'Berlin', 'Mumbai', 'Singapore', 'São Paulo', 'Toronto', 'Lisbon', 'Bengaluru'];

/** One day's revenue and orders. Weekends sell more; today is pro-rated to the current minute. */
function dayFigures(day: Date, now: Date) {
  const r = rng(dayKey(day) * 7919);
  const dow = day.getUTCDay();
  const base = 41_000 + 9_000 * Math.sin(dayKey(day) / 37) + (dow === 0 || dow === 6 ? 7_500 : 0);
  let revenue = base * (0.82 + r() * 0.36);
  const sameDay = dayKey(day) === dayKey(now);
  if (sameDay) revenue *= Math.max(0.02, (now.getUTCHours() * 60 + now.getUTCMinutes()) / 1440);
  const avg = 92 + r() * 26;
  return { revenue: round(revenue), orders: Math.max(1, Math.round(revenue / avg)) };
}

function span(range: Range, now: Date) {
  const days = range === 'TODAY' ? 1 : range === 'WEEK' ? 7 : range === 'MONTH' ? 30 : range === 'QUARTER' ? 90 : 365;
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) - (days - 1) * DAY);
  return { days, start };
}

function total(range: Range, now: Date, shiftDays = 0) {
  const { days, start } = span(range, now);
  let revenue = 0, orders = 0;
  for (let i = 0; i < days; i++) {
    const d = new Date(start.getTime() + (i - shiftDays) * DAY);
    const f = dayFigures(d, now);
    revenue += f.revenue; orders += f.orders;
  }
  return { revenue, orders };
}

export function salesReport(range: Range, now = new Date()) {
  const { days, start } = span(range, now);
  const cur = total(range, now);
  const prev = total(range, now, days);
  const r = rng(dayKey(now) + days);
  // Buckets: hours today, days for a week or month, weeks for a quarter, months for a year.
  const series: Array<{ label: string; revenue: number; orders: number }> = [];
  if (range === 'TODAY') {
    const f = dayFigures(now, now);
    const hours = Math.max(1, now.getUTCHours() + 1);
    const shape = Array.from({ length: hours }, (_, h) => 0.4 + Math.sin(((h - 6) / 24) * Math.PI * 2) * 0.35 + 0.35 + r() * 0.15);
    const sum = shape.reduce((a, b) => a + b, 0);
    shape.forEach((w, h) => series.push({ label: `${String(h).padStart(2, '0')}:00`, revenue: round((f.revenue * w) / sum), orders: Math.max(0, Math.round((f.orders * w) / sum)) }));
  } else {
    const bucket = range === 'QUARTER' ? 7 : range === 'YEAR' ? 30 : 1;
    for (let i = 0; i < days; i += bucket) {
      let rev = 0, ord = 0;
      for (let j = i; j < Math.min(days, i + bucket); j++) { const f = dayFigures(new Date(start.getTime() + j * DAY), now); rev += f.revenue; ord += f.orders; }
      const d = new Date(start.getTime() + i * DAY);
      const label = bucket === 30 ? d.toLocaleString('en', { month: 'short', timeZone: 'UTC' }) : bucket === 7 ? `Wk ${Math.floor(i / 7) + 1}` : d.toLocaleString('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
      series.push({ label, revenue: round(rev), orders: ord });
    }
  }
  const split = (labels: string[], seed: number) => {
    const g = rng(seed);
    const w = labels.map(() => 0.5 + g());
    const s = w.reduce((a, b) => a + b, 0);
    return labels.map((label, i) => ({ label, value: round((cur.revenue * w[i]) / s) })).sort((a, b) => b.value - a.value);
  };
  return {
    range,
    from: start.toISOString().slice(0, 10),
    to: now.toISOString().slice(0, 10),
    currency: 'USD',
    revenue: round(cur.revenue),
    orders: cur.orders,
    averageOrder: round(cur.revenue / Math.max(1, cur.orders)),
    conversion: round(2.4 + r() * 1.3, 2),
    growth: round(prev.revenue ? (cur.revenue - prev.revenue) / prev.revenue : 0, 4),
    series,
    byChannel: split(CHANNELS, days * 31),
    byCategory: split([...new Set(PRODUCTS.map((p) => p.category))], days * 17),
  };
}

export function products(limit = 5, sort: 'REVENUE' | 'UNITS' | 'TREND' = 'REVENUE', now = new Date()) {
  const r = rng(dayKey(now) * 3 + 11);
  const list = PRODUCTS.map((p) => {
    const units = Math.round(180 + r() * 900);
    return { name: p.name, category: p.category, units, revenue: round(units * p.price), stock: Math.round(r() * 420), trend: round(r() * 0.5 - 0.15, 3), image: p.image };
  });
  const key = sort === 'UNITS' ? 'units' : sort === 'TREND' ? 'trend' : 'revenue';
  return list.sort((a, b) => b[key] - a[key]).slice(0, Math.max(1, Math.min(20, limit)));
}

export function regions(now = new Date()) {
  const month = salesReport('MONTH', now).revenue;
  const r = rng(dayKey(now) * 5 + 3);
  const w = REGIONS.map(() => 0.4 + r());
  const s = w.reduce((a, b) => a + b, 0);
  return REGIONS.map((name, i) => ({ name, revenue: round((month * w[i]) / s), growth: round(r() * 0.4 - 0.08, 3) })).sort((a, b) => b.revenue - a.revenue);
}

export function orders(limit = 6, now = new Date()) {
  const minute = Math.floor(now.getTime() / 60_000);
  return Array.from({ length: Math.max(1, Math.min(25, limit)) }, (_, i) => {
    const r = rng((minute - i * 3) * 2654435761);
    const items = 1 + Math.floor(r() * 4);
    const statuses = ['Paid', 'Packed', 'Shipped', 'Delivered'];
    return {
      id: `#${(100000 + ((minute - i * 3) % 900000)).toString()}`,
      customer: NAMES[Math.floor(r() * NAMES.length)],
      city: CITIES[Math.floor(r() * CITIES.length)],
      total: round(items * (30 + r() * 180)),
      items,
      status: statuses[Math.min(3, Math.floor(i / 2))],
      placedAt: new Date(now.getTime() - i * 3 * 60_000 - Math.floor(r() * 60_000)).toISOString(),
    };
  });
}

/* ---------- a small GraphQL executor ---------- */

type Value = string | number | boolean | null | { $var: string } | { $enum: string };
interface Field { name: string; alias: string; args: Record<string, Value>; selection: Field[] | null }

class Parser {
  private i = 0;
  private readonly src: string;
  constructor(src: string) { this.src = src; }
  private ws() { for (;;) { const c = this.src[this.i]; if (c === '#') { while (this.i < this.src.length && this.src[this.i] !== '\n') this.i++; } else if (c && /[\s,]/.test(c)) this.i++; else return; } }
  private peek() { this.ws(); return this.src[this.i]; }
  private eat(ch: string) { if (this.peek() !== ch) throw new Error(`Expected "${ch}" at ${this.i}`); this.i++; }
  private name() { this.ws(); const m = /^[_A-Za-z][_0-9A-Za-z]*/.exec(this.src.slice(this.i)); if (!m) throw new Error(`Expected a name at ${this.i}`); this.i += m[0].length; return m[0]; }
  document(): Field[] {
    if (this.peek() !== '{') {
      const kw = this.name();
      if (kw !== 'query') throw new Error('Only queries are supported.');
      if (this.peek() !== '{' && this.peek() !== '(') this.name();
      if (this.peek() === '(') { // variable definitions: skipped (values come from `variables`)
        let depth = 0;
        do { const c = this.src[this.i++]; if (c === '(') depth++; else if (c === ')') depth--; if (this.i > this.src.length) throw new Error('Unclosed variables.'); } while (depth > 0);
      }
    }
    const sel = this.selection();
    if (this.peek() !== undefined) throw new Error('Only one operation per request.');
    return sel;
  }
  private selection(): Field[] {
    this.eat('{');
    const out: Field[] = [];
    while (this.peek() !== '}') {
      if (this.peek() === undefined) throw new Error('Unclosed selection.');
      if (this.src.startsWith('...', this.i)) throw new Error('Fragments are not supported.');
      const alias = this.name();
      let name = alias;
      if (this.peek() === ':') { this.i++; name = this.name(); }
      const args: Record<string, Value> = {};
      if (this.peek() === '(') {
        this.i++;
        while (this.peek() !== ')') { const k = this.name(); this.eat(':'); args[k] = this.value(); }
        this.i++;
      }
      out.push({ name, alias, args, selection: this.peek() === '{' ? this.selection() : null });
      if (out.length > 60) throw new Error('Too many fields.');
    }
    this.i++;
    return out;
  }
  private value(): Value {
    const c = this.peek();
    if (c === '$') { this.i++; return { $var: this.name() }; }
    if (c === '"') { const m = /^"((?:[^"\\]|\\.)*)"/.exec(this.src.slice(this.i)); if (!m) throw new Error('Bad string.'); this.i += m[0].length; return JSON.parse(m[0]) as string; }
    const num = /^-?\d+(\.\d+)?/.exec(this.src.slice(this.i));
    if (num) { this.i += num[0].length; return Number(num[0]); }
    const n = this.name();
    return n === 'true' ? true : n === 'false' ? false : n === 'null' ? null : { $enum: n };
  }
}

type Resolver = (args: Record<string, unknown>, now: Date) => unknown;
const ROOT: Record<string, Resolver> = {
  sales: (a, now) => salesReport(RANGES.includes(String(a.range ?? 'MONTH').toUpperCase() as Range) ? (String(a.range ?? 'MONTH').toUpperCase() as Range) : 'MONTH', now),
  products: (a, now) => products(Number(a.limit ?? 5) || 5, (['REVENUE', 'UNITS', 'TREND'].includes(String(a.sort)) ? a.sort : 'REVENUE') as 'REVENUE', now),
  regions: (_a, now) => regions(now),
  orders: (a, now) => orders(Number(a.limit ?? 6) || 6, now),
  __schema: () => ({ sdl: STORE_SCHEMA }),
};

function pick(value: unknown, selection: Field[] | null, path: string): unknown {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) return value.map((v, i) => pick(v, selection, `${path}[${i}]`));
  if (!selection) {
    if (typeof value === 'object') throw new Error(`Field "${path}" needs a selection of subfields.`);
    return value;
  }
  if (typeof value !== 'object') throw new Error(`Field "${path}" has no subfields.`);
  const out: Record<string, unknown> = {};
  for (const f of selection) {
    if (f.name === '__typename') { out[f.alias] = path.split('.').pop(); continue; }
    if (!(f.name in (value as object))) throw new Error(`Unknown field "${f.name}" on ${path}.`);
    out[f.alias] = pick((value as Record<string, unknown>)[f.name], f.selection, `${path}.${f.name}`);
  }
  return out;
}

export interface GraphQLResult { data?: Record<string, unknown>; errors?: Array<{ message: string }> }

/** Run a query against the demo store. Never throws: problems come back as GraphQL `errors`. */
export function executeStoreQuery(query: string, variables: Record<string, unknown> = {}, now = new Date()): GraphQLResult {
  try {
    if (typeof query !== 'string' || !query.trim() || query.length > 8_000) throw new Error('Send a query (up to 8,000 characters).');
    const fields = new Parser(query).document();
    const data: Record<string, unknown> = {};
    for (const f of fields) {
      const resolve = ROOT[f.name];
      if (!resolve) throw new Error(`Unknown field "${f.name}" on Query. Try sales, products, regions or orders.`);
      const args = Object.fromEntries(Object.entries(f.args).map(([k, v]) => [k, v && typeof v === 'object' ? ('$var' in v ? variables[v.$var] : v.$enum) : v]));
      data[f.alias] = pick(resolve(args, now), f.selection, f.name);
    }
    return { data };
  } catch (error) {
    return { errors: [{ message: error instanceof Error ? error.message : 'Invalid query.' }] };
  }
}

/* ---------- questions about the store, answered with a query ---------- */

/** Does this message ask about the store's numbers (sales, revenue, orders, products, regions)? */
export function asksAboutStore(text: string): boolean {
  // A question ABOUT data design ("an ER diagram with customers and orders") is not a question about this store's numbers.
  if (/\b(diagrams?|erd|er model|schema|data ?model|uml|entit(y|ies)|relationships?|class diagram)\b/i.test(text)) return false;
  const explicit = /\b(best.?sellers?|top.?selling|top products|store (stats|numbers|performance|dashboard)|my (shop|store)|our (shop|store)|graphql)\b/i.test(text)
    || /\b(did|have|do) (we|i) (sell|sold|make|earn)\b|\bwe (sold|made|earned)\b/i.test(text);
  // A metric alone ("how restaurants handle orders") needs a time window or "we/our" to be about this store.
  const metric = /\b(sales|revenue|turnover|orders|gmv|aov)\b/i.test(text);
  const context = /\b(today|yesterday|so far|ytd|mtd|(this|last|past) (day|week|month|quarter|year)|(we|our|my|us)\b)/i.test(text);
  return explicit || (metric && context);
}

export function rangeFromText(text: string): Range {
  if (/\btoday|so far today|right now|live\b/i.test(text)) return 'TODAY';
  if (/\b(this|last|past) week|weekly|7 days\b/i.test(text)) return 'WEEK';
  if (/\bquarter|q[1-4]\b|90 days/i.test(text)) return 'QUARTER';
  if (/\b(this|last|past) year|annual|yearly|12 months\b/i.test(text)) return 'YEAR';
  return 'MONTH';
}

/** The query a store question runs (the same one the starter prompt shows). */
export function storeQueryFor(text: string): string {
  const range = rangeFromText(text);
  return `query StoreDashboard {
  sales(range: ${range}) { range from to currency revenue orders averageOrder conversion growth series { label revenue orders } byChannel { label value } byCategory { label value } }
  products(limit: 5) { name category units revenue stock trend }
  regions { name revenue growth }
  orders(limit: 6) { id customer city total items status placedAt }
}`;
}
