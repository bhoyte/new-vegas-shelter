// vision.ts: the pure parts (in view, place keys, spend).
import { test } from "node:test";
import assert from "node:assert/strict";
import { inView, placeKey, spend } from "../src/vision.ts";

test("vision: in the camera's view (heading 0 = north, field 60 degrees)", () => {
  const cam = { x: 0, y: 0, z: 0 };
  assert.equal(inView(cam, 0, { x: 0, y: 1000, z: 0 }, 60, 4000).yes, true);
  assert.equal(inView(cam, 0, { x: 500, y: 1000, z: 0 }, 60, 4000).yes, true);   // 27 degrees right
  assert.equal(inView(cam, 0, { x: 1000, y: 1000, z: 0 }, 60, 4000).yes, false); // 45 degrees right
  assert.equal(inView(cam, 0, { x: 0, y: -1000, z: 0 }, 60, 4000).yes, false);    // behind
  assert.equal(inView(cam, 350, { x: 0, y: 1000, z: 0 }, 60, 4000).off, 10);
  assert.equal(inView(cam, 0, { x: 0, y: 5000, z: 0 }, 60, 4000).yes, false);     // too far
});

test("vision: places keyed by grid cell outside, by name inside", () => {
  assert.equal(placeKey("Mojave Wasteland", false, { x: -72517, y: -4911, z: 0 }), "place:Mojave Wasteland@-18,-2");
  assert.equal(placeKey("Prospector Saloon", true, { x: 10, y: 10, z: 0 }), "place:Prospector Saloon");
});

test("vision: spend at GPT-6 Luna prices", () => {
  assert.equal(spend(1_000_000, 0), 0.1);
  assert.equal(spend(1500, 100), 0.0002);
});
