// perception-log.ts: turning awareness reads into a history (pure diff, confirmation, lines, the file).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { diff, bearing, line, PerceptionLog, type Memory } from "../src/perception-log.ts";
import type { Awareness, AwareActor } from "../src/awareness.ts";

const actor = (ref: string, name: string, x: number, y: number): AwareActor => ({
  ref, name, readAt: 0, x, y, z: 0, heading: 0, perception: 5, level: 1, sneak: 0, sneaking: false, inCombat: false, dead: false,
  light: 100, exterior: true, invisible: false, moving: false, running: false, combatTarget: null, noticeReach: 1127, sightReach: 2697,
});
const read = (at: string, engine: number, gx = 0, gy = 1000): Awareness => ({
  at, cone: 190, mismatches: 0,
  actors: [actor("A", "Trooper", 0, 0), actor("B", "Ganger", gx, gy)],
  pairs: [{ from: "A", to: "B", dist: Math.hypot(gx, gy), los: true, inCone: true, formula: engine, engine, state: "seen", agree: true }],
});

test("perception log: baseline, confirmed changes only, last-seen spot kept", () => {
  const mem: Memory = new Map();
  assert.deepEqual(diff(mem, read("t0", -30)), [], "unaware baseline is not news");
  assert.deepEqual(diff(mem, read("t1", 50)), [], "one read is not enough");
  const saw = diff(mem, read("t2", 50, 300, 1000));
  assert.equal(saw.length, 1); assert.equal(saw[0]!.kind, "saw"); assert.equal(saw[0]!.bearing, "north");
  assert.deepEqual(diff(mem, read("t3", -30, 900, -900)), [], "flicker: one read of lost");
  assert.deepEqual(diff(mem, read("t4", 50, 300, 1000)), [], "back to seen: no event");
  diff(mem, read("t5", -10, 2000, 0));
  const lost = diff(mem, read("t6", -10, 2000, 0));
  assert.equal(lost[0]!.kind, "lost_sight");
  assert.equal(lost[0]!.pos.x, 300, "the last place it was seen, not where it is now");
  diff(mem, read("t7", -30)); const gone = diff(mem, read("t8", -30))[0]!;
  assert.equal(gone.kind, "lost_track"); assert.equal(gone.pos.x, 2000, "where it was last sensed, not where it is now");
  assert.match(line(gone), /lost track of Ganger \[B\]; last sensed 2000 away to the east/);
  diff(mem, read("t9", -10)); assert.equal(diff(mem, read("t10", -10))[0]!.kind, "noticed");
});

test("perception log: a first read that already sees is news; bearing and lines", () => {
  const e = diff(new Map(), read("2026-12-04T13:00:00Z", 70, -700, -700));
  assert.equal(e[0]!.kind, "saw"); assert.equal(e[0]!.bearing, "south-west");
  e[0]!.what = { weapon: "Varmint Rifle", weaponOut: true, sneaking: true, outfit: "Leather Armor" };
  assert.match(line(e[0]!), /saw Ganger \[B\] 990 away to the south-west: crouched, Varmint Rifle drawn, wearing Leather Armor/);
  assert.equal(bearing({ x: 0, y: 0 }, { x: 100, y: 0 }), "east");
});

test("perception log: appends to disk and reloads per observer", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "plog-"));
  const log = new PerceptionLog(dir);
  log.add(diff(new Map(), read("2026-12-04T13:00:00Z", 70)));
  const again = new PerceptionLog(dir);
  assert.equal(again.of("a").length, 1);
  assert.equal(again.of("B").length, 0);
});
