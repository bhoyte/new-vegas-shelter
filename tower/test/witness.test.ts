// witness.ts and the witness lines of perception-log.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_WITNESS, inEarshot, rayBlocked, Witness } from "../src/witness.ts";
import { line, type LogEntry } from "../src/perception-log.ts";

test("witness: earshot radius, halved indoors, and scaled by wall occlusion", () => {
  const s = { ...DEFAULT_WITNESS }, o = { x: 0, y: 0, z: 0 };
  assert.equal(inEarshot(s, { x: 4999, y: 0, z: 0 }, o).yes, true);
  assert.equal(inEarshot(s, { x: 5001, y: 0, z: 0 }, o).yes, false);
  assert.equal(inEarshot(s, { x: 3000, y: 0, z: 0, interior: true }, o).yes, false);
  assert.equal(inEarshot(s, { x: 700, y: 0, z: 0 }, o, s.doorRadius).yes, true);
  assert.equal(inEarshot(s, { x: 4000, y: 0, z: 0, occluded: true }, o).yes, false); // 5000 * 0.65 = 3250
  assert.equal(inEarshot(s, { x: 3000, y: 0, z: 0, occluded: true }, o).yes, true);
  assert.equal(rayBlocked(0.001, 500), false);
  assert.equal(rayBlocked(20, 500), false); // endpoint body
  assert.equal(rayBlocked(220, 500), true); // solid wall in between
});

test("witness: lines read as memories (including hits, friendly fire, speech, corpses, muffled occlusion)", () => {
  const base: LogEntry = { at: "2026-12-05T16:00:00Z", observer: "FF000001", observerName: "Goodsprings Settler", target: "FF000002",
    targetName: "NCR Trooper", kind: "heard_shot", dist: 1200, bearing: "north", pos: { x: 0, y: 0, z: 0 }, what: { weapon: "Service Rifle" } };
  assert.match(line(base, true), /Goodsprings Settler: heard NCR Trooper \[FF000002\] fire a Service Rifle 1200 away to the north$/);
  assert.match(line({ ...base, what: { weapon: "Service Rifle", occluded: true } }, false), /1200 away to the north \(muffled behind cover\)$/);
  assert.match(line({ ...base, kind: "saw_death", targetName: "Powder Ganger", what: { killer: "NCR Trooper" } }), /saw Powder Ganger \[FF000002\] die 1200 away to the north, killed by NCR Trooper$/);
  assert.match(line({ ...base, kind: "heard_door", targetName: "Gate", dist: 300, what: { door: "opened" } }), /heard Gate opened 300 away to the north$/);
  assert.match(line({ ...base, kind: "heard_speech", dist: 250, what: { text: "Keep your head down!" } }), /heard NCR Trooper \[FF000002\] say "Keep your head down!" \(250 away to the north\)$/);
  assert.match(line({ ...base, kind: "hit", dist: 150, what: { friendlyFire: true } }), /was hit by NCR Trooper \[FF000002\] from 150 away to the north \(friendly fire!\)$/);
  assert.match(line({ ...base, kind: "saw_hit", dist: 400, what: { attacker: "Powder Ganger" } }), /saw NCR Trooper \[FF000002\] get hit by Powder Ganger 400 away to the north$/);
  assert.match(line({ ...base, kind: "found_corpse", targetName: "Raider", dist: 120 }), /found the body of Raider \[FF000002\] 120 away to the north$/);
});

test("witness: onTowerSpeech and world.hit (friendly fire) write memories via snapshot", async () => {
  const entries: LogEntry[] = [];
  const fakeGame: any = {
    async eval(e: string) {
      if (e.startsWith("GetName ")) return { ok: true, data: { type: "string", str: e.includes(" 1)") ? "Alice" : "Bob" } };
      if (e.includes("GetFactionRelation")) return { ok: true, data: { type: "number", num: 2 } }; // ally -> friendly fire!
      if (e.startsWith("GetP2PRayCastRange")) return { ok: true, data: { type: "number", num: 0.001 } }; // clear
      return { ok: true, data: { type: "number", num: 0 } };
    },
    async run() { return { ok: true }; },
    async snapshot() {
      return {
        ok: true,
        data: {
          us: 80, count: 2,
          actors: [
            { form_id: "FF000001", form_type: 0x3b, base_id: "0001", cell_id: "00001000", pos: [0, 0, 0], heading: 0, life_state: 0, dead: false, in_combat: false, combat_target: null, killer: null, weapon_drawn: false, sit_sleep: 0, package_id: null, sneaking: false, hp: 50, hp_max: 50, perception: 5, sneak: 0, limbs: [100, 100, 100, 100, 100, 100], dead_seen: [], detected: [] },
            { form_id: "FF000002", form_type: 0x3b, base_id: "0002", cell_id: "00001000", pos: [0, 300, 0], heading: 180, life_state: 0, dead: false, in_combat: false, combat_target: null, killer: null, weapon_drawn: false, sit_sleep: 0, package_id: null, sneaking: false, hp: 50, hp_max: 50, perception: 5, sneak: 0, limbs: [100, 100, 100, 100, 100, 100], dead_seen: [], detected: [] },
          ],
        },
      };
    },
  };
  const w = new Witness(fakeGame, (es) => entries.push(...es), () => true);
  const heard = await w.onTowerSpeech("FF000001", "Drinks are on me.");
  assert.equal(heard, 1);
  assert.equal(entries[0]!.kind, "heard_speech");
  assert.equal(entries[0]!.observer, "FF000002");
  assert.equal(entries[0]!.what?.text, "Drinks are on me.");

  await w.onStage({ ev: "world.hit", source: "FF000002", other: "FF000001", pos: [0, 300, 0], ts: Date.now() });
  const hit = entries.find((x) => x.kind === "hit");
  assert.ok(hit);
  assert.equal(hit.observer, "FF000002");
  assert.equal(hit.target, "FF000001");
  assert.equal(hit.what?.friendlyFire, true);
});
