// Projects an OpenUI Lang AST (from createParser(schema).parse(text).root) into Netra's compact tuple spec.
// Same method as OpenUI's own converters (thesys-c1-converter.ts, vercel-spec-converter.ts): one parsed UI, re-encoded.
//
// Carried: every visible string and number, all data, structure (stacks, rows, grids, cards, tabs, accordions),
// control kinds, placeholders, defaults (checked, selected), validation rules, field names, button actions and variants.
// Carried: Stack gap and align (as Stack, Row or Grid arguments). Not carried: TextContent sizes beyond heading/body/small, and the few style variants listed in each result's droppedStyleProps.
// Every prop that is dropped is recorded in `dropped`, so the report can list it.

const isEl = (v) => v && typeof v === "object" && v.type === "element" && typeof v.typeName === "string";
const TONE = { success: "good", info: "info", warning: "warn", danger: "bad", error: "bad", neutral: null };
const humanize = (name) => String(name ?? "").replace(/[_-]+/g, " ").replace(/^\w/, (c) => c.toUpperCase());

/** Trim trailing nulls so tuples stay short: ["Text","hi",null,null] -> ["Text","hi"]. */
const tuple = (...xs) => { while (xs.length > 2 && (xs[xs.length - 1] === null || xs[xs.length - 1] === undefined)) xs.pop(); return xs; };
/** Same, for a container head whose children follow: trailing nulls all go. */
const GAP = { none: "xs", xs: "xs", s: "sm", sm: "sm", m: "md", md: "md", l: "lg", lg: "lg", xl: "xl" };
const ALIGN = { start: "start", center: "center", end: "end", stretch: "stretch" };
const head = (...xs) => { while (xs.length > 1 && (xs[xs.length - 1] === null || xs[xs.length - 1] === undefined)) xs.pop(); return xs; };

export function astToNetra(root) {
  const dropped = [];
  const drop = (comp, prop, value) => { if (value !== undefined && value !== null && value !== false) dropped.push(`${comp}.${prop}=${JSON.stringify(value)}`); };

  const texts = (list) => (Array.isArray(list) ? list : [list]).filter(isEl).map((c) => c.props.text ?? c.props.textMarkdown ?? "").join("\n\n");

  /** Field for a Form: [name, label, kind?, options?, value?, {named}] in the shortest valid shape. */
  const field = (fc) => {
    const label = fc.props.label, input = fc.props.input, p = input?.props ?? {};
    if (fc.props.hint) drop("FormControl", "hint", fc.props.hint);
    const named = {};
    if (p.placeholder) named.placeholder = p.placeholder;
    if (Array.isArray(p.rules) && p.rules.length) named.rules = p.rules;
    switch (input?.typeName) {
      case "Input": {
        const kind = p.type && p.type !== "text" ? p.type : null;
        return Object.keys(named).length ? tuple(p.name, label, kind, named) : tuple(p.name, label, kind);
      }
      case "TextArea": if (p.rows) named.rows = p.rows; return [p.name, label, "textarea", named];
      case "Select": return [p.name, label, "select", options(p.items), ...(Object.keys(named).length ? [null, named] : [])];
      default: drop("FormControl", "input", input?.typeName); return [p.name ?? label, label];
    }
  };
  /** Options keep their submitted value only when it differs from the label. */
  const options = (items) => (items ?? []).filter(isEl).map((it) => {
    const { value, label, description } = it.props;
    const lab = label ?? value;
    if (description) return value !== undefined && value !== lab ? { label: lab, hint: description, value } : [lab, description];
    return value !== undefined && String(value) !== String(lab) ? { value, label: lab } : lab;
  });
  const button = (b) => {
    const { label, action, variant, type, size } = b.props;
    drop("Button", "size", size);
    const v = type === "destructive" ? "danger" : variant;
    return tuple("Button", label, action ?? null, v ?? null);
  };

  const node = (n, siblings = [], i = 0, labelHint = null) => {
    if (!isEl(n)) return [];
    const p = n.props ?? {};
    const kids = (list) => {
      const arr = (Array.isArray(list) ? list : [list]).filter(isEl), out = [];
      for (let k = 0; k < arr.length; k++) {
        const c = arr[k], next = arr[k + 1];
        // A small heading right before an unlabelled choice control becomes that control's label.
        if (c.typeName === "TextContent" && c.props.size === "small-heavy" && next && next.typeName === "RadioGroup") { out.push(...node(next, arr, k + 1, c.props.text)); k++; continue; }
        out.push(...node(c, arr, k));
      }
      return out;
    };
    switch (n.typeName) {
      case "Stack": {
        // Spacing and alignment are carried as written (OpenUI's s/m/l are Netra's sm/md/lg), so Netra pays for them too.
        const gap = GAP[p.gap] ?? null, align = ALIGN[p.align] ?? null;
        if (p.gap && !gap) drop("Stack", "gap", p.gap);
        if (p.align && !align) drop("Stack", "align", p.align);
        const body = kids(p.children);
        if (p.direction === "row") {
          if (p.wrap && p.justify !== "between") { if (p.align && align) drop("Stack", "align", p.align); return [head("Grid", null, null, gap).concat(body)]; }
          return [head("Row", gap, p.justify && p.justify !== "start" ? p.justify : null, align).concat(body)];
        }
        if (p.justify && p.justify !== "start") drop("Stack", "justify", p.justify);
        return [head("Stack", gap, align).concat(body)];
      }
      case "Card": {
        drop("Card", "gap", p.gap); drop("Card", "align", p.align); drop("Card", "justify", p.justify); drop("Card", "direction", p.direction);
        const ch = (p.children ?? []).filter(isEl);
        // A KPI card (small label, big value, small note) is a Stat.
        if (ch.length >= 2 && ch.length <= 3 && ch.every((c) => c.typeName === "TextContent") && ch[0].props.size === "small-heavy" && ch[1].props.size === "large-heavy" && (!ch[2] || ch[2].props.size === "small")) {
          return [tuple("Stat", ch[0].props.text, ch[1].props.text, ch[2]?.props.text ?? null)];
        }
        let title = null, desc = null, rest = ch;
        if (ch[0]?.typeName === "CardHeader") { title = ch[0].props.title ?? null; desc = ch[0].props.subtitle ?? null; rest = ch.slice(1); }
        const tone = p.variant === "sunk" ? "muted" : null;
        if (p.variant === "clear") drop("Card", "variant", "clear");
        return [head("Card", title, desc, null, null, tone).concat(kids(rest))];
      }
      case "CardHeader": return [["Heading", p.title], ...(p.subtitle ? [["Text", p.subtitle, "muted"]] : [])];
      case "TextContent": {
        const t = p.text ?? "";
        if (p.size === "large-heavy") return [["Heading", t]];
        if (p.size === "small-heavy") return [["Heading", t, 4]];
        if (p.size === "large") return [["Text", t, null, "lg"]];
        if (p.size === "small") return [["Text", t, "muted", "sm"]];
        return [["Text", t]];
      }
      case "TextCallout": case "Callout": return [tuple("Alert", p.description ?? p.title ?? "", TONE[p.variant] ?? null, p.description ? p.title ?? null : null)];
      case "Separator": drop("Separator", "orientation", p.orientation === "vertical" ? "vertical" : null); return [["Separator"]];
      case "Table": {
        const cols = (p.columns ?? []).filter(isEl).map((c) => c.props.label);
        return [["Table", cols, p.rows ?? []]];
      }
      case "BarChart": case "LineChart": case "AreaChart": {
        const kind = n.typeName === "BarChart" ? (p.variant === "stacked" ? "stacked" : "bar") : n.typeName === "AreaChart" ? "area" : "line";
        if (n.typeName === "LineChart" && p.variant && p.variant !== "natural") drop("LineChart", "variant", p.variant);
        const series = (p.series ?? []).filter(isEl).map((s) => [s.props.category, s.props.values]);
        return [tuple("Chart", kind, p.labels ?? [], series, null, null, null, p.xLabel ?? null, p.yLabel ?? null)];
      }
      case "PieChart": {
        const sl = (p.slices ?? []).filter(isEl);
        return [["Chart", p.variant === "donut" ? "donut" : "pie", sl.map((s) => s.props.category), [sl.map((s) => s.props.value)]]];
      }
      case "Form": {
        const fields = (p.fields ?? []).filter(isEl).map(field);
        const btns = (p.buttons?.props?.buttons ?? []).filter(isEl);
        if (!btns.length) {
          // A form with no buttons is a set of standalone controls (Netra adds a Continue button to forms otherwise).
          return (p.fields ?? []).filter(isEl).map((fc) => {
            const ip = fc.props.input?.props ?? {}, t = fc.props.input?.typeName, named = { name: ip.name };
            if (Array.isArray(ip.rules) && ip.rules.length) named.rules = ip.rules;
            if (t === "Select") return ["Select", fc.props.label, options(ip.items), null, ip.placeholder ?? null, named];
            if (t === "TextArea") return ["Textarea", fc.props.label, ip.placeholder ?? null, ip.rows ?? null, named];
            return ["Input", fc.props.label, ip.placeholder ?? null, null, null, null, ip.type && ip.type !== "text" ? ip.type : null, named];
          });
        }
        const submitBtn = btns.find((b) => String(b.props.action ?? "").startsWith("submit:")) ?? btns[0];
        const others = btns.filter((b) => b !== submitBtn).map((b) => tuple(b.props.label, b.props.action ?? null, b.props.variant ?? null));
        const submit = { label: submitBtn.props.label, ask: submitBtn.props.action ?? submitBtn.props.label };
        if (submitBtn.props.variant && submitBtn.props.variant !== "primary") drop("Button", "variant", submitBtn.props.variant);
        drop("Form", "name", p.name);
        return [tuple("Form", fields, submit, null, null, null, others.length ? others : null)];
      }
      case "Buttons": {
        drop("Buttons", "direction", p.direction === "column" ? "column" : null);
        return [["Row", ...(p.buttons ?? []).filter(isEl).map(button)]];
      }
      case "Button": return [button(n)];
      case "Tabs": return [["Tabs", (p.items ?? []).filter(isEl).map((t) => [t.props.trigger, ...kids(t.props.content)])]];
      case "Accordion": return [["Accordion", (p.items ?? []).filter(isEl).map((a) => {
        const content = (Array.isArray(a.props.content) ? a.props.content : [a.props.content]).filter(isEl);
        return content.every((c) => c.typeName === "TextContent") ? [a.props.trigger, texts(content)] : { title: a.props.trigger, children: kids(content) };
      })]];
      case "SwitchGroup": {
        drop("SwitchGroup", "variant", p.variant);
        return (p.items ?? []).filter(isEl).map((s) => {
          const q = s.props;
          drop("SwitchItem", "value", q.value); drop("SwitchItem", "disabled", q.disabled);
          const on = q.checked ?? q.defaultChecked ?? false;
          return tuple("Switch", q.label, q.description ?? null, on, q.name ? { name: q.name } : null);
        });
      }
      case "TagBlock": return [["Row", ...(p.tags ?? []).map((t) => ["Badge", String(t)])]];
      case "Tag": drop("Tag", "size", p.size); return [tuple("Badge", p.text, TONE[p.variant] ?? null, null, p.icon ?? null)];
      case "MarkDownRenderer": {
        drop("MarkDownRenderer", "variant", p.variant);
        const out = [];
        for (const block of String(p.textMarkdown ?? "").split(/\n\s*\n/)) {
          const lines = block.split("\n").filter((l) => l.trim());
          if (lines.length && lines.every((l) => /^\s*[-*]\s+/.test(l))) out.push(["List", lines.map((l) => l.replace(/^\s*[-*]\s+/, ""))]);
          else if (lines.length) out.push(["Text", lines.join(" ")]);
        }
        return out;
      }
      case "ImageGallery": return [["Carousel", ...(p.images ?? []).map((im) => tuple("Image", im.src, im.alt ?? "", im.details ?? null))]];
      case "RadioGroup": {
        const label = labelHint ?? humanize(p.name);
        const opts = options(p.items);
        const def = (p.items ?? []).filter(isEl).find((it) => it.props.value === p.defaultValue);
        const named = { name: p.name };
        if (Array.isArray(p.rules) && p.rules.length) named.rules = p.rules;
        return [["RadioGroup", label, opts, def ? def.props.label : p.defaultValue ?? null, named]];
      }
      default:
        drop(n.typeName, "*", "unmapped component");
        return [];
    }
  };

  const out = node(root);
  return { spec: out.length === 1 ? out[0] : ["Stack", ...out], dropped };
}
