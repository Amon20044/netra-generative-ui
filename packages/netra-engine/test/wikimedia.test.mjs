import test from "node:test";
import assert from "node:assert/strict";
import { wikimediaEnterpriseSearch, wikimediaTokenProvider, infoboxFacts, sectionText } from "../dist/server/index.js";

const search = { query: { pages: { 1: { index: 1, title: "Falcon 9", fullurl: "https://en.wikipedia.org/wiki/Falcon_9", extract: "A two-stage rocket." }, 2: { index: 2, title: "Merlin (rocket engine)", fullurl: "https://en.wikipedia.org/wiki/Merlin", extract: "An engine." } } } };
const structured = [{ name: "Falcon 9", url: "https://en.wikipedia.org/wiki/Falcon_9", abstract: "Falcon 9 is a partially reusable, two-stage-to-orbit launch vehicle.",
  infoboxes: [{ type: "infobox", has_parts: [{ type: "section", has_parts: [{ type: "field", name: "Height", value: "70 m" }, { type: "field", name: "Stages", value: "2" }, { type: "field", name: "Diameter", value: "3.7 m" }] }] }],
  sections: [{ name: "Design", has_parts: [{ type: "paragraph", value: "The first stage has nine Merlin engines." }, { type: "paragraph", value: "Landing legs deploy for landing." }] }, { name: "Launch history", has_parts: [{ type: "paragraph", value: "Many launches." }] }],
  license: [{ name: "CC BY-SA 4.0" }] }];
const fakeFetch = (enterpriseStatus = 200) => async (url, init) => {
  if (String(url).includes("wikipedia.org/w/api.php")) return new Response(JSON.stringify(search), { status: 200 });
  if (String(url).includes("structured-contents")) { assert.match(init.headers.authorization, /^Bearer /); return new Response(JSON.stringify(structured), { status: enterpriseStatus }); }
  throw new Error("unexpected " + url);
};

test("enterprise research: abstract, infobox facts and the how-it-works sections, with the source and licence", async () => {
  const r = await wikimediaEnterpriseSearch({ token: "t", fetch: fakeFetch(), depth: 1 })("falcon 9");
  assert.equal(r[0].title, "Falcon 9");
  assert.match(r[0].content, /two-stage-to-orbit/);
  assert.match(r[0].content, /Facts \(infobox\): Height: 70 m; Stages: 2; Diameter: 3\.7 m/);
  assert.match(r[0].content, /Design: The first stage has nine Merlin engines/);
  assert.doesNotMatch(r[0].content, /Many launches/, "only the sections that explain how it works");
  assert.match(r[0].content, /Source: https:\/\/en\.wikipedia\.org\/wiki\/Falcon_9 \(Wikipedia, CC BY-SA 4\.0\)/);
  assert.equal(r[1].title, "Merlin (rocket engine)", "the rest of the free results follow");
});

test("enterprise research: no token, or a rejected token, quietly falls back to the free search", async () => {
  const none = await wikimediaEnterpriseSearch({ fetch: fakeFetch() })("falcon 9");
  assert.equal(none[0].content, "A two-stage rocket.");
  const expired = await wikimediaEnterpriseSearch({ token: "old", fetch: fakeFetch(401) })("falcon 9");
  assert.equal(expired[0].content, "A two-stage rocket.");
});

test("token provider: uses a fresh token, refreshes an expiring one with the refresh token, logs in only as a last resort", async () => {
  const jwt = (secs) => `h.${btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + secs })).replace(/=+$/, "")}.s`;
  const fresh = jwt(3600), calls = [];
  const f = async (url, init) => { calls.push(String(url).split("/v1/")[1]); const body = JSON.parse(init.body); return new Response(JSON.stringify(String(url).endsWith("token-refresh") ? (body.refresh_token === "good" ? { access_token: "renewed" } : {}) : { access_token: "logged-in", refresh_token: "good" }), { status: 200 }); };
  assert.equal(await wikimediaTokenProvider({ accessToken: fresh, fetch: f })(), fresh);
  assert.equal(await wikimediaTokenProvider({ accessToken: jwt(30), refreshToken: "good", username: "u", fetch: f })(), "renewed");
  assert.equal(await wikimediaTokenProvider({ accessToken: jwt(30), refreshToken: "bad", username: "u", password: "p", fetch: f })(), "logged-in");
  assert.deepEqual(calls, ["token-refresh", "token-refresh", "login"]);
  assert.equal(await wikimediaTokenProvider({ accessToken: jwt(30), fetch: f })(), null, "expired with nothing to renew it: null (free search)");
});

test("infobox and section helpers are bounded", () => {
  assert.equal(infoboxFacts([{ has_parts: Array.from({ length: 100 }, (_, i) => ({ name: `f${i}`, value: "v" })) }]).length, 40);
  assert.ok(sectionText([{ name: "Design", has_parts: [{ type: "paragraph", value: "x".repeat(5000) }] }], 300).length <= 300);
});

const jwtAt = (nowMs, secs) => `h.${btoa(JSON.stringify({ exp: Math.floor(nowMs / 1000) + secs })).replace(/=+$/, "")}.s`;
const memoryStore = () => { let v = null; return { get: async () => v && structuredClone(v), set: async (x) => { v = structuredClone(x); }, peek: () => v }; };

test("token provider: a password alone keeps research alive (login, then daily refresh), shared through the store", async () => {
  let clock = Date.parse("2026-11-18T00:00:00Z"), calls = [];
  const f = async (url, init) => {
    const path = String(url).split("/v1/")[1], body = JSON.parse(init.body); calls.push(path);
    if (path === "login") return new Response(JSON.stringify(body.password === "pw" ? { access_token: jwtAt(clock, 86400), refresh_token: "rt-1", expires_in: 86400 } : { message: "bad" }), { status: body.password === "pw" ? 200 : 401 });
    return new Response(JSON.stringify(body.refresh_token === "rt-1" ? { access_token: jwtAt(clock, 86400), expires_in: 86400 } : {}), { status: body.refresh_token === "rt-1" ? 200 : 400 });
  };
  const store = memoryStore();
  const a = wikimediaTokenProvider({ accessToken: jwtAt(clock, -10), username: "u", password: "pw", store, fetch: f, now: () => clock });
  assert.ok(await a(), "logs in when the configured token has expired");
  assert.deepEqual(calls, ["login"]);
  assert.equal(store.peek().refreshToken, "rt-1", "the refresh token is kept");
  assert.equal(a.status().renews, "refresh");
  assert.equal(a.status().source, "wikimedia-enterprise");
  // a second process (another isolate) reads the store and does not log in again
  const b = wikimediaTokenProvider({ accessToken: jwtAt(clock, -10), username: "u", password: "pw", store, fetch: f, now: () => clock });
  assert.ok(await b());
  assert.deepEqual(calls, ["login"], "one login for everyone");
  // a day later: refresh, not login
  clock += 86400_000;
  assert.ok(await b());
  assert.deepEqual(calls, ["login", "token-refresh"]);
  // concurrent callers share one renewal
  clock += 86400_000;
  await Promise.all([b(), b(), b()]);
  assert.deepEqual(calls, ["login", "token-refresh", "token-refresh"]);
});

test("token provider: failures back off (a wrong password cannot hammer the login), and status never holds a token", async () => {
  let clock = Date.parse("2026-11-18T00:00:00Z"), calls = 0;
  const f = async () => { calls++; return new Response("{}", { status: 401 }); };
  const p = wikimediaTokenProvider({ accessToken: jwtAt(clock, -10), username: "u", password: "wrong", fetch: f, now: () => clock });
  assert.equal(await p(), null);
  assert.equal(await p(), null);
  assert.equal(calls, 1, "blocked after the first failure");
  const st = p.status();
  assert.equal(st.lastError, "login-401");
  assert.ok(st.blockedUntil > clock);
  assert.doesNotMatch(JSON.stringify(st), /wrong|h\.ey/, "no secrets in the status");
  clock += 11 * 60_000;
  await p();
  assert.equal(calls, 2, "tries again after 10 minutes");
  clock += 11 * 60_000;
  await p();
  assert.equal(calls, 2, "then waits longer (20 minutes)");
  const none = wikimediaTokenProvider({ accessToken: jwtAt(clock, -10), fetch: f, now: () => clock });
  assert.equal(await none(), null);
  assert.equal(none.status().lastError, "no-username");
  assert.equal(none.status().renews, "none");
  assert.equal(calls, 2, "nothing to try: no network call");
});

test("token provider: a newly configured refresh token wins over an older stored one; a non-JWT token uses expires_in", async () => {
  const clock = Date.parse("2026-11-18T00:00:00Z"), used = [];
  const f = async (url, init) => { const body = JSON.parse(init.body); used.push(body.refresh_token); return new Response(JSON.stringify({ access_token: "opaque-token", expires_in: 3600 }), { status: 200 }); };
  const store = memoryStore();
  await store.set({ refreshToken: "old-stored", seed: "old-config" });
  const p = wikimediaTokenProvider({ refreshToken: "brand-new-refresh", username: "u", store, fetch: f, now: () => clock });
  assert.equal(await p(), "opaque-token");
  assert.deepEqual(used, ["brand-new-refresh"]);
  assert.equal(await p(), "opaque-token");
  assert.equal(used.length, 1, "an opaque token is reused until its expires_in");
  assert.ok(p.status().expiresInSec > 3500);
});

test("enterprise research: a rejected token is dropped, renewed once, and the read retried", async () => {
  let renewals = 0;
  const source = Object.assign(async () => (renewals ? "good" : "revoked"), { invalidate: (t) => { if (t === "revoked") renewals++; }, status: () => ({}) });
  const f = async (url, init) => {
    if (String(url).includes("wikipedia.org/w/api.php")) return new Response(JSON.stringify(search), { status: 200 });
    return new Response(JSON.stringify(structured), { status: init.headers.authorization === "Bearer good" ? 200 : 401 });
  };
  const r = await wikimediaEnterpriseSearch({ token: source, fetch: f, depth: 1 })("falcon 9");
  assert.match(r[0].content, /Facts \(infobox\)/);
  assert.equal(renewals, 1);
});

test("enterprise reading follows the question: an event section (a demo, a launch) is read when the question is about it", async () => {
  const { sectionText } = await import("../dist/server/index.js");
  const sections = [
    { name: "Design", has_parts: [{ type: "paragraph", value: "A wedge-shaped coupe with butterfly doors." }] },
    { name: "Reveal", has_parts: [{ type: "paragraph", value: "Tickets were sold out." }, { type: "paragraph", value: "In the demo the car drove up an inverted ramp, then cold-gas thrusters rolled it upright." }] },
    { name: "Sales", has_parts: [{ type: "paragraph", value: "Reservations cost $50,000." }] },
  ];
  const howItWorks = sectionText(sections, 2000);
  assert.match(howItWorks, /^Design:/); assert.doesNotMatch(howItWorks, /Reveal/, "without a question: how-it-works sections only");
  const asked = sectionText(sections, 2000, ["ramp", "demo", "thrusters"]);
  assert.match(asked, /^Reveal: In the demo the car drove up an inverted ramp/, "the answering paragraph first, not the section's opening line: " + asked);
  assert.doesNotMatch(asked, /Tickets|Reservations/);
});

test("free research reads the article in full: the paragraphs with the question's rare words, under their sections", async () => {
  const { answeringParagraphs, wikimediaEnterpriseSearch } = await import("../dist/server/index.js");
  const text = ["Intro line long enough to count as a paragraph about the Tesla Roadster car here.", "== History ==", "In 2011 the Tesla Roadster production of the original car ended and a new version was discussed widely.", "In 2018 the Tesla Roadster got a SpaceX option package with cold gas thrusters fed by a pressure vessel.", "== Reveal ==", "At the October 2026 Tesla Roadster demo the car drove up an inverted ramp, hung upside down and landed.", "== References ==", "Tesla Roadster ramp demo thrusters reference that must never be used as content at all."].join("\n");
  const out = answeringParagraphs(text, ["tesla", "roadster", "ramp", "demo", "thrusters"]);
  assert.match(out, /^History: In 2018[\s\S]*\nReveal: At the October 2026/, out);
  assert.doesNotMatch(out, /In 2011|reference that must never/, "the name alone does not pick a paragraph; references are skipped");
  // no Enterprise token: the free path still reads the top article in full
  const calls = [];
  const f = async (url) => {
    calls.push(String(url));
    if (String(url).includes("generator=search")) return new Response(JSON.stringify({ query: { pages: { 1: { index: 1, title: "Tesla Roadster (second generation)", fullurl: "https://en.wikipedia.org/wiki/Tesla_Roadster_(second_generation)", extract: "An upcoming sports car." } } } }), { status: 200 });
    return new Response(JSON.stringify({ query: { pages: { 1: { extract: text } } } }), { status: 200 });
  };
  const r = await wikimediaEnterpriseSearch({ fetch: f, depth: 1 })("Tesla Roadster ramp demo");
  assert.match(r[0].content, /Reveal: At the October 2026 Tesla Roadster demo/);
  assert.ok(calls.some((u) => /explaintext=1/.test(u) && !/exintro/.test(u)), "the full article was read");
});
