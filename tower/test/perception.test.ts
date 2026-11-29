// perception.ts against a fake game shaped like Goodsprings on 2026-11-28: a raking settler who sees the player, a
// raven that detects the player, a disabled settler the game doesn't process, a rock (not an actor).

import { test } from "node:test";
import assert from "node:assert/strict";
import { perceive, describe, scene, navNearest, procedureName, actorList } from "../src/perception.ts";
import { refExpr, type Game, type EvalData } from "../src/tools.ts";
import { buildTools } from "../src/tower-tools.ts";

const P = "00000014", SETTLER = "00104F0A", RAVEN = "0014C448", OFF = "00104F06", ROCK = "001063B6";
const e = (id: string) => (id === P ? "player" : refExpr(id));

type R = { ok: boolean; err?: string; data?: EvalData };
const n = (v: number): R => ({ ok: true, data: { type: "number", num: v } });
const s = (v: string): R => ({ ok: true, data: { type: "string", str: v } });
const f = (id: string, t: number): R => ({ ok: true, data: { type: "form", form_id: id, form_type: t } });

function fakeGame(plugin: "0.4.0" | "0.3.0" = "0.4.0"): Game & { seen: string[] } {
  const t = new Map<string, R>();
  const actor = (id: string, o: { name: string; edid: string; base: string; btype: number; pkg: string; pos: number[]; dist: number; level: number; proc: number; light: number }) => {
    const x = refExpr(id);
    t.set(`${x}.GetBaseObject`, f(o.base, o.btype));
    t.set(`GetName ${x}`, s(o.name));
    t.set(`GetEditorID (${x}.GetBaseObject)`, s(o.edid));
    t.set(`GetEditorID (${x}.GetCurrentPackage)`, s(o.pkg));
    ["X", "Y", "Z"].forEach((a, i) => t.set(`${x}.GetPos ${a}`, n(o.pos[i])));
    for (const [c, v] of Object.entries({ "GetAngle Z": 91.7, "GetDistance player": o.dist, GetDead: 0, "GetAV Health": 45, GetActorProcessingLevel: o.level, GetCurrentAIProcedure: o.proc, IsInCombat: 0, IsFleeing: 0, GetTargetUnreachable: 0, IsSneaking: 0, GetActorLightAmount: o.light, "GetAV Perception": 5 }))
      t.set(`${x}.${c}`, n(v));
  };
  actor(SETTLER, { name: "Goodsprings Settler", edid: "GSSettlerAM", base: "00104F07", btype: 0x2a, pkg: "GSSettlerSandbox", pos: [-71277.5, 3612.6, 8353.6], dist: 1528, level: 0, proc: 46, light: 100 });
  actor(RAVEN, { name: "Raven", edid: "NVCrRaven", base: "00140DB0", btype: 0x2b, pkg: "DefaultSandboxEditorLocation512", pos: [-69556.8, 2888.5, 8348.7], dist: 2584, level: 0, proc: 7, light: 100 });
  actor(OFF, { name: "Goodsprings Settler", edid: "GSSettlerCF", base: "00104F05", btype: 0x2a, pkg: "", pos: [-71432.7, 3584.4, 8352], dist: 1428, level: -1, proc: -1, light: 0 });
  t.set(`${refExpr(ROCK)}.GetBaseObject`, f("00119885", 0x20));
  const S = refExpr(SETTLER), RV = refExpr(RAVEN);
  // the settler sees and detects the player; nobody else detects it; the raven detects the player too
  t.set(`${S}.GetDetectionValue player`, n(42)); t.set(`${S}.GetLOS player`, n(1)); t.set(`player.GetLOS ${S}`, n(0));
  t.set(`player.GetDetectionLevel ${S}`, n(3)); t.set(`${S}.GetHeadingAngle player`, n(-101.5));
  t.set(`ar_Size (${S}.GetDetectedActors)`, n(1)); t.set(`(${S}.GetDetectedActors)[0]`, f(P, 59));
  t.set(`ar_Size (${S}.GetDetectingActors)`, n(-1)); t.set(`ar_Size (${S}.GetCombatTargets)`, n(-1)); t.set(`ar_Size (${S}.GetCombatAllies)`, n(-1));
  t.set(`GetName player`, s("Courier")); t.set(`${S}.GetDistance player`, n(1528));
  t.set("player.GetPos X", n(-72075)); t.set("player.GetPos Y", n(2309.7)); t.set("player.GetPos Z", n(8377));
  t.set(`${RV}.GetDetectionValue player`, n(4)); t.set(`${RV}.GetLOS player`, n(1));
  t.set(`ar_Size (${RV}.GetDetectedActors)`, n(1)); t.set(`(${RV}.GetDetectedActors)[0]`, f(P, 59));
  t.set(`${refExpr(OFF)}.GetDetectionValue player`, n(-100));
  t.set("ar_Size (GetActorsByProcessingLevel 0)", n(2));
  t.set("(GetActorsByProcessingLevel 0)[0]", f(SETTLER, 59)); t.set("(GetActorsByProcessingLevel 0)[1]", f(RAVEN, 60));
  t.set("GetPCDetectionState", n(2)); t.set("player.IsSneaking", n(0));
  // navmesh: found 0.4 under the settler's feet; nothing within 50 a thousand units up
  t.set("ar_Size (GetPointInNavMesh -71277.5 3612.6 8353.6 0 128.0)", n(4));
  [-71277.5, 3612.6, 8353.2, 0.4].forEach((v, i) => t.set(`(GetPointInNavMesh -71277.5 3612.6 8353.6 0 128.0)[${i}]`, n(v)));
  const seen: string[] = [];
  return {
    seen,
    async eval(x) { seen.push(x); return t.get(x.replace(/\(BuildRef 0 20\)/g, "player")) ?? { ok: false, err: "does not compile" }; },
    async run() { return { ok: true }; },
    // the settler's records: it last placed the player 100 units east of where they stand; it lost the raven
    async detection(x) {
      seen.push("detection " + x);
      if (plugin === "0.3.0") return { ok: false, err: "unknown_command" };
      if (x !== S) return { ok: true, data: { us: 5, process: 0, detected: [], detecting: [] } };
      return { ok: true, data: { us: 5, process: 0, detecting: [],
        detected: [
          { form_id: P, level: 0, value: 42, pos: [-71975, 2309.7, 8377], time: 812.5, los: true },
          { form_id: RAVEN, level: 0, value: -24, pos: [null, null, null], time: 790, los: false },
          { form_id: OFF, level: 0, value: -50, pos: [0, 0, 0], time: null, los: false }, // never placed (seen 2026-11-29)
          { form_id: RAVEN, level: 0, value: -30, pos: [-69556.8, 2888.5, 8348.7], time: 775.5, los: false },
        ] } };
    },
  };
}

test("procedure names follow JIP's eProcedure (7, 17, 46 as seen in game)", () => {
  assert.equal(procedureName(7), "wander");
  assert.equal(procedureName(17), "done");
  assert.equal(procedureName(46), "use idle marker");
  assert.equal(procedureName(-1), null);
  assert.equal(procedureName(99), "procedure 99");
});

test("actorList: JIP's 'none' (ar_Size -1) is an empty list", async () => {
  const g = fakeGame();
  assert.deepEqual(await actorList(g, `${refExpr(SETTLER)}.GetDetectingActors`), []);
  assert.deepEqual(await actorList(g, `${refExpr(SETTLER)}.GetDetectedActors`), [P]);
});

test("perceive: a processed settler who detects the player, with names and plain lines", async () => {
  const p = await perceive(fakeGame(), SETTLER);
  assert.equal(p.processed, true);
  assert.equal(p.doing.procedure, "use idle marker");
  assert.equal(p.doing.package, "GSSettlerSandbox");
  assert.deepEqual(p.player, { itDetects: 42, itSees: true, playerSees: false, level: 3, facing: -101 }); // Math.round(-101.5) = -101
  assert.equal(p.detects.length, 1);
  assert.equal(p.detects[0].ref, P);
  assert.equal(p.detects[0].name, "the player (Courier)");
  assert.equal(p.detectedBy.length, 0);
  assert.deepEqual(p.ground, { onNavmesh: true, navmeshDist: 0.4 });
  const text = describe(p);
  assert.match(text, /use idle marker, package GSSettlerSandbox/);
  assert.match(text, /detects the player \(value 42, in sight\)/);
  assert.match(text, /Standing on navmesh/);
});

test("perceive: the plugin's records become beliefs (level, where it thinks they are, how far off)", async () => {
  const p = await perceive(fakeGame(), SETTLER);
  assert.ok(p.beliefs);
  const about = p.beliefs!.about;
  const pl = about[0]; // the highest value sorts first
  assert.equal(pl.name, "the player (Courier)");
  assert.equal(pl.level, "detects"); // from the value: the player record's engine level reads 0 in game
  assert.equal(pl.engineLevel, 0);
  assert.deepEqual(pl.thinksAt, { x: -71975, y: 2309.7, z: 8377 });
  assert.equal(pl.off, 100);
  assert.equal(pl.staleBy, 0);
  assert.equal(about[1].level, "lost"); // then lost, highest value first: -24, -30, -50
  assert.equal(about[1].thinksAt, null); // NaN in engine memory arrives as null
  const old = about.find((b) => b.value === -30)!;
  assert.equal(old.staleBy, 37); // 812.5 - 775.5: older than the freshest fix
  const never = about.find((b) => b.ref === OFF)!;
  assert.equal(never.thinksAt, null); // 0,0,0 = never placed, not "73,000 off"
  assert.equal(never.off, null);
  const text = describe(p);
  assert.match(text, /the player \(Courier\): detects, in sight, places them 100 from where they are/);
  assert.match(text, /Raven: lost \(fix 37 s older than its newest\)|Raven: lost, knows where they are \(fix 37 s older than its newest\)/);
  assert.match(text, /2 more it keeps a record of but has never placed/);
});

test("perceive: an older plugin (no npc.detection) still answers, and says what's missing", async () => {
  const p = await perceive(fakeGame("0.3.0"), SETTLER);
  assert.equal(p.beliefs, null);
  assert.match(p.beliefsNote!, /needs VaultStage 0.4.0/);
  assert.equal(p.player.itDetects, 42);
  assert.match(describe(p), /Beliefs: needs VaultStage 0.4.0/);
});

test("perceive: an unprocessed actor reads no senses at all; a rock isn't an actor", async () => {
  const g = fakeGame();
  const p = await perceive(g, OFF);
  assert.equal(p.processed, false);
  assert.deepEqual(p.detects, []);
  assert.ok(!g.seen.some((x) => x.includes(`${refExpr(OFF)}.GetDetectedActors`)), "no detection lists asked of an unprocessed actor");
  assert.match(describe(p), /no senses running/);
  await assert.rejects(perceive(g, ROCK), /isn't an actor/);
  await assert.rejects(perceive(g, "00ABCDEF"), /no such ref/);
});

test("scene: processed actors closest first, who detects whom, the player's state", async () => {
  const s = await scene(fakeGame(), { radius: 8000, limit: 20 });
  assert.equal(s.processed, 2);
  assert.deepEqual(s.actors.map((a) => a.name), ["Goodsprings Settler", "Raven"]);
  assert.deepEqual(s.actors[0].detects, [{ ref: P, name: "the player" }]);
  assert.equal(s.player.state, "detected");
  assert.deepEqual(s.player.detectedBy, ["Goodsprings Settler", "Raven"]);
  const near = await scene(fakeGame(), { radius: 2000, limit: 20 });
  assert.deepEqual(near.actors.map((a) => a.editorId), ["GSSettlerAM"]);
});

test("navNearest: a point and its distance, or null when nothing within max", async () => {
  const g = fakeGame();
  assert.deepEqual(await navNearest(g, { x: -71277.5, y: 3612.6, z: 8353.6 }, 128), { point: { x: -71277.5, y: 3612.6, z: 8353.2 }, dist: 0.4 });
  assert.equal(await navNearest(g, { x: -72075, y: 2309.7, z: 9377 }, 50), null);
});

test("the perception tools are registered and answer through the toolbox", async () => {
  const tools = buildTools({ game: fakeGame(), gameUp: () => true } as any);
  const ctx = { by: "test", scopes: ["host" as const] };
  const r = await tools.call("npc_perception", { ref: SETTLER }, ctx);
  assert.match(r.text, /Goodsprings Settler/);
  const sc = await tools.call("npc_scene", {}, ctx);
  assert.match(sc.text, /2 actors fully processed; player detected/);
  const nv = await tools.call("nav_nearest", { x: -72075, y: 2309.7, z: 9377, max: 50 }, ctx);
  assert.equal((nv.data as any).found, false);
});
