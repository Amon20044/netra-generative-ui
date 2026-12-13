import test from "node:test";
import assert from "node:assert/strict";
import { compileExpr, rng, gaussian, noise3, fbm, catmullRom, sampleCurve, gradientDescent, pendulumStep, projectile, ramp } from "../src/three/math.js";

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} !~ ${b}`);

test("expression evaluator: precedence, functions, constants, variables, no eval", () => {
  const f = (s, scope) => compileExpr(s)(scope);
  close(f("1+2*3"), 7); close(f("(1+2)*3"), 9); close(f("2^3^2"), 512); close(f("-2^2"), -4); close(f("10/4"), 2.5); close(f("7%4"), 3);
  close(f("sin(pi/2)+cos(0)"), 2); close(f("sqrt(x^2+y^2)", { x: 3, y: 4 }), 5); close(f("max(1,min(5,3))"), 3);
  close(f("sigmoid(0)"), 0.5); close(f("gauss(0,1)"), 1); close(f("clamp(9,0,5)"), 5); close(f("a*2", { a: 4 }), 8); close(f("undefinedVar+1"), 1);
  close(f("1/0"), 0, 1e9); assert.equal(f("1/0"), 0, "non-finite results become 0");
  close(f("exp(x)*sin(2*pi*t)", { x: 0, t: 0.25 }), 1);
  for (const bad of ["alert(1)", "x;y", "1+", "((", "sin(", "", "a".repeat(200), "process.exit()", "1 2", "x=1", "foo(1)"]) assert.equal(compileExpr(bad), null, bad);
  for (const n of ["toString", "constructor", "__proto__", "hasOwnProperty"]) assert.equal(compileExpr(n)({}), 0, `${n} is just an unset variable, never a prototype lookup`);
  assert.equal(compileExpr("(".repeat(60) + "1" + ")".repeat(60)), null, "nesting is bounded");
});

test("seeded randomness and noise are deterministic and well-behaved", () => {
  const a = rng(42), b = rng(42), c = rng(43);
  const xs = Array.from({ length: 5 }, () => a()), ys = Array.from({ length: 5 }, () => b()), zs = Array.from({ length: 5 }, () => c());
  assert.deepEqual(xs, ys); assert.notDeepEqual(xs, zs);
  assert.ok(xs.every((v) => v >= 0 && v < 1));
  const r = rng(7); const g = Array.from({ length: 4000 }, () => gaussian(r)); const mean = g.reduce((s, v) => s + v, 0) / g.length; const sd = Math.sqrt(g.reduce((s, v) => s + (v - mean) ** 2, 0) / g.length);
  assert.ok(Math.abs(mean) < 0.08 && Math.abs(sd - 1) < 0.08, `gaussian mean ${mean} sd ${sd}`);
  assert.equal(noise3(1.3, 2.7, 0.4, 5), noise3(1.3, 2.7, 0.4, 5));
  assert.notEqual(noise3(1.3, 2.7, 0.4, 5), noise3(1.3, 2.7, 0.4, 6));
  for (let i = 0; i < 400; i++) { const n = noise3(i * 0.37, i * 0.11, i * 0.73, 3); assert.ok(n >= -1 && n <= 1); const q = fbm(i * 0.2, i * 0.3, 0, 1, 4); assert.ok(q >= -1 && q <= 1); }
  assert.ok(Math.abs(noise3(0.5, 0.5, 0.5, 1) - noise3(0.5001, 0.5, 0.5, 1)) < 0.01, "continuous");
});

test("Catmull-Rom passes through its control points; curves sample evenly", () => {
  const pts = [[0, 0, 0], [1, 2, 0], [3, 1, 1], [4, 4, 2]];
  [0, 1 / 3, 2 / 3, 1].forEach((u, i) => pts[i].forEach((v, d) => close(catmullRom(pts, u)[d], v)));
  assert.equal(sampleCurve(pts, 17).length, 17);
  const loop = [[1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0]];
  catmullRom(loop, 0, true).forEach((v, d) => close(v, loop[0][d]));
  assert.deepEqual(catmullRom([[2, 3, 4]], 0.5), [2, 3, 4]);
});

test("gradient descent reaches the minimum; pendulum conserves energy; projectile matches the textbook", () => {
  const bowl = (x, y) => (x - 1) ** 2 + (y + 2) ** 2;
  const path = gradientDescent(bowl, [4, 3], 0.2, 200);
  const end = path[path.length - 1]; close(end[0], 1, 1e-2); close(end[1], -2, 1e-2);
  assert.ok(path.length > 5 && path.length <= 401);
  assert.ok(gradientDescent(bowl, [4, 3], 5, 30).every((p) => Math.abs(p[0]) <= 50), "a too-large learning rate stays bounded");
  let th = 0.6, om = 0; const E = (t, o) => 0.5 * o * o + 9.81 * (1 - Math.cos(t)) / 2;
  const e0 = E(th, om); for (let i = 0; i < 2000; i++) [th, om] = pendulumStep(th, om, 2, 9.81, 0, 0.005);
  close(E(th, om), e0, 1e-4);
  let t2 = 0.6, o2 = 0; for (let i = 0; i < 4000; i++) [t2, o2] = pendulumStep(t2, o2, 2, 9.81, 0.6, 0.005);
  assert.ok(Math.abs(t2) < 0.05, "damping settles it");
  const p = projectile(45, 10, 9.81);
  close(p.range, (100 * Math.sin(Math.PI / 2)) / 9.81, 1e-6); close(p.apex, (100 * 0.5) / (2 * 9.81), 1e-6); close(p.flight, (2 * 10 * Math.SQRT1_2) / 9.81, 1e-6);
  close(p.pts[p.pts.length - 1][1], 0, 1e-6);
});

test("colour ramps are in range and end where they should", () => {
  for (const n of ["viridis", "heat", "cool", "nope"]) for (const t of [-1, 0, 0.3, 1, 2]) ramp(t, n).forEach((v) => assert.ok(v >= 0 && v <= 1));
  assert.deepEqual(ramp(0, "viridis"), [0.267, 0.005, 0.329]);
});
