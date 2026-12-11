// Offline tests for tower/src/firefight.ts (zero-MarkForDelete pooled firefight runner)
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  ARENAS,
  LOADOUTS,
  PRESET_NAMES,
  FirefightManager,
  presetScenario,
  tabulateHits,
  formatRun,
  type FirefightScenario,
} from "../src/firefight.ts";
import type { Game } from "../src/tools.ts";

function makeFakeGame() {
  const ran: string[] = [];
  const evals: string[] = [];
  let nextId = 0x1320;
  let tick = 0;
  const spawned: { id: string; base: string; hp: number; pos: [number, number, number] }[] = [];

  const game: Game = {
    async run(line: string) {
      ran.push(line);
      // Simulate RestoreAV Health top-up
      const m = line.match(/^([0-9A-Fa-f]{8})\.RestoreAV Health (\d+)/);
      if (m) {
        const a = spawned.find((x) => x.id === m[1]!.toUpperCase());
        if (a) a.hp = Math.min(5000, a.hp + Number(m[2]));
      }
      return { ok: true };
    },
    async eval(expr: string) {
      evals.push(expr);
      if (expr.includes(".PlaceAtMe ")) {
        const id = `FF00${(nextId++).toString(16).toUpperCase().padStart(4, "0")}`;
        const base = expr.split(".PlaceAtMe ")[1]!.split(" ")[0]!;
        if (base !== "XMarker") spawned.push({ id, base, hp: 5000, pos: [2400, 80400, 4335] });
        return { ok: true, data: { type: "form", form_id: id } };
      }
      if (expr.includes(".GetAV DamageThreshold")) return { ok: true, data: { type: "num", num: 10 } };
      if (expr.includes(".GetAV Guns")) return { ok: true, data: { type: "num", num: 50 } };
      return { ok: true, data: { type: "num", num: 1 } };
    },
    async snapshot() {
      tick++;
      // Simulate realistic HP drops & NCR-3 moving onto the high-ground terrace
      for (const a of spawned) {
        if (tick > 2) {
          if (a.base === "VarPowderGangerAll") a.hp -= 120;
          else a.hp -= 60;
        }
      }
      // Move a3 (3rd spawned actor) to terrace_fire on tick 4 so plantAtDist triggers
      if (spawned[2] && tick >= 4) spawned[2].pos = [1990, 80040, 4426];
      return {
        ok: true,
        data: {
          us: 80,
          count: spawned.length,
          actors: spawned.map((a) => ({
            form_id: a.id,
            form_type: 59,
            base_id: "001543DF",
            cell_id: "000DAC00",
            pos: a.pos,
            heading: 180,
            life_state: 0,
            dead: false,
            in_combat: true,
            combat_target: null,
            killer: null,
            weapon_drawn: true,
            sit_sleep: 0,
            package_id: null,
            sneaking: false,
            hp: a.hp,
            hp_max: 5000,
            perception: 5,
            sneak: 15,
            limbs: [100, 100, 100, 100, 100, 100],
            dead_seen: [],
            detected: [],
          })),
        },
      };
    },
    async combatCover() {
      return {
        ok: true,
        data: {
          us: 2,
          reserved_count: 3,
          actors: spawned.map((a) => ({ form_id: a.id, proc_type: 2, procedure: "attack_ranged" })),
        },
      };
    },
  };
  return { game, ran, evals, spawned };
}

test("presets and Arena A coordinates stay strictly inside cell (0, 19)", () => {
  const a = ARENAS.arena_a!;
  assert.deepEqual(a.cell, [0, 19]);
  const [xMin, xMax] = [a.cell[0] * 4096, (a.cell[0] + 1) * 4096];
  const [yMin, yMax] = [a.cell[1] * 4096, (a.cell[1] + 1) * 4096];
  for (const [k, p] of [...Object.entries(a.stage), ...Object.entries(a.marks)]) {
    assert.ok(p[0] > xMin + 500 && p[0] < xMax - 500, `${k} X inside cell with >500u margin`);
    assert.ok(p[1] > yMin + 500 && p[1] < yMax - 500, `${k} Y inside cell with >500u margin`);
  }
  for (const name of PRESET_NAMES) {
    const sc = presetScenario(name, 20);
    assert.ok(sc, `preset ${name} exists`);
    assert.equal(sc.fighters.length, name === "canonical_4v4" ? 8 : 6);
    for (const f of sc.fighters) assert.ok(LOADOUTS[f.loadout], `loadout ${f.loadout} exists`);
  }
});

test("tabulateHits attributes hits, friendly fire, stray hits, and noise cleanly", () => {
  const refSet = new Set(["FF001001", "FF001002", "FF002001"]);
  const sides = new Map<string, "A" | "B">([["FF001001", "A"], ["FF001002", "A"], ["FF002001", "B"]]);
  const entries = [
    { at: 500, kind: "hit", actor: { ref: "FF002001" }, other: { ref: "FF001001" } }, // before sinceMs -> ignored
    { at: 1100, kind: "hit", actor: { ref: "FF002001" }, other: { ref: "FF001001" } }, // A -> B
    { at: 1200, kind: "hit", actor: { ref: "FF001002" }, other: { ref: "FF001001" } }, // A -> A friendly fire
    { at: 1300, kind: "hit", actor: { ref: "00099999" }, other: { ref: "FF002001" } }, // B -> stray
    { at: 1400, kind: "noise", actor: { ref: "FF001001" } },
  ];
  const r = tabulateHits(entries, 1000, refSet, sides);
  assert.equal(r.by["FF001001"], 2);
  assert.equal(r.on["FF002001"], 1);
  assert.equal(r.ff, 1);
  assert.equal(r.stray, 1);
  assert.equal(r.noise, 1);
});

test("FirefightManager runs with ZERO MarkForDelete, ZERO GetPointInNavMesh, reuses pool, and triggers phase maneuvers", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nvs-ff-"));
  try {
    const fake = makeFakeGame();
    let clock = 10_000;
    const sleep = async (ms: number) => { clock += ms; };
    const worldEntries: any[] = [];
    const world = { entries: worldEntries } as any;
    let boot = "boot-1";

    const mgr = new FirefightManager({
      game: fake.game,
      world,
      dataDir: tmp,
      bootId: () => boot,
      sleep,
      now: () => clock,
    });

    const r1 = await mgr.run({ preset: "high_ground", durationSec: 10, parkAfter: true });
    assert.equal(r1.status, "done");
    assert.equal(r1.fighters.length, 6);
    assert.equal(r1.maxCoverReserved, 3);
    assert.ok(r1.sideB.dmgTaken > r1.sideA.dmgTaken, "PG took more dmg than NCR in fake sim");
    assert.ok((r1.ratioBOverA ?? 0) > 1.5);
    // Verify phase maneuver fired and planted at terrace_fire
    const a3 = r1.fighters.find((f) => f.role === "a3")!;
    assert.ok(a3.maneuverArrivedSec !== null, "a3 planted at maneuver mark");
    // Safety invariants: NEVER MarkForDelete, NEVER GetPointInNavMesh, ALWAYS SetGhost 1 + ForceAV Guns 50
    assert.ok(!fake.ran.some((l) => /MarkForDelete/i.test(l)), "zero MarkForDelete commands");
    assert.ok(!fake.evals.some((e) => /GetPointInNavMesh/i.test(e)), "zero GetPointInNavMesh calls");
    assert.ok(fake.ran.includes("player.SetGhost 1"), "enforces player.SetGhost 1");
    assert.ok(fake.ran.some((l) => l.includes(".ForceAV Guns 50")), "uses ForceAV Guns 50");
    assert.ok(fs.existsSync(path.join(tmp, "firefights", `${r1.id}.json`)), "persisted JSON artifact");
    assert.ok(formatRun(r1).includes("Side A (3 alive) dmg taken:"));

    // Second run on SAME boot reuses pool (zero new PlaceAtMe actor spawns!)
    const spawnsBefore = fake.spawned.length;
    const r2 = await mgr.run({ preset: "hold", durationSec: 5, parkAfter: false });
    assert.equal(r2.status, "done");
    assert.equal(fake.spawned.length, spawnsBefore, "pool reused with 0 new actor spawns");

    // Faction alignment works on custom mixed-species scenario & new boot resets pool cleanly
    boot = "boot-2";
    const custom: FirefightScenario = {
      name: "Species Test",
      arena: "arena_a",
      durationSec: 4,
      fighters: [
        { role: "s1", label: "Mutant", side: "A", base: "CrSuperMutant1GunB", stage: "north_1", entryMark: "ncr_car", heading: 180, loadout: "native", faction: "NCRFaction" },
        { role: "p1", label: "PG-1", side: "B", base: "VarPowderGangerAll", stage: "south_1", entryMark: "pg_car_w", heading: 0, loadout: "pg_rifle", faction: "PowderGangerFaction" },
      ],
      phases: [],
    };
    const r3 = await mgr.run({ scenario: custom, parkAfter: true });
    assert.equal(r3.status, "done");
    assert.ok(fake.ran.some((l) => l.includes(".AddToFaction NCRFaction 1")), "aligns mixed-species factions");
    assert.equal(mgr.getRun("latest")?.id, r3.id);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
