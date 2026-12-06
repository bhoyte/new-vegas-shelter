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

test("awareness: the basic kit reads no line of sight and fewer actor values; a group doesn't read itself", async () => {
  const sent: string[] = [];
  const spy: any = { eval: (e: string) => { sent.push(e); return g.eval(e); }, run: g.run };
  const three = { ...A, "(BuildRef 255 3)": { ...A["(BuildRef 255 2)"]!, "GetPos X": 50 } };
  const g3: any = { eval: (e: string) => { sent.push(e); const m = e.match(/^(\(BuildRef 255 3\))\.(.+)$/); if (m && m[2]! in three["(BuildRef 255 3)"]!) return Promise.resolve({ ok: true, data: { type: "number", num: (three["(BuildRef 255 3)"] as any)[m[2]!] } }); return g.eval(e.replace("BuildRef 255 3)", "BuildRef 255 2)")); }, run: g.run };
  const w = await awareness(g3, { refs: ["FF000001", "FF000002", "FF000003"], tier: (r) => r === "FF000001" ? "full" : "basic", group: (r) => r === "FF000001" ? null : "horde" });
  assert.deepEqual(w.pairs.map((p) => `${p.from}>${p.to}`).sort(), ["FF000001>FF000002", "FF000001>FF000003", "FF000002>FF000001", "FF000003>FF000001"]);
  assert.equal(sent.filter((e) => /^\(BuildRef 255 [23]\)\.GetLOS/.test(e)).length, 0);   // basic observers: no line of sight
  assert.equal(sent.filter((e) => /^\(BuildRef 255 1\)\.GetLOS/.test(e)).length, 2);       // the member reads it
  assert.equal(sent.some((e) => /^\(BuildRef 255 2\)\.GetAV Perception/.test(e)), false);   // basic: no Perception read
  assert.equal(w.actors.find((a) => a.ref === "FF000002")!.basic, true);
  void spy;
});
