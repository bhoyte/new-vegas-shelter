// hearing.ts: the pure parts (who hears, how an actor turns).
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_HEARING, hears, headingTo, turnBy, turnSteps, compass } from "../src/hearing.ts";

test("hearing: headings follow the game (0 = north = +y, clockwise)", () => {
  assert.equal(headingTo({ x: 0, y: 0, z: 0 }, { x: 0, y: 100, z: 0 }), 0);
  assert.equal(headingTo({ x: 0, y: 0, z: 0 }, { x: 100, y: 0, z: 0 }), 90);
  assert.equal(headingTo({ x: 0, y: 0, z: 0 }, { x: 0, y: -100, z: 0 }), 180);
  assert.equal(compass(225), "south-west");
});

test("hearing: shortest turn, in steps of at most 30 degrees, ending on target", () => {
  assert.equal(turnBy(350, 10), 20);
  assert.equal(turnBy(10, 350), -20);
  assert.equal(turnBy(0, 180), 180);
  const s = turnSteps(0, 180);
  assert.equal(s.length, 6); assert.equal(s[5], 180);
  const w = turnSteps(350, 20);
  assert.deepEqual(w.map((x) => Math.round(x)), [20]);
  const back = turnSteps(20, 300);
  assert.equal(back.length, 3); assert.equal(Math.round(back[2]!), 300);
});

test("hearing: radius, halved indoors", () => {
  const s = { ...DEFAULT_HEARING };
  assert.equal(hears(s, { x: 4999, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }).yes, true);
  assert.equal(hears(s, { x: 5001, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }).yes, false);
  assert.equal(hears(s, { x: 3000, y: 0, z: 0, interior: true }, { x: 0, y: 0, z: 0 }).yes, false);
});
