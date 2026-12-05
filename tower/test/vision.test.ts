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
  assert.equal(placeKey("Mojave Wasteland", false, { x: -72517, y: -4911, z: 0 }, 21.5), "place:Mojave Wasteland@-18,-2:night");
  assert.equal(placeKey("Mojave Wasteland", false, { x: -72517, y: -4911, z: 0 }, 9), "place:Mojave Wasteland@-18,-2:day");
  assert.equal(placeKey("Prospector Saloon", true, { x: 10, y: 10, z: 0 }), "place:Prospector Saloon");
});

test("vision: spend at GPT-6 Luna prices", () => {
  assert.equal(spend(1_000_000, 0), 0.1);
  assert.equal(spend(1500, 100), 0.0002);
});

test("vision: projection into the frame (camera at the origin looking north, level, 75 degrees wide)", async () => {
  const { project, actorBox } = await import("../src/vision.ts");
  const c = { pos: { x: 0, y: 0, z: 0 }, heading: 0, pitch: 0, fov: 75 };
  const mid = project(c, { x: 0, y: 1000, z: 0 })!;
  assert.equal(mid.sx, 0.5); assert.equal(mid.sy, 0.5);
  assert.ok(project(c, { x: 300, y: 1000, z: 0 })!.sx > 0.5, "east of the view line is right of the middle");
  assert.ok(project(c, { x: 0, y: 1000, z: 100 })!.sy < 0.5, "higher is nearer the top");
  assert.equal(project(c, { x: 0, y: -1000, z: 0 }), null, "behind the camera");
  const east = project({ ...c, heading: 90 }, { x: 1000, y: 0, z: 0 })!;
  assert.ok(Math.abs(east.sx - 0.5) < 1e-9);
  const down = project({ ...c, pitch: 20 }, { x: 0, y: 1000, z: -364 })!; // 20 degrees below the horizon
  assert.ok(Math.abs(down.sy - 0.5) < 0.01);
  const b = actorBox(c, { x: 0, y: 1000, z: -64 })!;
  assert.ok(b.x < 0.5 && b.x + b.w > 0.5 && b.y < 0.5 && b.y + b.h > 0.5, "the box holds the actor's middle");
  assert.equal(actorBox(c, { x: 5000, y: 1000, z: 0 }), null, "off the side of the frame");
});
