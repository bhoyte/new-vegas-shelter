// detect.ts against values measured in game (wiki/detection-formula.md). Every case here was read from a real run.
import { test } from "node:test";
import assert from "node:assert/strict";
import { detect, radius, offFacing, explain, type Inputs } from "../src/detect.ts";

const settler: Inputs = { dist: 0, los: true, inCone: true, light: 100, perception: 5, exterior: true };
const night = 82.353;

test("detect: sight ladder at noon and midnight (bench battery 2, site 1)", () => {
  for (const [d, v] of [[500, 98], [1000, 70], [2000, 24]] as const) assert.equal(detect({ ...settler, dist: d }).value, v, `noon ${d}`);
  for (const [d, v] of [[1000, 54], [2000, 15]] as const) assert.equal(detect({ ...settler, dist: d, light: night }).value, v, `midnight ${d}`);
  assert.equal(detect({ ...settler, dist: 1000 }).state, "seen");
});

test("detect: behind the observer only Perception counts (view cone, notice radius)", () => {
  const behind = { ...settler, inCone: false };
  assert.equal(detect({ ...behind, dist: 1001 }).value, -19);
  assert.equal(detect({ ...behind, dist: 1110 }).state, "noticed");                // trooper fought 3/3
  assert.equal(detect({ ...behind, dist: 1150 }).value, -20);                       // stayed calm 3/3
  assert.equal(detect({ ...behind, dist: 1150 }).state, "unaware");
  assert.equal(detect({ ...behind, dist: 1500, perception: 8 }).value, -16);       // Perception 8 noticed at 1500
  assert.equal(radius({ ...behind, dist: 0 }, "noticed"), 1127);
  assert.equal(radius({ ...behind, dist: 0, perception: 8 }, "noticed"), 1816);
});

test("detect: sneaking subtracts a constant, never the sight term (sneak-formula run, 12/12)", () => {
  const s = { ...settler, light: night, targetSneaking: true, targetSneak: 16, targetLevel: 1, observerLevel: 1 };
  assert.equal(detect({ ...s, dist: 500 }).value, 50);
  assert.equal(detect({ ...s, dist: 1000 }).value, 26);
});

test("detect: a crouched ganger behind a trooper, and the in-combat multiplier (sn runs)", () => {
  const g: Inputs = { ...settler, dist: 1001, inCone: false, targetSneaking: true, targetSneak: 14, targetLevel: 3, observerLevel: 5 };
  assert.equal(detect(g).value, -31);
  assert.equal(detect(g).state, "unaware");
  assert.equal(detect({ ...g, observerInCombat: true }).value, -27);
});

test("detect: an invisible target loses the sight term (player with Invisibility 1 at 400)", () => {
  assert.equal(detect({ ...settler, dist: 400, targetInvisible: true }).value, -13);
  assert.equal(detect({ ...settler, dist: 400 }).state, "seen");
});

test("detect: indoors halves the range", () => {
  assert.equal(radius({ ...settler, inCone: false, exterior: false }, "noticed"), 563);
});

test("detect: heading geometry (0 = +y, clockwise) and the explanation text", () => {
  assert.equal(Math.round(offFacing({ x: 0, y: 0, heading: 0 }, { x: 0, y: -100 })), -180);
  assert.equal(Math.round(offFacing({ x: 0, y: 0, heading: 90 }, { x: 100, y: 0 })), 0);
  const text = explain({ inputs: { ...settler, dist: 1001, inCone: false }, facing: 180, engine: -19, names: { observer: "NCR Trooper", target: "Powder Ganger" }, unknown: [] });
  assert.match(text, /NCR Trooper -> Powder Ganger: NOTICED \(formula -19, engine -19\)/);
  assert.match(text, /Noticed out to 1127/);
});

test("detect: an observer in combat with someone else is busy (Perception x0.8): 2026-12-03 awareness run", () => {
  // NCR trooper (Perception 5, level 5) fighting one ganger; a crouched ganger 900 behind it read -33 in the engine.
  const g: Inputs = { ...settler, dist: 900, inCone: false, los: false, targetSneaking: true, targetSneak: 14, targetLevel: 3, observerLevel: 5, observerInCombat: true };
  assert.equal(detect({ ...g, observerBusy: true }).value, -33);
});
