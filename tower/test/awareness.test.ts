// awareness.ts against a fake game: a trooper and a ganger 1001 apart, back to back (the "notice" case measured 2026-12-03).
import { test } from "node:test";
import assert from "node:assert/strict";
import { awareness, awarenessText } from "../src/awareness.ts";

// trooper at origin facing north; ganger 1001 south, facing south; daylight
const A: Record<string, Record<string, number>> = {
  "(BuildRef 255 1)": { "GetPos X": 0, "GetPos Y": 0, "GetPos Z": 0, "GetAngle Z": 0, "GetAV Perception": 5, GetLevel: 5, "GetAV Sneak": 15, IsSneaking: 0, IsInCombat: 0, GetDead: 0, GetActorLightAmount: 100, IsInInterior: 0, "GetAV Invisibility": 0, "GetAV Chameleon": 0, IsMoving: 0, IsRunning: 0 },
  "(BuildRef 255 2)": { "GetPos X": 0, "GetPos Y": -1001, "GetPos Z": 0, "GetAngle Z": 180, "GetAV Perception": 5, GetLevel: 3, "GetAV Sneak": 14, IsSneaking: 0, IsInCombat: 0, GetDead: 0, GetActorLightAmount: 100, IsInInterior: 0, "GetAV Invisibility": 0, "GetAV Chameleon": 0, IsMoving: 0, IsRunning: 0 },
};
const g: any = { async eval(e: string) {
  let m = e.match(/^(\(BuildRef \d+ \d+\))\.(.+)$/);
  if (m && m[2].startsWith("GetLOS")) return { ok: true, data: { type: "number", num: 0 } };
  if (m && m[2].startsWith("GetDetectionValue")) return { ok: true, data: { type: "number", num: m[1] === "(BuildRef 255 1)" ? -19 : -19 } };
  if (m && A[m[1]] && m[2] in A[m[1]]) return { ok: true, data: { type: "number", num: A[m[1]][m[2]] } };
  m = e.match(/^GetName (.+)$/); if (m) return { ok: true, data: { type: "string", str: m[1].includes(" 1)") ? "NCR Trooper" : "Powder Ganger" } };
  return { ok: false, err: "?" }; }, async run() { return { ok: true }; } };

test("awareness: back to back at 1001 both notice (Perception only), formula agrees with the engine", async () => {
  const w = await awareness(g, { refs: ["FF000001", "FF000002"] });
  assert.equal(w.actors.length, 2);
  assert.deepEqual(w.pairs.map((p) => [p.state, p.formula, p.agree]), [["noticed", -19, true], ["noticed", -19, true]]);
  assert.equal(w.actors[0]!.noticeReach, 1127);
  assert.match(awarenessText(w), /NCR Trooper \(FF000001\).*Notices: Powder Ganger/);
});
