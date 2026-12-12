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

test("presets and Arena coordinates stay strictly inside their single exterior cells", () => {
  for (const a of Object.values(ARENAS)) {
    const [xMin, xMax] = [a.cell[0] * 4096, (a.cell[0] + 1) * 4096];
    const [yMin, yMax] = [a.cell[1] * 4096, (a.cell[1] + 1) * 4096];
    for (const [k, p] of [...Object.entries(a.stage), ...Object.entries(a.marks)]) {
      assert.ok(p[0] > xMin + 500 && p[0] < xMax - 500, `${a.id}:${k} X inside cell with >500u margin`);
      assert.ok(p[1] > yMin + 500 && p[1] < yMax - 500, `${a.id}:${k} Y inside cell with >500u margin`);
    }
  }
  for (const name of PRESET_NAMES) {
    const sc = presetScenario(name, 20);
    assert.ok(sc, `preset ${name} exists`);
    const wantCount = name === "caravan_ambush" ? 14 : name === "canonical_4v4" ? 8 : 6;
    assert.equal(sc.fighters.length, wantCount, `preset ${name} actor count`);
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

test("FirefightManager wires Wasteland Zodiac, mid-battle beats, KIA deaths, and post-battle journals into SQLite memory", async () => {
  const { CharacterMemory } = await import("../src/memory-db.ts");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nvs-ff-exp-"));
  const charMem = new CharacterMemory(":memory:");
  try {
    let nextId = 0x2000;
    let combatStarted = false;
    let combatTick = 0;
    const spawned: { id: string; base: string; hp: number; dead: boolean; killer: string | null }[] = [];
    const shownLines: { ref: string; text: string; ms: number }[] = [];

    const game: Game = {
      async run(line: string) {
        if (line.includes(".StartCombat ")) combatStarted = true;
        return { ok: true };
      },
      async eval(expr: string) {
        if (expr.includes(".PlaceAtMe ")) {
          const id = `FF00${(nextId++).toString(16).toUpperCase().padStart(4, "0")}`;
          const base = expr.split(".PlaceAtMe ")[1]!.split(" ")[0]!;
          if (base !== "XMarker") spawned.push({ id, base, hp: 100, dead: false, killer: null });
          return { ok: true, data: { type: "form", form_id: id } };
        }
        return { ok: true, data: { type: "num", num: 10 } };
      },
      async snapshot() {
        if (combatStarted) combatTick++;
        // On combatTick 2, Side A kills Side B's first fighter; Side A's rookie drops to 25 HP (critical wound)
        if (combatTick >= 2 && spawned.length >= 4) {
          spawned[2]!.hp = 0;
          spawned[2]!.dead = true;
          spawned[2]!.killer = spawned[0]!.id; // a1 kills b1
          spawned[1]!.hp = 25;                 // a2 critical wound
        }
        if (combatTick >= 4 && spawned.length >= 4) {
          spawned[3]!.hp = 0;
          spawned[3]!.dead = true;
          spawned[3]!.killer = spawned[0]!.id; // a1 kills b2 -> Side A wins!
        }
        return {
          ok: true,
          data: {
            us: 40,
            count: spawned.length,
            actors: spawned.map((a) => ({
              form_id: a.id, form_type: 59, base_id: "001543DF", cell_id: "000DAC00",
              pos: [2400, 80400, 4335], heading: 180, life_state: a.dead ? 2 : 0, dead: a.dead,
              in_combat: !a.dead, combat_target: null, killer: a.killer, weapon_drawn: true,
              sit_sleep: 0, package_id: null, sneaking: false, hp: a.hp, hp_max: 100,
              perception: 5, sneak: 15, limbs: [100, 100, 100, 100, 100, 100], dead_seen: [], detected: [],
            })),
          },
        };
      },
      async combatCover() {
        return { ok: true, data: { us: 2, reserved_count: 1, actors: [] } };
      },
    };

    let clock = 50_000;
    const sleep = async (ms: number) => { clock += ms; };
    const linesMock = {
      async show(ref: string, text: string, ms: number) {
        shownLines.push({ ref, text, ms });
        return "ok";
      },
    } as any;

    const mgr = new FirefightManager({
      game,
      lines: linesMock,
      charMem,
      beatFn: async (input) => ({
        model: "test-model",
        thought: `[${input.name}] ${input.eventText}`,
        says: `${input.name}: Hold fast!`,
        ms: 5,
      }),
      reflectFn: async (input) => ({
        model: "test-model",
        journal: `${input.name} survived ${input.battleName} and will never forget it.`,
        mood: "wired from survival",
        relationships: input.participants[0] ? [{ who: input.participants[0], delta: 15, reason: "fought together" }] : [],
        ms: 5,
      }),
      dataDir: tmp,
      bootId: () => "boot-exp",
      sleep,
      now: () => clock,
    });

    const sc: FirefightScenario = {
      name: "Zodiac Experience Test",
      arena: "arena_a",
      durationSec: 12,
      immortal: false,
      fighters: [
        { role: "a1", label: "Cpl. Vance", charId: "ncr_vance", sign: "bighorner", side: "A", base: "VarNCRTrooper", stage: "north_1", entryMark: "ncr_wall", heading: 180, loadout: "ncr_rifle", hp: 100 },
        { role: "a2", label: "Pvt. Reyes", charId: "ncr_reyes", sign: "gecko", side: "A", base: "VarNCRTrooper", stage: "north_2", entryMark: "ncr_car", heading: 180, loadout: "ncr_rifle", hp: 100 },
        { role: "b1", label: "Eddie 'Iron'", charId: "v19_eddie", sign: "deathclaw", side: "B", base: "VarPowderGangerAll", stage: "south_1", entryMark: "pg_car_w", heading: 0, loadout: "pg_rifle", hp: 100 },
        { role: "b2", label: "Buster", charId: "v19_buster", sign: "radscorpion", side: "B", base: "VarPowderGangerAll", stage: "south_2", entryMark: "pg_car_e", heading: 0, loadout: "pg_rifle", hp: 100 },
      ],
      phases: [],
    };

    const run = await mgr.run({ scenario: sc, parkAfter: true, experience: true });
    assert.equal(run.winner, "A");
    assert.equal(run.survivorsA, 2);
    assert.equal(run.survivorsB, 0);
    assert.ok(run.beats.length >= 2, `expected mid-battle beats (got ${run.beats.length})`);
    assert.ok(run.beats.some((b) => b.charId === "ncr_vance" && b.kind === "scored_kill"));
    assert.ok(run.beats.some((b) => b.charId === "ncr_reyes" && b.kind === "wounded_critical" && b.emotion === "panicked"));
    assert.ok(shownLines.every((l) => l.ms >= 3000), "lines.show receives milliseconds (not seconds)");
    assert.equal(run.reflections.length, 2, "both survivors wrote journals");

    // Verify SQLite persistence: survivors have journals + mood + relationships; KIA fighters marked dead with killer
    const vance = charMem.getCharacter("ncr_vance")!;
    assert.equal(vance.sign, "bighorner");
    assert.equal(vance.mood, "wired from survival");
    assert.ok(charMem.recallLines("ncr_vance").some((l) => l.includes("survived Zodiac Experience Test")));

    const eddie = charMem.getCharacter("v19_eddie")!;
    assert.equal(eddie.alive, false);
    assert.equal(eddie.deaths, 1);
    assert.ok(charMem.recallLines("v19_eddie").some((l) => l.includes("Killed by Cpl. Vance")));

    const report = formatRun(run);
    assert.ok(report.includes("Mid-Battle Thoughts & Shouts:"));
    assert.ok(report.includes("Survivor Journals:"));
  } finally {
    charMem.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("caravan_ambush stages off-camera East road march, staggered Khan intercept, neutral-asset Aggression 1, lore inventories, and brahmin_hit beats", async () => {
  const { CharacterMemory } = await import("../src/memory-db.ts");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nvs-ff-caravan-"));
  const charMem = new CharacterMemory(":memory:");
  try {
    let nextId = 0x3000;
    let combatStarted = false;
    let combatTick = 0;
    const ran: string[] = [];
    const shownLines: { ref: string; text: string; ms: number }[] = [];
    const spawned: { id: string; base: string; hp: number; dead: boolean; killer: string | null }[] = [];

    const game: Game = {
      async run(line: string) {
        ran.push(line);
        if (line.includes(".StartCombat ")) combatStarted = true;
        return { ok: true };
      },
      async eval(expr: string) {
        if (expr.includes(".PlaceAtMe ")) {
          const id = `FF00${(nextId++).toString(16).toUpperCase().padStart(4, "0")}`;
          const base = expr.split(".PlaceAtMe ")[1]!.split(" ")[0]!;
          if (base !== "XMarker") spawned.push({ id, base, hp: 120, dead: false, killer: null });
          return { ok: true, data: { type: "form", form_id: id } };
        }
        return { ok: true, data: { type: "num", num: 10 } };
      },
      async snapshot() {
        if (combatStarted) combatTick++;
        // Index 4 is Bessie (CrBrahminPackA); clip her on tick 2 to trigger brahmin_hit on guards,
        // and wipe the 8 Khans (indices 6..13) on tick 4 so Side A wins cleanly.
        if (combatTick >= 2 && spawned[4]) spawned[4]!.hp = 120 - 35;
        if (combatTick >= 4) {
          for (let i = 6; i < spawned.length; i++) {
            spawned[i]!.hp = 0;
            spawned[i]!.dead = true;
            spawned[i]!.killer = spawned[0]!.id;
          }
        }
        return {
          ok: true,
          data: {
            us: 60,
            count: spawned.length,
            actors: spawned.map((a) => ({
              form_id: a.id, form_type: a.base.startsWith("Cr") ? 60 : 59, base_id: "00000001", cell_id: "000DAC00",
              pos: [38912, 26624, 5130], heading: 180, life_state: a.dead ? 2 : 0, dead: a.dead,
              in_combat: !a.dead && !a.base.startsWith("Cr"), combat_target: null, killer: a.killer, weapon_drawn: true,
              sit_sleep: 0, package_id: null, sneaking: false, hp: a.hp, hp_max: 120,
              perception: 5, sneak: 15, limbs: [100, 100, 100, 100, 100, 100], dead_seen: [], detected: [],
            })),
          },
        };
      },
      async combatCover() {
        return { ok: true, data: { us: 2, reserved_count: 2, actors: [] } };
      },
    };

    let clock = 80_000;
    const sleep = async (ms: number) => { clock += ms; };
    const linesMock = {
      async show(ref: string, text: string, ms: number) {
        shownLines.push({ ref, text, ms });
        return "ok";
      },
    } as any;

    const reflectedInputs: any[] = [];
    const mgr = new FirefightManager({
      game,
      lines: linesMock,
      charMem,
      beatFn: async (input) => ({ model: "test", thought: `${input.name}: ${input.eventText}`, says: "Watch the brahmin!", ms: 5 }),
      reflectFn: async (input) => {
        reflectedInputs.push(input);
        return { model: "test", journal: `${input.name} reflects on Highway 93.`, mood: "suspicious", relationships: [], ms: 5 };
      },
      dataDir: tmp,
      bootId: () => "boot-hwy93",
      sleep,
      now: () => clock,
    });

    const run = await mgr.run({ preset: "caravan_ambush", durationSec: 15, parkAfter: true, experience: true });
    assert.equal(run.arena, "highway_93");
    assert.equal(run.winner, "A");
    assert.equal(run.survivorsA, 4, "survivorsA counts only the 4 guards, excluding the 2 Pack Brahmin");
    assert.equal(run.survivorsB, 0);
    assert.equal(run.fighters.length, 14);
    assert.equal(run.reflections.length, 4, "only the 4 human guards write survivor journals, not the Pack Brahmin");

    // Golden-hour lighting, Brahmin pack barding (DT 4), and Toby's EnergyWeapons skill applied cleanly
    assert.ok(ran.includes("Set GameHour to 16.5"), "sets golden-hour lighting");
    assert.ok(ran.some((l) => l.includes(".ForceAV DamageThreshold 4")), "applies Pack Brahmin barding DT");
    assert.ok(ran.some((l) => l.includes(".ForceAV EnergyWeapons 58")), "applies Toby EnergyWeapons skill");
    // Off-camera approach: Caravan walks calmly (DefaultTravelToLinkedPackage64), Khans hold restrained then sprint intercept!
    const carlaRef = spawned[0]!.id;
    const vexRef = spawned[6]!.id;
    assert.ok(ran.includes(`${carlaRef}.AddScriptPackage DefaultTravelToLinkedPackage64`), "Caravan walks in along the East road");
    assert.ok(ran.includes(`${vexRef}.SetRestrained 1`), "Khans hold off-camera until staggered intercept cue");
    assert.ok(ran.includes(`${vexRef}.AddScriptPackage DefaultPatrolDuringCombatWeaponDrawnRun`), "Khans sprint in on intercepting angle");
    // Mutual mission valuation: explicit SetEnemy + Aggression 1 (Enemies-only) so neither side deliberately targets neutral brahmin
    assert.ok(ran.includes("SetEnemy CrimsonCaravanFactionNV GreatKhansFactionNV"), "marks combatant factions mutual enemies");
    assert.ok(ran.includes(`${vexRef}.SetAV Aggression 1`), "combatants use Aggression 1 to avoid targeting neutral Pack Brahmin");
    assert.ok(!ran.includes(`${vexRef}.SetAV Aggression 2`), "combatants do not use Aggression 2 when respectNeutralAssets is true");
    // Opening exchange fired during approach + arrival
    assert.ok(shownLines.some((l) => l.text.includes("Bessie's straps are holding")));
    assert.ok(shownLines.some((l) => l.text.includes("Stealth Boys")));
    // Lore-accurate inventories applied (Bessie's Stealth Boys, Mina's RadAway, Khans' Jet/Psycho)
    assert.ok(ran.some((l) => l.includes(".AddItem StealthBoy 2 1")));
    assert.ok(ran.some((l) => l.includes(".AddItem RadAway 4 1")));
    assert.ok(ran.some((l) => l.includes(".AddItem Psycho 1 1")));
    // Pack Brahmin (spawned[4], spawned[5]) never given Aggression 1/2 or StartCombat
    const bessieRef = spawned[4]!.id;
    assert.ok(!ran.some((l) => l.startsWith(`${bessieRef}.SetAV Aggression 1`) || l.startsWith(`${bessieRef}.SetAV Aggression 2`)), "Pack Brahmin stays non-aggressive");
    assert.ok(!ran.some((l) => l.startsWith(`${bessieRef}.StartCombat `)), "Pack Brahmin never starts combat");
    // Shared-event beat dedup: at most 1 Caravan Guard fires brahmin_hit (zero 4-way subtitle pile-up!)
    const brahminBeats = run.beats.filter((b) => b.kind === "brahmin_hit");
    assert.equal(brahminBeats.length, 1, "exactly 1 guard takes the mic for shared brahmin_hit");
    // Pinned secrets fed directly into reflectBattle for the Accuser's Dilemma
    const minaRefl = reflectedInputs.find((x) => x.name === "Mina Reyes");
    assert.ok(minaRefl?.secrets?.some((s: string) => s.includes("Freeside bookie")), "pinned secrets passed into reflectBattle");
    assert.ok(Array.isArray(run.diagnostics), "diagnostics generated");
    assert.ok(fs.existsSync(path.join(tmp, "firefights", `${run.id}-report.md`)), "Markdown self-improvement report written");
    assert.ok(formatRun(run).includes("[ASSET-A] Bessie (Freight)"));

    // Stability invariant: 1 shared off-camera stage anchor + 14 entry marks = 15 markers, and pool.json survives Tower restart with 0 new spawns!
    assert.equal(mgr.status().pool?.markers, 15, "uses 1 shared stage anchor + 14 entry marks (not 28)");
    assert.ok(fs.existsSync(path.join(tmp, "firefights", "pool.json")), "pool persisted to disk");
    const spawnsAfterFirst = spawned.length;
    const ranBeforeRestart = ran.length;
    const mgrRestarted = new FirefightManager({
      game,
      lines: linesMock,
      charMem,
      dataDir: tmp,
      bootId: () => "boot-hwy93",
      sleep,
      now: () => clock,
    });
    assert.equal(mgrRestarted.status().pool?.actors.length, 14, "restarted Tower restores all 14 pooled actors from pool.json");
    combatStarted = false;
    combatTick = 0;
    for (const s of spawned) { s.hp = 120; s.dead = false; s.killer = null; }
    await mgrRestarted.run({ preset: "caravan_ambush", durationSec: 5, parkAfter: true, experience: false });
    assert.equal(spawned.length, spawnsAfterFirst, "0 new actors spawned after Tower restart on the same game boot");
    // Re-asserted Pack Brahmin DT even on pool reuse (when loadout didn't change)
    assert.ok(ran.slice(ranBeforeRestart).includes(`${bessieRef}.ForceAV DamageThreshold 4`), "re-asserts Pack Brahmin DT on reuse");
  } finally {
    charMem.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
