// Pooled, zero-MarkForDelete choreographed firefight runner for Tower (Arena A & custom single-cell sets).
// Built from 27 live trials (2026-12-08 to 2026-12-10):
//   - Fixed actor & XMarker pool reused via StopCombat + SetPosEx + RestoreAV + Disable (ZERO MarkForDelete).
//   - ZERO GetPointInNavMesh calls during setup (pre-verified nav_path/nav_cover waypoints avoid 0x0056F989 crash).
//   - Off-camera spawn & natural walk-in inside a single 4096x4096 cell (250 ms spawn spacing, 600 ms mesh settle).
//   - Immortal real-damage tabulation (HP=5000, auto-topup below 2500) + exact world.hit & CombatCoverMap telemetry.

import * as fs from "node:fs";
import * as path from "node:path";
import { type Game, evalForm, evalNum, refExpr } from "./tools.ts";
import type { WorldLog } from "./world-events.ts";
import type { Lines } from "./line.ts";
import type { CharacterMemory } from "./memory-db.ts";
import {
  reactCombatBeat,
  reflectBattle,
  type BattleReflectionInput,
  type BattleReflectionOutput,
  type CombatBeatInput,
  type CombatBeatOutput,
} from "./mind.ts";
import {
  detectCombatBeat,
  getSign,
  newBeatTracker,
  personaLines,
  signFor,
  type BeatKind,
  type BeatTracker,
  type Emotion,
  type WastelandSign,
} from "./persona.ts";
import {
  buildPersonaLine,
  COMBAT_SKILLS,
  rollBuild,
  SPECIAL_AV,
  SPECIAL_KEYS,
  type CharacterBuild,
} from "./builds.ts";

export type V3 = [number, number, number];

export interface ArenaDef {
  id: string;
  name: string;
  cell: [number, number];
  center: V3;
  fov: number;
  stage: Record<string, V3>;
  marks: Record<string, V3>;
}

export interface LoadoutDef {
  id: string;
  weapon?: string;
  ammo?: string;
  ammoCount?: number;
  armor?: string;
  guns?: number;
  combatStyle?: string;
  stripInventory: boolean;
}

export interface FighterSpec {
  role: string;
  label: string;
  side: "A" | "B";
  base: string;
  stage: string;
  entryMark: string;
  heading: number;
  loadout: string;
  /** "guard" = DefaultGuardLinkedRef512StayAtEdLoc400, "free" = unconstrained CSNCRTrooper cover AI. */
  stance?: "guard" | "free";
  /** Optional FNV faction EditorID to align squads (e.g. "NCRFaction", "PowderGangerFaction"). */
  faction?: string;
  /** Optional combat Aggression level (0=Unaggressive, 1=Aggressive/Enemies-only, 2=Very Aggressive/Enemies+Neutrals). */
  aggression?: number;
  /** Approach package during off-camera walk-in: "walk" (DefaultTravelToLinkedPackage64, ~97 u/s) or "run" (DefaultPatrolDuringCombatWeaponDrawnRun, ~280 u/s). */
  approachPkg?: "walk" | "run";
  /** Optional delay (seconds) before releasing this actor from its off-camera stage point during approach (e.g. staggered ambush intercept). */
  approachDelaySec?: number;
  hp?: number;
  /** Optional canonical per-fighter overrides (stat spread & gear variety). */
  guns?: number;
  energyWeapons?: number;
  meleeWeapons?: number;
  dt?: number;
  per?: number;
  agi?: number;
  end?: number;
  weapon?: string;
  ammo?: string;
  ammoCount?: number;
  armor?: string;
  helmet?: string;
  combatStyle?: string;
  /** Non-combatant caravan asset (e.g. Pack Brahmin): excluded from StartCombat, win/wipe math, and survivor journals,
   *  but tracked for HP/damage/deaths so guards react with brahmin_hit / brahmin_kia beats. */
  nonCombatant?: boolean;
  /** Lore-accurate extra inventory items added via AddItem (caps, chems, meds, caravan cargo). */
  inventory?: { item: string; count: number }[];
  /** Asymmetric private backstory lines seeded once into SQLite character memory before combat. */
  privateMemory?: string[];
  /** Durable character ID for persistent SQLite memory & Wasteland Zodiac identity. */
  charId?: string;
  /** Wasteland Zodiac sign ID (e.g. "bighorner", "deathclaw"); deterministic from charId when omitted. */
  sign?: string;
  /** Calling/Aspect package within the Wasteland Sign (e.g. "line_anchor", "bloodhound"); auto-rolled if omitted. */
  aspect?: string;
  /** Character level (1..20, default 4) used when rolling canonical FNV skills & perks from the Sign-Aspect package. */
  level?: number;
  /** Short 1-line character background fed to mind.ts. */
  bio?: string;
  /** Optional custom speech cadence override (defaults to the Wasteland Sign's voice). */
  voice?: string;
}

export interface PhaseOrder {
  atSec: number;
  role: string;
  moveToMark?: string;
  mode: "run" | "guard" | "free";
  plantAtDist?: number;
  callout?: string;
  plantCallout?: string;
}

export interface OpeningBeat {
  atSec: number;
  role: string;
  text: string;
  secs?: number;
  /** When true (during run_in staging), fires at `atSec` seconds into the off-camera approach instead of after arrival. */
  duringApproach?: boolean;
}

export interface FirefightScenario {
  name: string;
  arena: string;
  sideAName?: string;
  sideBName?: string;
  durationSec: number;
  approachMaxSec?: number;
  /** "in_place" stages everyone directly at their entryMark (transition handled in post; zero pop-in or forced run-in).
   *  "run_in" (default for legacy A/B presets) moves actors from off-camera stage marks to entryMark. */
  staging?: "run_in" | "in_place";
  /** When true, marks opposing combatant factions as mutual SetEnemy and uses Aggression 1 (Enemies-only) so neither side
   *  deliberately targets neutral mission assets (e.g. Pack Brahmin), while stray crossfire can still clip or kill them. */
  respectNeutralAssets?: boolean;
  /** Optional in-game hour (0..24, e.g. 16.5 for golden hour) set right before staging. */
  gameHour?: number;
  immortal?: boolean;
  openingLine?: { role: string; text: string; secs?: number };
  /** Optional calm-before-the-storm pre-combat dialogue beats played while staged in place before guns go hot. */
  openingExchange?: OpeningBeat[];
  fighters: FighterSpec[];
  phases: PhaseOrder[];
}

export interface FighterResult {
  role: string;
  label: string;
  charId: string;
  sign: string;
  aspect: string | null;
  build: CharacterBuild | null;
  nonCombatant?: boolean;
  side: "A" | "B";
  ref: string;
  base: string;
  loadout: string;
  weapon: string | null;
  armor: string | null;
  hpStart: number;
  hpEnd: number;
  alive: boolean;
  deathSec: number | null;
  killer: string | null;
  kills: number;
  dt: number | null;
  guns: number | null;
  hitsDealt: number;
  hitsTaken: number;
  dmgTaken: number;
  dmgPerHitTaken: number | null;
  vKO: number;
  distMoved: number;
  maxZ: number | null;
  maneuverMinDist: number | null;
  maneuverArrivedSec: number | null;
  procs: Record<string, number>;
}

export interface FirefightBeat {
  atSec: number;
  role: string;
  label: string;
  charId: string;
  sign: string;
  kind: BeatKind;
  emotion: Emotion;
  stress: number;
  morale: number;
  thought: string;
  says: string | null;
  shownOnHud?: boolean;
}

export interface FirefightReflection {
  role: string;
  label: string;
  charId: string;
  sign: string;
  mood: string;
  journal: string;
  relationships: { who: string; delta: number; reason: string }[];
}

export interface FirefightRun {
  id: string;
  name: string;
  preset: string | null;
  arena: string;
  immortal: boolean;
  status: "running" | "done" | "error";
  error?: string;
  startedAt: number;
  fightStartedAt: number | null;
  endedAt: number | null;
  elapsedSec: number | null;
  durationSec: number;
  winner: "A" | "B" | "draw" | null;
  survivorsA: number;
  survivorsB: number;
  sideA: { dmgTaken: number; hitsDealt: number; dmgPerHitTaken: number | null };
  sideB: { dmgTaken: number; hitsDealt: number; dmgPerHitTaken: number | null };
  /** Side B dmg taken divided by Side A dmg taken (> 1.0 favors Side A). */
  ratioBOverA: number | null;
  maxCoverReserved: number;
  meanCoverReserved: number;
  friendlyFire: number;
  strayHits: number;
  noiseBursts: number;
  phaseLog: { atSec: number; role: string; text: string }[];
  beats: FirefightBeat[];
  reflections: FirefightReflection[];
  /** Self-improvement visual archive: cinematic & telemetry key-moment screenshots captured during the run. */
  shots: { atSec: number; tag: string; file: string }[];
  /** Automatic self-improvement diagnostics flagged after the run (subtitle collisions, 0-hit fighters, early asset loss, etc.). */
  diagnostics: string[];
  fighters: FighterResult[];
}

/** Pre-verified single-cell arenas (zero GetPointInNavMesh needed at runtime). */
export const ARENAS: Record<string, ArenaDef> = {
  arena_a: {
    id: "arena_a",
    name: "East Vegas Parking Lot & Pipe Terrace (cell 0, 19)",
    cell: [0, 19],
    center: [2246, 79908, 4341],
    fov: 38,
    stage: {
      north_1: [2370.6, 80930.6, 4324.9],
      north_2: [2528.4, 81007.2, 4326.3],
      north_3: [2698.9, 80965.0, 4328.9],
      north_4: [2334.8, 80780.1, 4326.2],
      terrace_ramp: [1853.5, 81084.6, 4416.3],
      south_1: [2382.5, 78762.7, 4352.0],
      south_2: [2548.6, 78651.8, 4371.5],
      south_3: [2435.8, 78947.5, 4338.1],
      south_4: [2324.0, 79102.1, 4334.7],
    },
    marks: {
      ncr_wall: [2251.8, 80386.2, 4338.8],
      ncr_car: [2436.3, 80416.0, 4333.5],
      ncr_east: [2656.7, 80522.1, 4336.2],
      ncr_lane: [2829.0, 80307.6, 4334.0],
      pg_car_w: [2372.4, 79520.8, 4339.9],
      pg_car_e: [2526.9, 79528.2, 4338.5],
      pg_east: [2829.0, 79800.5, 4337.4],
      pg_south_w: [2336.5, 79385.0, 4331.4],
      terrace_entry: [1978.0, 80464.7, 4423.6],
      terrace_fire: [1985.9, 80033.0, 4425.9],
      east_flank: [3236.8, 79732.9, 4333.6],
    },
  },
  highway_93: {
    id: "highway_93",
    name: "Highway 93 — Boulder City / 188 Trade Corridor (cell 9, 6)",
    cell: [9, 6],
    center: [38912, 26624, 5078],
    fov: 38,
    stage: {
      // Caravan off-camera staging on the East / viewer-side asphalt road (all verified |nx|>1.12 & nav_path reachable!)
      car_stg_bessie: [39790, 27200, 5106],
      car_stg_dusty: [39960, 27310, 5104],
      car_stg_point: [39920, 27200, 5104],
      car_stg_carla: [40060, 27380, 5103],
      car_stg_mina: [40120, 27250, 5083],
      car_stg_toby: [40240, 27450, 5099],
      // Great Khans off-camera intercept staging: pushed strictly past top & right frame margins (all 8/8 nav_path verified!)
      khan_stg_lead: [39120, 25280, 5187],
      khan_stg_road: [39380, 25320, 5178],
      khan_stg_rush1: [38840, 25260, 5158],
      khan_stg_rush2: [39520, 25420, 5185],
      khan_stg_e1: [39820, 25460, 5205],
      khan_stg_w1: [37420, 26080, 5143],
      khan_stg_w2: [37460, 26340, 5098],
      khan_stg_ridge: [37500, 25660, 5166],
      // Legacy single-point key retained for custom in_place scenarios
      road_hold: [39790, 27200, 5106],
    },
    marks: {
      // Caravan column arriving onto the road pocket on WastelandRoadJogWaveRight01 (NavMesh-verified, ~250u brahmin spacing)
      car_point: [38760, 26630, 5095],
      brahmin_freight: [38940, 26690, 5095],
      car_boss: [38950, 26810, 5102],
      car_flank: [38870, 26560, 5078],
      brahmin_water: [39160, 26810, 5101],
      car_qm: [39280, 26900, 5104],
      // 8 Great Khans closing an intercepting horseshoe (South pylon flank + West-SW roadblock cutting off the caravan)
      khan_lead: [38960, 25920, 5128],
      khan_road: [39180, 25980, 5128],
      khan_flank_e1: [39480, 26420, 5096],
      khan_flank_e2: [38480, 26560, 5093],
      khan_flank_w: [38360, 26420, 5083],
      khan_rush_1: [38680, 26140, 5113],
      khan_rush_2: [39220, 26200, 5113],
      khan_ridge: [38320, 26080, 5137],
    },
  },
};

export const LOADOUTS: Record<string, LoadoutDef> = {
  ncr_rifle: {
    id: "ncr_rifle",
    weapon: "WeapNVServiceRifle",
    ammo: "Ammo556mm",
    ammoCount: 2000,
    armor: "ArmorNVNCRTrooper",
    guns: 50,
    combatStyle: "CSNCRTrooper",
    stripInventory: true,
  },
  pg_rifle: {
    id: "pg_rifle",
    weapon: "WeapNVServiceRifle",
    ammo: "Ammo556mm",
    ammoCount: 2000,
    armor: "ArmorLeatherReinforced",
    guns: 50,
    combatStyle: "CSNCRTrooper",
    stripInventory: true,
  },
  ncr_lmg: {
    id: "ncr_lmg",
    weapon: "WeapNVLightMachineGun",
    ammo: "Ammo556mm",
    ammoCount: 2000,
    armor: "ArmorNVNCRTrooper",
    guns: 50,
    combatStyle: "CSNCRTrooper",
    stripInventory: true,
  },
  ncr_marksman: {
    id: "ncr_marksman",
    weapon: "WeapNVMarksmanCarbine",
    ammo: "Ammo556mm",
    ammoCount: 1500,
    armor: "ArmorNVNCRTrooper",
    guns: 50,
    combatStyle: "CSNCRTrooper",
    stripInventory: true,
  },
  ncr_carbine: {
    id: "ncr_carbine",
    weapon: "WeapNVAssaultCarbine",
    ammo: "Ammo5mm",
    ammoCount: 2000,
    armor: "ArmorNVNCRTrooper",
    guns: 50,
    combatStyle: "CSNCRTrooper",
    stripInventory: true,
  },
  ncr_shotgun: {
    id: "ncr_shotgun",
    weapon: "WeapNVRiotShotgun",
    ammo: "Ammo12Ga",
    ammoCount: 600,
    armor: "ArmorNVNCRTrooper",
    guns: 50,
    combatStyle: "CSNCRTrooper",
    stripInventory: true,
  },
  caravan_rifle: {
    id: "caravan_rifle",
    weapon: "WeapNVMarksmanCarbine",
    ammo: "Ammo556mm",
    ammoCount: 140,
    armor: "ArmorCombat",
    combatStyle: "CSNCRTrooper",
    stripInventory: true,
  },
  caravan_shotgun: {
    id: "caravan_shotgun",
    weapon: "WeapNVHuntingShotgun",
    ammo: "Ammo12Ga",
    ammoCount: 72,
    armor: "ArmorLeatherReinforced",
    combatStyle: "CSNCRTrooper",
    stripInventory: true,
  },
  caravan_carbine: {
    id: "caravan_carbine",
    weapon: "WeapNVTrailCarbine",
    ammo: "Ammo44magnum",
    ammoCount: 90,
    armor: "ArmorLeatherReinforced",
    combatStyle: "CSNCRTrooper",
    stripInventory: true,
  },
  caravan_laser: {
    id: "caravan_laser",
    weapon: "WeapLaserRifle",
    ammo: "AmmoMicroFusionCell",
    ammoCount: 120,
    armor: "ArmorLeather",
    combatStyle: "CSNCRTrooper",
    stripInventory: true,
  },
  khan_boss: {
    id: "khan_boss",
    weapon: "WeapNVAssaultCarbine",
    ammo: "Ammo5mm",
    ammoCount: 160,
    armor: "ArmorNVGKSoldier",
    combatStyle: "CSNCRTrooper",
    stripInventory: true,
  },
  khan_rifle: {
    id: "khan_rifle",
    weapon: "WeapHuntingRifle",
    ammo: "Ammo308",
    ammoCount: 60,
    armor: "ArmorNVGKArmored",
    combatStyle: "CSNCRTrooper",
    stripInventory: true,
  },
  khan_skirmisher: {
    id: "khan_skirmisher",
    weapon: "WeapNV9mmSubmachineGun",
    ammo: "Ammo9mm",
    ammoCount: 150,
    armor: "ArmorNVGKSimple",
    combatStyle: "CSNCRTrooper",
    stripInventory: true,
  },
  khan_melee: {
    id: "khan_melee",
    weapon: "WeapNVMachete",
    armor: "ArmorNVGKSimple",
    combatStyle: "CSRaiderMelee",
    stripInventory: true,
  },
  brahmin_pack: {
    id: "brahmin_pack",
    stripInventory: false,
  },
  native: {
    id: "native",
    stripInventory: false,
  },
};

export function presetScenario(preset: string, durationSec = 30): FirefightScenario | null {
  const baseFighters = (a3Stage: string, a3Entry: string, aStance: "guard" | "free" = "free"): FighterSpec[] => [
    { role: "a1", label: "NCR-1", side: "A", base: "VarNCRTrooper", stage: "north_1", entryMark: "ncr_wall", heading: 180, loadout: "ncr_rifle", stance: aStance },
    { role: "a2", label: "NCR-2", side: "A", base: "VarNCRTrooper", stage: "north_2", entryMark: "ncr_car", heading: 180, loadout: "ncr_rifle", stance: aStance },
    { role: "a3", label: "NCR-3", side: "A", base: "VarNCRTrooper", stage: a3Stage, entryMark: a3Entry, heading: 180, loadout: "ncr_rifle", stance: aStance },
    { role: "b1", label: "PG-1", side: "B", base: "VarPowderGangerAll", stage: "south_1", entryMark: "pg_car_w", heading: 0, loadout: "pg_rifle", stance: "free" },
    { role: "b2", label: "PG-2", side: "B", base: "VarPowderGangerAll", stage: "south_2", entryMark: "pg_car_e", heading: 0, loadout: "pg_rifle", stance: "free" },
    { role: "b3", label: "PG-3", side: "B", base: "VarPowderGangerAll", stage: "south_3", entryMark: "pg_east", heading: 0, loadout: "pg_rifle", stance: "free" },
  ];

  if (preset === "hold") {
    return {
      name: "Arena A — Frontal Hold (Mirror 3v3)",
      arena: "arena_a",
      durationSec,
      openingLine: { role: "a2", text: "Hold the wrecked cars — suppress south!", secs: 4 },
      fighters: baseFighters("north_3", "ncr_east", "guard"),
      phases: [],
    };
  }
  if (preset === "high_ground") {
    return {
      name: "Arena A — High-Ground Terrace Flank",
      arena: "arena_a",
      durationSec,
      openingLine: { role: "a2", text: "Pin the lot — NCR-3 push the high terrace!", secs: 4 },
      fighters: baseFighters("terrace_ramp", "terrace_entry", "guard"),
      phases: [
        {
          atSec: 3.5,
          role: "a3",
          moveToMark: "terrace_fire",
          mode: "run",
          plantAtDist: 140,
          callout: "Bounding south along the high terrace!",
          plantCallout: "High ground locked — firing over Car01!",
        },
      ],
    };
  }
  if (preset === "east_flank") {
    return {
      name: "Arena A — East Flank Sweep",
      arena: "arena_a",
      durationSec,
      openingLine: { role: "a2", text: "Pin center — NCR-3 swing east!", secs: 4 },
      fighters: baseFighters("north_3", "ncr_lane", "guard"),
      phases: [
        {
          atSec: 4,
          role: "a3",
          moveToMark: "east_flank",
          mode: "run",
          plantAtDist: 150,
          callout: "Flanking east along the fence!",
          plantCallout: "Flank set — opening enfilade fire!",
        },
      ],
    };
  }
  if (preset === "mixed_roles") {
    const fighters = baseFighters("north_3", "ncr_lane", "free");
    fighters[0]!.label = "HEAVY (LMG)";
    fighters[0]!.loadout = "ncr_lmg";
    fighters[1]!.label = "MARKSMAN";
    fighters[1]!.stage = "terrace_ramp";
    fighters[1]!.entryMark = "terrace_entry";
    fighters[1]!.loadout = "ncr_marksman";
    fighters[2]!.label = "FLANKER (Carbine)";
    fighters[2]!.loadout = "ncr_carbine";
    return {
      name: "Arena A — Combined Arms (LMG + Terrace Marksman + Carbine Flanker)",
      arena: "arena_a",
      durationSec,
      openingLine: { role: "a1", text: "[HEAVY] Suppressing with the LMG!", secs: 4 },
      fighters,
      phases: [
        { atSec: 3.5, role: "a2", moveToMark: "terrace_fire", mode: "guard", callout: "[MARKSMAN] Locking high-ground overwatch!" },
        { atSec: 3.5, role: "a3", moveToMark: "east_flank", mode: "run", plantAtDist: 150, callout: "[FLANKER] Pushing the east lane!", plantCallout: "[FLANKER] On their flank!" },
      ],
    };
  }
  if (preset === "canonical_4v4") {
    return {
      name: "Arena A — Canonical 4v4 Live Rounds (NCR Patrol vs Vault 19 Convict Crew)",
      arena: "arena_a",
      sideAName: "NCR Mojave Patrol",
      sideBName: "Vault 19 Convict Crew",
      durationSec: Math.max(durationSec, 60),
      immortal: false,
      openingLine: { role: "a1", text: "Contact south! Spread out behind the wrecks — take 'em down!", secs: 4 },
      fighters: [
        // Side A: NCR Mojave Patrol (385 total HP, avg Guns 55.5, 10 DT) — 4 distinct Wasteland Signs & Aspects
        {
          role: "a1", label: "Cpl. Vance", side: "A", base: "VarNCRTrooper",
          charId: "ncr_vance", sign: "bighorner", aspect: "line_anchor", level: 6,
          bio: "Veteran NCR corporal from Shady Sands; two tours on the I-15 and refuses to leave a rookie behind.",
          stage: "north_4", entryMark: "ncr_wall", heading: 180,
          loadout: "ncr_marksman", armor: "ArmorNVNCRTrooper", weapon: "WeapNVMarksmanCarbine", ammo: "Ammo556mm", ammoCount: 300,
          hp: 115, guns: 68, per: 6, agi: 6, end: 6, stance: "free",
        },
        {
          role: "a2", label: "Pvt. Hollis", side: "A", base: "VarNCRTrooper",
          charId: "ncr_hollis", sign: "brahmin", aspect: "caravan_guard", level: 5,
          bio: "Heavy-weapons trooper hauling a 20-pound LMG; grumbles about his knees and holds the lane anyway.",
          stage: "north_1", entryMark: "ncr_car", heading: 180,
          loadout: "ncr_lmg", armor: "ArmorNVNCRTrooperBandoleer", weapon: "WeapNVLightMachineGun", ammo: "Ammo556mm", ammoCount: 600,
          hp: 105, guns: 58, per: 5, agi: 5, end: 7, stance: "free",
        },
        {
          role: "a3", label: "Pvt. Ramirez", side: "A", base: "VarNCRTrooper",
          charId: "ncr_ramirez", sign: "coyote", aspect: "dust_gunslinger", level: 4,
          bio: "Freeside scrapper who enlisted for three hots and a cot; talks trash the second the shooting starts.",
          stage: "north_2", entryMark: "ncr_east", heading: 180,
          loadout: "ncr_rifle", armor: "ArmorNVNCRTrooper", weapon: "WeapNVServiceRifle", ammo: "Ammo556mm", ammoCount: 300,
          hp: 90, guns: 54, per: 5, agi: 5, end: 5, stance: "free",
        },
        {
          role: "a4", label: "Pvt. Reyes", side: "A", base: "VarNCRTrooper",
          charId: "ncr_reyes", sign: "gecko", aspect: "tunnel_rat", level: 2,
          bio: "Nineteen-year-old draftee fresh off the train from Boneyard; first real gunfight and terrified of dying in the dirt.",
          stage: "north_3", entryMark: "ncr_lane", heading: 180,
          loadout: "ncr_rifle", armor: "ArmorNVNCRTrooperFaceWrap", weapon: "WeapNVServiceRifle", ammo: "Ammo556mm", ammoCount: 240,
          hp: 75, guns: 42, per: 4, agi: 5, end: 4, stance: "free",
        },
        // Side B: Vault 19 / NCRCF Convict War Party (395 total HP, avg Guns 57.5, avg DT 9.5) — 4 distinct Wasteland Signs & Aspects
        {
          role: "b1", label: "Eddie 'Iron'", side: "B", base: "VarPowderGangerAll",
          charId: "v19_eddie", sign: "deathclaw", aspect: "wrecking_crew", level: 6,
          bio: "Hulking NCRCF breakout leader in riveted metal plate; treats NCR patrols like bloodsport.",
          stage: "south_1", entryMark: "pg_car_w", heading: 0,
          loadout: "pg_rifle", armor: "ArmorMetal", weapon: "WeapNVAssaultCarbine", ammo: "Ammo5mm", ammoCount: 600,
          hp: 130, guns: 64, per: 5, agi: 5, end: 7, stance: "free",
        },
        {
          role: "b2", label: "Machete Pete", side: "B", base: "VarPowderGangerAll",
          charId: "v19_pete", sign: "nightstalker", aspect: "ridge_spotter", level: 5,
          bio: "Quiet Vault 19 rifleman who grew up hunting in the sulfur flats; prefers clean angles over loud talk.",
          stage: "south_2", entryMark: "pg_car_e", heading: 0,
          loadout: "pg_rifle", armor: "ArmorLeatherReinforced", weapon: "WeapHuntingRifle", ammo: "Ammo308", ammoCount: 160,
          hp: 95, guns: 62, per: 7, agi: 5, end: 5, stance: "free",
        },
        {
          role: "b3", label: "Slick Tommy", side: "B", base: "VarPowderGangerAll",
          charId: "v19_tommy", sign: "cazador", aspect: "swarm_sprayer", level: 4,
          bio: "Jet-twitchy highway runner spraying a 9mm SMG; laughs loud when rounds fly and never sits still.",
          stage: "south_3", entryMark: "pg_east", heading: 0,
          loadout: "pg_rifle", armor: "ArmorLeather", weapon: "WeapNV9mmSubmachineGun", ammo: "Ammo9mm", ammoCount: 600,
          hp: 85, guns: 54, per: 5, agi: 7, end: 5, stance: "free",
        },
        {
          role: "b4", label: "Buster", side: "B", base: "VarPowderGangerAll",
          charId: "v19_buster", sign: "radscorpion", aspect: "carapace_bruiser", level: 4,
          bio: "Bitter ex-railroad powder monkey who did five years in NCRCF; hates the Bear with a cold, patient grudge.",
          stage: "south_4", entryMark: "pg_south_w", heading: 0,
          loadout: "pg_rifle", armor: "ArmorLeatherReinforced", weapon: "WeapNVTrailCarbine", ammo: "Ammo44magnum", ammoCount: 180,
          hp: 85, guns: 50, per: 5, agi: 5, end: 5, stance: "free",
        },
      ],
      phases: [],
    };
  }
  if (preset === "caravan_ambush") {
    return {
      name: "Highway 93 — The Heavy Run (4 Caravan Guards & 2 Pack Brahmin vs 8 Great Khans)",
      arena: "highway_93",
      sideAName: "Crimson Caravan",
      sideBName: "Great Khans",
      staging: "run_in",
      approachMaxSec: 13.5,
      respectNeutralAssets: true,
      gameHour: 16.5,
      durationSec: Math.max(durationSec, 75),
      immortal: false,
      openingExchange: [
        { atSec: 3.5, role: "a4", text: "Quiet stretch past the 188... Bessie's straps are holding, Carla.", secs: 3.5, duringApproach: true },
        { atSec: 0, role: "b1", text: "Nobody moves! Four guards, two fat brahmin — drop the Stealth Boys and thank your Freeside friend!", secs: 4 },
      ],
      fighters: [
        // ---- Side A: 4 Crimson Caravan Guards (2 women, 2 men — walking in from East/viewer-side along Highway 93) ----
        {
          role: "a1", label: "Carla Mercer", side: "A", base: "CrimsonCaravanGuardCF",
          charId: "cc_carla", sign: "bighorner", aspect: "line_anchor", level: 6,
          bio: "Veteran Crimson Caravan captain running the 188-to-Boulder haul; fiercely protective of her crew and brahmin, and already uneasy about Mina's missed shift two days ago.",
          privateMemory: [
            "This haul is unusually fat — Stealth Boys, Super Stimpaks, and 450 caps in Bessie's freight bags. Only the 188 clerk and your crew should know the schedule.",
            "Mina missed her shift two days ago claiming bad gecko meat, yet she looked pale and jittery when she came back from Freeside.",
          ],
          stage: "car_stg_carla", entryMark: "car_boss", heading: 243, approachPkg: "walk",
          loadout: "caravan_rifle", faction: "CrimsonCaravanFactionNV",
          hp: 140, guns: 70, stance: "free",
          inventory: [
            { item: "Stimpak", count: 3 },
            { item: "NVDoctorBag", count: 1 },
            { item: "WaterPurified", count: 2 },
            { item: "SSBottleFull", count: 1 },
            { item: "CaravanLunch", count: 1 },
            { item: "Caps001", count: 120 },
          ],
        },
        {
          role: "a2", label: "Darius Cole", side: "A", base: "CrimsonCaravanGuardAAMTemplate",
          charId: "cc_darius", sign: "brahmin", aspect: "caravan_guard", level: 5,
          bio: "Weary Crimson Caravan point-man with a hunting shotgun; steps between trouble and the pack animals, knows Freeside sharks chew up desperate people.",
          privateMemory: [
            "You noticed Mina stashing extra RadAway in her coat before leaving the 188, and you know she owes caps in Freeside — you kept quiet hoping she'd sort it out herself.",
          ],
          stage: "car_stg_point", entryMark: "car_point", heading: 243, approachPkg: "walk",
          loadout: "caravan_shotgun", armor: "ArmorCombat", faction: "CrimsonCaravanFactionNV",
          hp: 135, guns: 66, stance: "free",
          inventory: [
            { item: "Stimpak", count: 3 },
            { item: "WaterPurified", count: 2 },
            { item: "SSBottleFull", count: 1 },
            { item: "CaravanLunch", count: 1 },
            { item: "BrahminSteak", count: 1 },
            { item: "Caps001", count: 85 },
          ],
        },
        {
          role: "a3", label: "Mina Reyes", side: "A", base: "CrimsonCaravanGuardHF",
          charId: "cc_mina", sign: "coyote", aspect: "dust_gunslinger", level: 5,
          bio: "Sharp-tongued caravan flanker with a .44 Trail Carbine; ran up a bad Freeside debt, got coerced into a dirty glowing-ghoul basement salvage job to pay the vig, and lied to Carla about why she missed work.",
          privateMemory: [
            "You did NOT sell out the caravan — you kept a copied freight manifest in your pack just to prove to your Freeside bookie a fat payday was coming Friday.",
            "You got severe rad sickness hauling a leaking salvage crate for the bookie, passed out in a flophouse, and missed your shift; you suspect his runner rifled your bag while you were out cold.",
            "Your coat and boots still carry faint rad dust and you're hiding four bags of RadAway so Carla won't ask questions.",
          ],
          stage: "car_stg_mina", entryMark: "car_flank", heading: 243, approachPkg: "walk",
          loadout: "caravan_carbine", helmet: "OutfitWastelandMerchantHat", faction: "CrimsonCaravanFactionNV",
          hp: 120, guns: 58, stance: "free",
          inventory: [
            { item: "Stimpak", count: 2 },
            { item: "RadAway", count: 4 },
            { item: "WaterPurified", count: 2 },
            { item: "SSBottleFull", count: 1 },
            { item: "CaravanLunch", count: 1 },
            { item: "Caps001", count: 40 },
          ],
        },
        {
          role: "a4", label: "Toby Marsh", side: "A", base: "CrimsonCaravanGuardCM",
          charId: "cc_toby", sign: "gecko", aspect: "scrap_tinker", level: 4,
          bio: "Young quartermaster-guard who packed Bessie and Dusty and keeps the rifles oiled; nervous under fire and terrified of losing the locked freight.",
          privateMemory: [
            "You personally strapped two Stealth Boys, medical crates, and 450 caps onto Bessie and Dusty — nobody outside the yard was supposed to know what was inside.",
            "A stranger bumped right past Mina at the 188 Trading Post this morning holding a clicking pocket box; you thought it was a broken radio at the time.",
          ],
          stage: "car_stg_toby", entryMark: "car_qm", heading: 243, approachPkg: "walk",
          loadout: "caravan_laser", faction: "CrimsonCaravanFactionNV",
          hp: 110, energyWeapons: 58, stance: "free",
          inventory: [
            { item: "Stimpak", count: 2 },
            { item: "NVDoctorBag", count: 1 },
            { item: "NVRepairKit", count: 1 },
            { item: "WaterPurified", count: 2 },
            { item: "CaravanLunch", count: 1 },
            { item: "Caps001", count: 55 },
          ],
        },
        // ---- Side A Non-Combatant Caravan Assets: 2 Live Pack Brahmin with Full Cargo (neutral to both sides — valued prize!) ----
        {
          role: "asset_freight", label: "Bessie (Freight)", side: "A", base: "CrBrahminPackA",
          charId: "cc_bessie", sign: "brahmin", nonCombatant: true,
          stage: "car_stg_bessie", entryMark: "brahmin_freight", heading: 243, approachPkg: "walk",
          loadout: "brahmin_pack", faction: "CrimsonCaravanAnimalFaction", hp: 280, dt: 4,
          inventory: [
            { item: "Caps001", count: 450 },
            { item: "PrewarMoney", count: 35 },
            { item: "StealthBoy", count: 2 },
            { item: "NVRepairKit", count: 4 },
            { item: "CigaretteCarton", count: 6 },
            { item: "PreWarBook", count: 4 },
            { item: "FissionBattery", count: 3 },
            { item: "CaravanLunch", count: 6 },
            { item: "NVStarBottleCap", count: 2 },
          ],
        },
        {
          role: "asset_water", label: "Dusty (Water/Meds)", side: "A", base: "CrBrahminWater",
          charId: "cc_dusty", sign: "brahmin", nonCombatant: true,
          stage: "car_stg_dusty", entryMark: "brahmin_water", heading: 243, approachPkg: "walk",
          loadout: "brahmin_pack", faction: "CrimsonCaravanAnimalFaction", hp: 280, dt: 4,
          inventory: [
            { item: "WaterPurified", count: 18 },
            { item: "SSBottleFull", count: 12 },
            { item: "Stimpak", count: 10 },
            { item: "NVSuperStimpak", count: 3 },
            { item: "NVDoctorBag", count: 4 },
            { item: "RadAway", count: 6 },
            { item: "Morphine", count: 4 },
            { item: "BrahminSteak", count: 4 },
          ],
        },
        // ---- Side B: 8 Great Khans (intercepting from off-screen South pylon & West-SW roadblock at t=9.0s) ----
        {
          role: "b1", label: "Vex 'Red-Eye'", side: "B", base: "VES09GreatKhanCM",
          charId: "gk_vex", sign: "deathclaw", aspect: "wrecking_crew", level: 6,
          bio: "Hard-eyed Great Khan warband leader running the Boulder City corridor; bought a stolen Crimson Caravan manifest from a Freeside bookie's runner.",
          privateMemory: [
            "A Freeside bookie's runner sold you a copied manifest lifted off a rad-sick caravan guard: four guards, two loaded brahmin, Stealth Boys and meds.",
            "Your spotter at the 188 confirmed the exact crew when his pocket Geiger counter clicked hot brushing past the dark-haired female guard's pack.",
          ],
          stage: "khan_stg_lead", entryMark: "khan_lead", heading: 0, approachPkg: "run", approachDelaySec: 8.0,
          loadout: "khan_boss", helmet: "HelmetNVGKSpike", faction: "GreatKhansFactionNV",
          hp: 130, guns: 64, stance: "free",
          inventory: [
            { item: "Stimpak", count: 2 },
            { item: "NVHydra", count: 1 },
            { item: "Psycho", count: 1 },
            { item: "Whiskey", count: 1 },
            { item: "Caps001", count: 55 },
          ],
        },
        {
          role: "b2", label: "Rhea", side: "B", base: "VES09GreatKhanAF",
          charId: "gk_rhea", sign: "radscorpion", aspect: "carapace_bruiser", level: 5,
          bio: "Bitter Great Khan veteran holding the roadblock with a .308 hunting rifle; still carries a grudge against every NCR-backed caravan since Bitter Springs.",
          privateMemory: [
            "Vex paid good caps for the Freeside tip on this Crimson Caravan run; drop the guards and take the meds back to Red Rock.",
          ],
          stage: "khan_stg_road", entryMark: "khan_road", heading: 345, approachPkg: "run", approachDelaySec: 8.0,
          loadout: "khan_rifle", armor: "ArmorNVGKSoldier", faction: "GreatKhansFactionNV",
          hp: 115, guns: 60, stance: "free",
          inventory: [
            { item: "Stimpak", count: 1 },
            { item: "Jet", count: 1 },
            { item: "Buffout", count: 1 },
            { item: "IguanaOnAStick", count: 1 },
            { item: "Caps001", count: 40 },
          ],
        },
        {
          role: "b3", label: "Jett", side: "B", base: "VRRCGreatKhanInitCM3",
          charId: "gk_jett", sign: "cazador", aspect: "swarm_sprayer", level: 4,
          bio: "Twitchy Khan flanker spraying a 9mm SMG from the east brush; wired on Jet and laughing.",
          stage: "khan_stg_e1", entryMark: "khan_flank_e1", heading: 300, approachPkg: "run", approachDelaySec: 8.0,
          loadout: "khan_skirmisher", armor: "ArmorNVGKArmored", faction: "GreatKhansFactionNV",
          hp: 95, guns: 54, stance: "free",
          inventory: [
            { item: "Jet", count: 2 },
            { item: "Stimpak", count: 1 },
            { item: "Caps001", count: 25 },
          ],
        },
        {
          role: "b4", label: "Sable", side: "B", base: "VRRCGreatKhanInitHF",
          charId: "gk_sable", sign: "coyote", aspect: "dust_gunslinger", level: 4,
          bio: "Fast-talking Khan skirmisher working a Cowboy Repeater along the western roadblock shoulder.",
          stage: "khan_stg_w2", entryMark: "khan_flank_e2", heading: 75, approachPkg: "run", approachDelaySec: 8.0,
          loadout: "khan_skirmisher", weapon: "WeapNVCowboyRepeater", ammo: "Ammo357Magnum", ammoCount: 70,
          armor: "ArmorNVGKArmored", faction: "GreatKhansFactionNV",
          hp: 95, guns: 54, stance: "free",
          inventory: [
            { item: "Jet", count: 1 },
            { item: "Whiskey", count: 1 },
            { item: "Caps001", count: 30 },
          ],
        },
        {
          role: "b5", label: "Kip", side: "B", base: "VRRCGreatKhanInitAAM2",
          charId: "gk_kip", sign: "bloatfly", aspect: "loudmouth_gunner", level: 3,
          bio: "Mouthy young Khan initiate cutting off the west road ahead with a Caravan Shotgun; loud until bullets fly back.",
          stage: "khan_stg_w1", entryMark: "khan_flank_w", heading: 70, approachPkg: "run", approachDelaySec: 8.0,
          loadout: "khan_skirmisher", weapon: "WeapNVCaravanShotgun", ammo: "Ammo20Ga", ammoCount: 50,
          armor: "ArmorNVGKArmored", faction: "GreatKhansFactionNV",
          hp: 90, guns: 50, stance: "free",
          inventory: [
            { item: "Jet", count: 1 },
            { item: "IguanaOnAStick", count: 1 },
            { item: "Caps001", count: 20 },
          ],
        },
        {
          role: "b6", label: "Crusher", side: "B", base: "VES09GreatKhanCMb",
          charId: "gk_crusher", sign: "yao_guai", aspect: "iron_maul", level: 4,
          bio: "Heavy-shouldered Khan chem-rusher charging straight into the caravan pocket with a machete.",
          stage: "khan_stg_rush1", entryMark: "khan_rush_1", heading: 20, approachPkg: "run", approachDelaySec: 8.0,
          loadout: "khan_melee", weapon: "WeapNVMachete", armor: "ArmorNVGKArmored", faction: "GreatKhansFactionNV",
          hp: 115, meleeWeapons: 62, stance: "free",
          inventory: [
            { item: "Psycho", count: 1 },
            { item: "Buffout", count: 1 },
            { item: "Stimpak", count: 1 },
            { item: "Caps001", count: 18 },
          ],
        },
        {
          role: "b7", label: "Nyx", side: "B", base: "VRRCInitGreatKhanAAF",
          charId: "gk_nyx", sign: "cazador", aspect: "knife_dart", level: 3,
          bio: "Reckless Khan blade-runner sprinting through crossfire with a nail board to break the guards' cover.",
          stage: "khan_stg_rush2", entryMark: "khan_rush_2", heading: 335, approachPkg: "run", approachDelaySec: 8.0,
          loadout: "khan_melee", weapon: "WeapNailBoard", armor: "ArmorNVGKArmored", faction: "GreatKhansFactionNV",
          hp: 95, meleeWeapons: 58, stance: "free",
          inventory: [
            { item: "Jet", count: 2 },
            { item: "Psycho", count: 1 },
            { item: "Caps001", count: 15 },
          ],
        },
        {
          role: "b8", label: "Corvus", side: "B", base: "VRRCGreatKhanArmoryCM",
          charId: "gk_corvus", sign: "nightstalker", aspect: "ridge_spotter", level: 4,
          bio: "Quiet Khan spotter swinging onto the southwest rise with a varmint rifle, picking off anyone who leaves cover.",
          stage: "khan_stg_ridge", entryMark: "khan_ridge", heading: 45, approachPkg: "run", approachDelaySec: 8.0,
          loadout: "khan_rifle", weapon: "WeapNVVarmintRifle", ammo: "Ammo556mm", ammoCount: 65,
          armor: "ArmorNVGKSuit", faction: "GreatKhansFactionNV",
          hp: 90, guns: 56, stance: "free",
          inventory: [
            { item: "Stimpak", count: 1 },
            { item: "WaterPurified", count: 1 },
            { item: "Caps001", count: 35 },
          ],
        },
      ],
      phases: [],
    };
  }
  return null;
}

export const PRESET_NAMES = ["hold", "high_ground", "east_flank", "mixed_roles", "canonical_4v4", "caravan_ambush"] as const;

const LIMB_AVS = [
  "PerceptionCondition",
  "EnduranceCondition",
  "LeftAttackCondition",
  "RightAttackCondition",
  "LeftMobilityCondition",
  "RightMobilityCondition",
];
const LIMB_NAMES = ["head", "torso", "left arm", "right arm", "left leg", "right leg"];

interface PoolState {
  boot: string;
  arenaId: string;
  markers: Map<string, { id: string; pos: V3 }>;
  /** Actors keyed by `${role}:${base}` so reusing the same scenario spawns zero new actors. */
  actors: Map<string, { id: string; base: string; loadout: string | null; disabled: boolean }>;
}

export interface FirefightDeps {
  game: Game;
  world?: WorldLog;
  lines?: Lines;
  charMem?: CharacterMemory;
  mindConfig?: string;
  beatFn?: (input: CombatBeatInput) => Promise<CombatBeatOutput>;
  reflectFn?: (input: BattleReflectionInput) => Promise<BattleReflectionOutput>;
  /** Optional window screenshot hook for automatic cinematic & telemetry capture (self-improvement archive). */
  shot?: (file: string) => Promise<{ ok: boolean; err?: string }>;
  dataDir: string;
  bootId: () => string;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  onEvent?: (ev: Record<string, unknown>) => void;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const slugId = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") || "fighter";

function fighterCharId(spec: FighterSpec): string {
  return spec.charId || `ff_${spec.role}_${slugId(spec.label)}`;
}

function fighterSign(spec: FighterSpec, charId: string): WastelandSign {
  return getSign(spec.sign) ?? signFor(charId);
}

/** Format a compact, readable scoreboard + experienced-battle beats & survivor journals. */
export function formatRun(r: FirefightRun): string {
  const modeTag = r.immortal ? "immortal" : `LIVE ROUNDS${r.winner ? ` — WINNER: Side ${r.winner}` : ""}`;
  const head = `${r.name} (${r.id}): ${r.status} [${modeTag}]${r.elapsedSec !== null ? ` in ${r.elapsedSec}s` : ""}${r.error ? ` — ${r.error}` : ""}`;
  if (r.status === "error" && !r.fighters.length) return head;
  const lines = [
    head,
    `  Side A (${r.survivorsA} alive) dmg taken: ${r.sideA.dmgTaken} (${r.sideB.hitsDealt} hits, ${r.sideA.dmgPerHitTaken ?? "-"} d/h) | Side B (${r.survivorsB} alive) dmg taken: ${r.sideB.dmgTaken} (${r.sideA.hitsDealt} hits, ${r.sideB.dmgPerHitTaken ?? "-"} d/h) | ratio B/A: ${r.ratioBOverA ?? "inf"}x`,
    `  CoverMap: max ${r.maxCoverReserved} reserved (mean ${r.meanCoverReserved}) | FF: ${r.friendlyFire}, stray: ${r.strayHits}, noise: ${r.noiseBursts}`,
  ];
  for (const f of r.fighters) {
    const signObj = getSign(f.sign);
    const signTag = signObj ? signObj.name.replace(/^The /, "") : f.sign;
    const life = f.alive ? `ALIVE ${f.hpEnd}/${f.hpStart}` : `DEAD @${f.deathSec ?? "?"}s${f.killer ? ` by ${f.killer}` : ""}`;
    const tag = f.nonCombatant ? `ASSET-${f.side}` : f.side;
    lines.push(
      `  [${tag}] ${f.label.padEnd(18)} <${signTag.padEnd(12)}> (${f.dt ?? "?"} DT, G${f.guns ?? "?"}): ${life.padEnd(24)} | dealt ${String(f.hitsDealt).padStart(3)}h, taken ${String(f.hitsTaken).padStart(3)}h, dmg ${String(f.dmgTaken).padStart(5)}, kills ${f.kills}` +
        (f.maneuverMinDist !== null ? `, maneuver ${f.maneuverMinDist}u${f.maneuverArrivedSec !== null ? ` @${f.maneuverArrivedSec}s` : ""}` : ""),
    );
  }
  if (r.beats.length) {
    lines.push("  Mid-Battle Thoughts & Shouts:");
    for (const b of r.beats) {
      lines.push(`    @${b.atSec}s ${b.label} (${b.sign}, ${b.kind} / ${b.emotion}): thinks "${b.thought}"${b.says ? ` | shouts "${b.says}"` : ""}`);
    }
  }
  if (r.reflections.length) {
    lines.push("  Survivor Journals:");
    for (const ref of r.reflections) {
      const rels = ref.relationships.length
        ? ` [bonds: ${ref.relationships.map((x) => `${x.who} ${x.delta >= 0 ? "+" : ""}${x.delta}`).join(", ")}]`
        : "";
      lines.push(`    ${ref.label} (${ref.sign}) — mood: ${ref.mood}${rels}`);
      lines.push(`      "${ref.journal}"`);
    }
  }
  if (r.shots.length) {
    lines.push(`  Captured Frames (${r.shots.length}): ${r.shots.map((s) => `${s.tag}@${s.atSec}s (${path.basename(s.file)})`).join(", ")}`);
  }
  if (r.diagnostics.length) {
    lines.push(`  Diagnostics: ${r.diagnostics.join(" | ")}`);
  }
  return lines.join("\n");
}

/** Automatic self-improvement diagnostics computed after every firefight run. Pure. */
export function diagnoseRun(r: FirefightRun): string[] {
  const notes: string[] = [];
  // 1. Check for overlapping HUD-displayed shouts within 1.5 s on the same side
  const sideByRole = new Map(r.fighters.map((f) => [f.role, f.side]));
  const spoken = r.beats.filter((b) => !!b.says && b.shownOnHud !== false).sort((a, b) => a.atSec - b.atSec);
  let overlaps = 0;
  for (let i = 1; i < spoken.length; i++) {
    const prev = spoken[i - 1]!;
    const cur = spoken[i]!;
    if (sideByRole.get(prev.role) === sideByRole.get(cur.role) && Math.abs(cur.atSec - prev.atSec) < 1.5) overlaps++;
  }
  if (overlaps > 0) notes.push(`subtitle overlap risk (${overlaps} same-side shouts <1.5s apart)`);

  // 2. Check for early Pack Brahmin / asset deaths (< 5s)
  for (const f of r.fighters) {
    if (f.nonCombatant && !f.alive && f.deathSec !== null && f.deathSec < 5) {
      notes.push(`asset "${f.label}" died very early (@${f.deathSec}s)`);
    }
  }

  // 3. Check for zero-hit combatants who survived >= 10 s
  const zeroHit = r.fighters.filter(
    (f) => !f.nonCombatant && f.hitsDealt === 0 && (f.alive || (f.deathSec !== null && f.deathSec >= 10)),
  );
  if (zeroHit.length) notes.push(`0-hit combatants (>=10s up): ${zeroHit.map((f) => f.label).join(", ")}`);

  // 4. Duration / straggler check
  if (!r.immortal && r.elapsedSec !== null) {
    if (r.elapsedSec < 8) notes.push(`very short live fight (${r.elapsedSec}s)`);
    else if (r.elapsedSec >= r.durationSec - 1 && r.survivorsA > 0 && r.survivorsB > 0) {
      notes.push(`hit time cap (${r.elapsedSec}s) with ${r.survivorsA}v${r.survivorsB} still up`);
    }
  }

  // 5. Visual capture health
  if (r.shots.length === 0) notes.push("no screenshots captured (keep FNV window in front during run)");
  return notes;
}

/** Write a self-improvement Markdown review report alongside run JSON & screenshots. */
function writeRunReport(r: FirefightRun, outDir: string) {
  const md: string[] = [
    `# ${r.name} (\`${r.id}\`)`,
    "",
    `- **Status:** ${r.status} | **Mode:** ${r.immortal ? "Immortal" : `Live Rounds (Winner: ${r.winner ?? "?"})`} | **Elapsed:** ${r.elapsedSec ?? "?"}s`,
    `- **Score:** Side A (${r.survivorsA} alive, ${r.sideA.dmgTaken} dmg taken, ${r.sideA.hitsDealt} hits dealt) vs Side B (${r.survivorsB} alive, ${r.sideB.dmgTaken} dmg taken, ${r.sideB.hitsDealt} hits dealt) | **Ratio B/A:** ${r.ratioBOverA ?? "inf"}x`,
    `- **Telemetry:** CoverMap max ${r.maxCoverReserved} (mean ${r.meanCoverReserved}) | FF ${r.friendlyFire} | stray ${r.strayHits} | noise ${r.noiseBursts}`,
    `- **Diagnostics:** ${r.diagnostics.length ? r.diagnostics.join("; ") : "clean (no warnings)"}`,
    "",
    "## Roster",
    "| Side | Fighter | Sign | Aspect | DT | Status | Dealt | Taken | Dmg | Kills |",
    "| :--- | :--- | :--- | :--- | ---: | :--- | ---: | ---: | ---: | ---: |",
  ];
  for (const f of r.fighters) {
    const life = f.alive ? `ALIVE ${f.hpEnd}/${f.hpStart}` : `DEAD @${f.deathSec ?? "?"}s${f.killer ? ` by ${f.killer}` : ""}`;
    md.push(`| ${f.nonCombatant ? `ASSET-${f.side}` : f.side} | ${f.label} | ${f.sign} | ${f.aspect ?? "-"} | ${f.dt ?? "?"} | ${life} | ${f.hitsDealt} | ${f.hitsTaken} | ${f.dmgTaken} | ${f.kills} |`);
  }
  if (r.shots.length) {
    md.push("", "## Captured Frames");
    for (const s of r.shots) {
      md.push(`- **${s.tag}** (@${s.atSec}s): \`${path.relative(outDir, s.file).replace(/\\/g, "/")}\``);
    }
  }
  if (r.beats.length) {
    md.push("", "## Mid-Battle Thoughts & Shouts");
    for (const b of r.beats) {
      md.push(`- **@${b.atSec}s ${b.label}** (\`${b.sign}\`, ${b.kind} / ${b.emotion}, stress ${b.stress}, morale ${b.morale}): *${b.thought}*${b.says ? ` — **"${b.says}"**` : ""}`);
    }
  }
  if (r.reflections.length) {
    md.push("", "## Survivor Journals");
    for (const ref of r.reflections) {
      const bonds = ref.relationships.map((x) => `${x.who} ${x.delta >= 0 ? "+" : ""}${x.delta} (${x.reason})`).join("; ");
      md.push(`### ${ref.label} (\`${ref.sign}\`) — *${ref.mood}*`, `> ${ref.journal}`, ...(bonds ? [`- **Bonds:** ${bonds}`] : []), "");
    }
  }
  fs.writeFileSync(path.join(outDir, `${r.id}-report.md`), md.join("\n") + "\n");
}

/** Tabulate hits from WorldLog entries since `sinceMs` for a given set of fighter FormIDs. Pure. */
export function tabulateHits(
  entries: { at: number; kind: string; actor?: { ref?: string; name?: string | null } | null; other?: { ref?: string; name?: string | null } | null }[],
  sinceMs: number,
  refSet: Set<string>,
  sideByRef: Map<string, "A" | "B">,
) {
  const by: Record<string, number> = {};
  const on: Record<string, number> = {};
  let ff = 0;
  let stray = 0;
  let noise = 0;
  for (const e of entries) {
    if (e.at < sinceMs) continue;
    const aRef = e.actor?.ref?.toUpperCase();
    if (e.kind === "noise" && aRef && refSet.has(aRef)) noise++;
    if (e.kind !== "hit") continue;
    const atk = e.other?.ref?.toUpperCase();
    const vic = aRef;
    if (!atk || !refSet.has(atk)) continue;
    if (vic && refSet.has(vic)) {
      by[atk] = (by[atk] ?? 0) + 1;
      on[vic] = (on[vic] ?? 0) + 1;
      if (sideByRef.get(atk) && sideByRef.get(atk) === sideByRef.get(vic)) ff++;
    } else {
      stray++;
    }
  }
  return { by, on, ff, stray, noise };
}

export class FirefightManager {
  private readonly d: FirefightDeps;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => number;
  private readonly outDir: string;
  private readonly poolFile: string;
  private pool: PoolState | null = null;
  private running: FirefightRun | null = null;
  private runs: FirefightRun[] = [];
  private seq = 0;

  constructor(deps: FirefightDeps) {
    this.d = deps;
    this.sleep = deps.sleep ?? defaultSleep;
    this.now = deps.now ?? (() => Date.now());
    this.outDir = path.join(deps.dataDir, "firefights");
    this.poolFile = path.join(this.outDir, "pool.json");
    this.loadPoolFromDisk();
  }

  private loadPoolFromDisk() {
    try {
      if (!fs.existsSync(this.poolFile)) return;
      const raw = JSON.parse(fs.readFileSync(this.poolFile, "utf8"));
      if (!raw || typeof raw.boot !== "string" || typeof raw.arenaId !== "string") return;
      this.pool = {
        boot: raw.boot,
        arenaId: raw.arenaId,
        markers: new Map(Object.entries(raw.markers ?? {}) as [string, { id: string; pos: V3 }][]),
        actors: new Map(Object.entries(raw.actors ?? {}) as [string, { id: string; base: string; loadout: string | null; disabled: boolean }][]),
      };
    } catch { /* ignore corrupt/missing pool file */ }
  }

  private savePoolToDisk() {
    try {
      fs.mkdirSync(this.outDir, { recursive: true });
      if (!this.pool) {
        if (fs.existsSync(this.poolFile)) fs.unlinkSync(this.poolFile);
        return;
      }
      const payload = {
        boot: this.pool.boot,
        arenaId: this.pool.arenaId,
        markers: Object.fromEntries(this.pool.markers.entries()),
        actors: Object.fromEntries(this.pool.actors.entries()),
      };
      fs.writeFileSync(this.poolFile, JSON.stringify(payload, null, 2));
    } catch { /* non-fatal */ }
  }

  status() {
    this.syncBoot();
    return {
      arenas: Object.values(ARENAS).map((a) => ({ id: a.id, name: a.name, cell: a.cell, marks: Object.keys(a.marks), stages: Object.keys(a.stage) })),
      presets: [...PRESET_NAMES],
      loadouts: Object.keys(LOADOUTS),
      pool: this.pool
        ? {
            arena: this.pool.arenaId,
            markers: this.pool.markers.size,
            actors: [...this.pool.actors.entries()].map(([key, v]) => ({ key, ref: v.id, base: v.base, loadout: v.loadout, disabled: v.disabled })),
          }
        : null,
      running: this.running ? { id: this.running.id, name: this.running.name, startedAt: this.running.startedAt } : null,
      recent: this.runs.slice(-10).map((r) => ({ id: r.id, name: r.name, status: r.status, ratioBOverA: r.ratioBOverA, maxCoverReserved: r.maxCoverReserved })),
    };
  }

  getRun(id: string): FirefightRun | null {
    if (id === "latest") return this.running ?? this.runs[this.runs.length - 1] ?? null;
    if (this.running?.id === id) return this.running;
    return this.runs.find((r) => r.id === id) ?? null;
  }

  private syncBoot() {
    const b = this.d.bootId();
    if (this.pool && b && this.pool.boot && this.pool.boot !== b) {
      this.pool = null;
      this.savePoolToDisk();
    }
  }

  private async runCmd(line: string) {
    const r = await this.d.game.run(line);
    if (!r.ok) throw new Error(`game.run (${line}): ${r.err ?? "failed"}`);
  }

  private async ensurePool(arena: ArenaDef): Promise<PoolState> {
    this.syncBoot();
    if (this.pool && this.pool.arenaId === arena.id) return this.pool;
    this.pool = { boot: this.d.bootId(), arenaId: arena.id, markers: new Map(), actors: new Map() };
    this.savePoolToDisk();
    return this.pool;
  }

  private async ensureMarker(pool: PoolState, name: string, pos: V3): Promise<{ id: string; pos: V3 }> {
    const existing = pool.markers.get(name);
    if (existing) {
      await this.runCmd(`${existing.id}.Enable`).catch(() => {});
      return existing;
    }
    const form = await evalForm(this.d.game, "player.PlaceAtMe XMarker 1 0 0");
    if (!form) throw new Error(`failed to place XMarker for ${name}`);
    const norm = form.id.toUpperCase();
    await evalNum(this.d.game, `${refExpr(norm)}.SetPosEx ${pos[0].toFixed(1)} ${pos[1].toFixed(1)} ${pos[2].toFixed(1)}`).catch(() => {});
    await this.sleep(120);
    const entry = { id: norm, pos };
    pool.markers.set(name, entry);
    this.savePoolToDisk();
    return entry;
  }

  private loadoutSig(spec: FighterSpec): string {
    return JSON.stringify([
      spec.loadout, spec.weapon, spec.ammo, spec.armor, spec.helmet, spec.combatStyle,
      spec.guns, spec.energyWeapons, spec.meleeWeapons, spec.dt, spec.per, spec.agi, spec.end, spec.hp, spec.faction,
      spec.sign, spec.aspect, spec.level, spec.nonCombatant, spec.inventory,
    ]);
  }

  private async ensureActor(pool: PoolState, spec: FighterSpec, stageMk: { id: string; pos: V3 }, stagePos: V3): Promise<{ id: string; fresh: boolean; loadoutChanged: boolean }> {
    const key = `${spec.role}:${spec.base}`;
    const sig = this.loadoutSig(spec);
    const existing = pool.actors.get(key);
    if (existing) {
      if (existing.disabled) {
        // Move to off-camera stagePos BEFORE Enable so pooled actors NEVER flash on camera for even 1 frame!
        await evalNum(this.d.game, `${refExpr(existing.id)}.SetPosEx ${stagePos[0].toFixed(1)} ${stagePos[1].toFixed(1)} ${stagePos[2].toFixed(1)}`).catch(() => {});
        await this.runCmd(`${existing.id}.Enable`);
        existing.disabled = false;
        await evalNum(this.d.game, `${refExpr(existing.id)}.SetPosEx ${stagePos[0].toFixed(1)} ${stagePos[1].toFixed(1)} ${stagePos[2].toFixed(1)}`).catch(() => {});
      }
      // Immediately ghost & calm every pooled actor BEFORE spawning/equipping neighbors so hostile factions
      // can never open fire during multi-actor setup.
      await this.runCmd(`${existing.id}.SetGhost 1`).catch(() => {});
      await this.runCmd(`${existing.id}.SetAV Aggression 0`).catch(() => {});
      await this.runCmd(`${existing.id}.StopCombat`).catch(() => {});
      const isDead = await evalNum(this.d.game, `${refExpr(existing.id)}.GetDead`).catch(() => 0);
      if (isDead === 1) {
        // Use bare `Resurrect` (0 = instant full rebuild), NOT `Resurrect 1` (animated stand-up):
        // Resurrect 1 fails on dismembered corpses and leaves actors frozen dead if SetPosEx interrupts the 2s stand-up.
        await this.runCmd(`${existing.id}.Resurrect`);
        await this.sleep(250);
        await this.runCmd(`${existing.id}.SetGhost 1`).catch(() => {});
        await this.runCmd(`${existing.id}.SetAV Aggression 0`).catch(() => {});
        await this.runCmd(`${existing.id}.StopCombat`).catch(() => {});
        await evalNum(this.d.game, `${refExpr(existing.id)}.SetPosEx ${stagePos[0].toFixed(1)} ${stagePos[1].toFixed(1)} ${stagePos[2].toFixed(1)}`).catch(() => {});
      }
      const loadoutChanged = existing.loadout !== sig || isDead === 1;
      return { id: existing.id, fresh: false, loadoutChanged };
    }
    const form = await evalForm(this.d.game, `${refExpr(stageMk.id)}.PlaceAtMe ${spec.base} 1 0 0`);
    if (!form) throw new Error(`failed to spawn ${spec.base} for ${spec.role}`);
    const norm = form.id.toUpperCase();
    // Immediately ghost, calm & place at exact off-camera stagePos so hostile factions never shoot or pop on camera!
    await this.runCmd(`${norm}.SetGhost 1`).catch(() => {});
    await this.runCmd(`${norm}.SetAV Aggression 0`).catch(() => {});
    await this.runCmd(`${norm}.StopCombat`).catch(() => {});
    await evalNum(this.d.game, `${refExpr(norm)}.SetPosEx ${stagePos[0].toFixed(1)} ${stagePos[1].toFixed(1)} ${stagePos[2].toFixed(1)}`).catch(() => {});
    pool.actors.set(key, { id: norm, base: spec.base, loadout: null, disabled: false });
    this.savePoolToDisk();
    await this.sleep(250);
    return { id: norm, fresh: true, loadoutChanged: true };
  }

  private async applyLoadout(pool: PoolState, spec: FighterSpec, ref: string, build: CharacterBuild | null) {
    const lo = LOADOUTS[spec.loadout];
    if (!lo) throw new Error(`unknown loadout "${spec.loadout}"`);
    const hp = spec.hp ?? 5000;
    const weapon = spec.weapon ?? lo.weapon;
    const ammo = spec.ammo ?? lo.ammo;
    const ammoCount = spec.ammoCount ?? lo.ammoCount ?? 1500;
    const armor = spec.armor ?? lo.armor;
    const combatStyle = spec.combatStyle ?? lo.combatStyle;
    const useBuildStats = !!(build && !spec.nonCombatant && (spec.sign || spec.aspect));
    const guns = spec.guns ?? (useBuildStats ? build!.skills.Guns : lo.guns);
    await this.runCmd(`${ref}.SetAV Aggression 0`);
    await this.runCmd(`${ref}.StopCombat`);
    if (lo.stripInventory) {
      await this.runCmd(`${ref}.RemoveAllItems`);
      await this.sleep(100);
    }
    if (combatStyle) await this.runCmd(`${ref}.SetCombatStyle ${combatStyle}`);
    await this.runCmd(`${ref}.SetAV Health ${hp}`);
    if (lo.stripInventory) {
      if (useBuildStats) {
        for (const k of SPECIAL_KEYS) {
          const override = k === "P" ? spec.per : k === "A" ? spec.agi : k === "E" ? spec.end : undefined;
          await this.runCmd(`${ref}.SetAV ${SPECIAL_AV[k]} ${override ?? build!.special[k]}`);
        }
        for (const sk of COMBAT_SKILLS) {
          if (sk === "Guns") continue; // set below so explicit spec.guns / lo.guns wins
          await this.runCmd(`${ref}.ForceAV ${sk} ${build!.skills[sk]}`);
        }
        await this.runCmd(`${ref}.ForceAV Sneak ${build!.skills.Sneak}`);
      } else {
        await this.runCmd(`${ref}.SetAV Perception ${spec.per ?? 5}`);
        await this.runCmd(`${ref}.SetAV Agility ${spec.agi ?? 5}`);
        await this.runCmd(`${ref}.SetAV Endurance ${spec.end ?? 5}`);
      }
    }
    if (guns !== undefined) await this.runCmd(`${ref}.ForceAV Guns ${guns}`);
    if (spec.energyWeapons !== undefined) await this.runCmd(`${ref}.ForceAV EnergyWeapons ${spec.energyWeapons}`);
    if (spec.meleeWeapons !== undefined) await this.runCmd(`${ref}.ForceAV MeleeWeapons ${spec.meleeWeapons}`);
    if (spec.dt !== undefined) await this.runCmd(`${ref}.ForceAV DamageThreshold ${spec.dt}`);
    if (spec.faction) {
      await this.runCmd(`${ref}.RemoveFromAllFactions`);
      await this.runCmd(`${ref}.AddToFaction ${spec.faction} 1`);
    }
    if (armor) {
      await this.runCmd(`${ref}.AddItem ${armor} 1 1`);
      await this.runCmd(`${ref}.EquipItem ${armor} 1 1`);
    }
    if (spec.helmet) {
      await this.runCmd(`${ref}.AddItem ${spec.helmet} 1 1`);
      await this.runCmd(`${ref}.EquipItem ${spec.helmet} 1 1`);
    }
    if (weapon) {
      await this.runCmd(`${ref}.AddItem ${weapon} 1 1`);
      if (ammo) await this.runCmd(`${ref}.AddItem ${ammo} ${ammoCount} 1`);
      await this.runCmd(`${ref}.EquipItem ${weapon} 1 1`);
    }
    for (const inv of spec.inventory ?? []) {
      if (inv.item && inv.count > 0) await this.runCmd(`${ref}.AddItem ${inv.item} ${inv.count} 1`);
    }
    const entry = pool.actors.get(`${spec.role}:${spec.base}`);
    if (entry) {
      entry.loadout = this.loadoutSig(spec);
      this.savePoolToDisk();
    }
    await this.sleep(80);
  }

  async park(): Promise<{ parkedActors: number; parkedMarkers: number }> {
    this.syncBoot();
    if (!this.pool) return { parkedActors: 0, parkedMarkers: 0 };
    const arena = ARENAS[this.pool.arenaId];
    const fallbackStage = arena ? Object.values(arena.stage)[0] : null;
    let parkedActors = 0;
    for (const a of this.pool.actors.values()) {
      await this.runCmd(`${a.id}.SetGhost 0`).catch(() => {});
      await this.runCmd(`${a.id}.SetRestrained 0`).catch(() => {});
      await this.runCmd(`${a.id}.SetAV Aggression 0`).catch(() => {});
      await this.runCmd(`${a.id}.StopCombat`).catch(() => {});
      await this.runCmd(`${a.id}.StopCombatAlarmOnActor`).catch(() => {});
      await this.runCmd(`${a.id}.RemoveScriptPackage DefaultTravelToLinkedPackage64`).catch(() => {});
      await this.runCmd(`${a.id}.RemoveScriptPackage DefaultPatrolDuringCombatWeaponDrawnRun`).catch(() => {});
      await this.runCmd(`${a.id}.RemoveScriptPackage DefaultGuardLinkedRef512StayAtEdLoc400`).catch(() => {});
      await this.runCmd(`${a.id}.SetLinkedReference`).catch(() => {});
      await this.runCmd(`${a.id}.EvaluatePackage`).catch(() => {});
      if (fallbackStage) {
        await evalNum(this.d.game, `${refExpr(a.id)}.SetPosEx ${fallbackStage[0].toFixed(1)} ${fallbackStage[1].toFixed(1)} ${fallbackStage[2].toFixed(1)}`).catch(() => {});
      }
      parkedActors++;
    }
    await this.sleep(400);
    for (const a of this.pool.actors.values()) {
      await this.runCmd(`${a.id}.Disable`).catch(() => {});
      a.disabled = true;
    }
    let parkedMarkers = 0;
    for (const m of this.pool.markers.values()) {
      await this.runCmd(`${m.id}.Disable`).catch(() => {});
      parkedMarkers++;
    }
    this.savePoolToDisk();
    return { parkedActors, parkedMarkers };
  }

  async run(opts: { preset?: string; scenario?: FirefightScenario; durationSec?: number; parkAfter?: boolean; experience?: boolean }): Promise<FirefightRun> {
    if (this.running) throw new Error(`firefight "${this.running.name}" (${this.running.id}) is already running`);
    const sc = opts.scenario ?? (opts.preset ? presetScenario(opts.preset, opts.durationSec ?? 30) : null);
    if (!sc) throw new Error(`unknown preset "${opts.preset ?? ""}" (valid: ${PRESET_NAMES.join(", ")})`);
    const arena = ARENAS[sc.arena];
    if (!arena) throw new Error(`unknown arena "${sc.arena}"`);

    const id = `ff-${++this.seq}-${this.now().toString(36).slice(-4)}`;
    const immortal = sc.immortal !== false;
    const hasModel = !!(this.d.beatFn || this.d.reflectFn || (this.d.mindConfig && fs.existsSync(this.d.mindConfig)));
    const experienceOn = opts.experience !== false && hasModel;
    const run: FirefightRun = {
      id,
      name: sc.name,
      preset: opts.preset ?? null,
      arena: arena.id,
      immortal,
      status: "running",
      startedAt: this.now(),
      fightStartedAt: null,
      endedAt: null,
      elapsedSec: null,
      durationSec: sc.durationSec,
      winner: null,
      survivorsA: 0,
      survivorsB: 0,
      sideA: { dmgTaken: 0, hitsDealt: 0, dmgPerHitTaken: null },
      sideB: { dmgTaken: 0, hitsDealt: 0, dmgPerHitTaken: null },
      ratioBOverA: null,
      maxCoverReserved: 0,
      meanCoverReserved: 0,
      friendlyFire: 0,
      strayHits: 0,
      noiseBursts: 0,
      phaseLog: [],
      beats: [],
      reflections: [],
      shots: [],
      diagnostics: [],
      fighters: [],
    };
    const sideAName = sc.sideAName ?? "Side A";
    const sideBName = sc.sideBName ?? "Side B";
    const shotDir = path.join(this.outDir, `${run.id}-shots`);
    let shotInFlight = false;
    const captureShot = async (tag: string, atSec: number) => {
      if (!this.d.shot || shotInFlight) return;
      shotInFlight = true;
      try {
        fs.mkdirSync(shotDir, { recursive: true });
        const file = path.join(shotDir, `${String(run.shots.length + 1).padStart(2, "0")}-${tag}.jpg`);
        const res = await this.d.shot(file);
        if (res.ok) run.shots.push({ atSec: Math.round(atSec * 10) / 10, tag, file });
      } catch { /* window may not be in front */ } finally {
        shotInFlight = false;
      }
    };
    this.running = run;
    this.d.onEvent?.({ ev: "firefight.start", id, name: sc.name, arena: arena.id });

    try {
      await this.runCmd("player.SetGhost 1");
      if (sc.gameHour !== undefined) {
        await this.runCmd(`Set GameHour to ${sc.gameHour}`).catch(() => {});
      }
      const pool = await this.ensurePool(arena);

      // 1. Ensure ONLY needed XMarkers (reuse 1 off-camera spawn anchor instead of N stage markers to minimize PlaceAtMe churn!)
      const inPlace = sc.staging === "in_place";
      const entryMarks = new Map<string, { id: string; pos: V3 }>();
      const firstStagePos = Object.values(arena.stage)[0] ?? arena.center;
      const spawnAnchor = inPlace
        ? await this.ensureMarker(pool, "anchor:in_place", arena.center)
        : await this.ensureMarker(pool, "anchor:stage", firstStagePos);
      for (const f of sc.fighters) {
        const ep = arena.marks[f.entryMark];
        if (!ep) throw new Error(`unknown entryMark "${f.entryMark}" in ${arena.id}`);
        if (!inPlace) {
          const sp = arena.stage[f.stage];
          if (!sp) throw new Error(`unknown stage "${f.stage}" in ${arena.id}`);
          if (!entryMarks.has(f.entryMark)) entryMarks.set(f.entryMark, await this.ensureMarker(pool, `mark:${f.entryMark}`, ep));
        } else if (f.stance === "guard") {
          if (!entryMarks.has(f.entryMark)) entryMarks.set(f.entryMark, await this.ensureMarker(pool, `mark:${f.entryMark}`, ep));
        } else {
          // Pure coordinate entry — zero extra XMarker needed for free-stance in_place actors!
          entryMarks.set(f.entryMark, { id: spawnAnchor.id, pos: ep });
        }
      }
      for (const ph of sc.phases) {
        if (ph.moveToMark && !entryMarks.has(ph.moveToMark)) {
          const mp = arena.marks[ph.moveToMark];
          if (!mp) throw new Error(`unknown moveToMark "${ph.moveToMark}" in ${arena.id}`);
          entryMarks.set(ph.moveToMark, await this.ensureMarker(pool, `mark:${ph.moveToMark}`, mp));
        }
      }

      // 2. Spawn or reuse pooled actors (persisted in pool.json across Tower restarts!)
      const byRole = new Map<string, { spec: FighterSpec; ref: string; needsLoadout: boolean }>();
      let anyFresh = false;
      for (const f of sc.fighters) {
        const stagePos = inPlace ? entryMarks.get(f.entryMark)!.pos : arena.stage[f.stage]!;
        const { id: ref, fresh, loadoutChanged } = await this.ensureActor(pool, f, spawnAnchor, stagePos);
        if (fresh) anyFresh = true;
        byRole.set(f.role, { spec: f, ref, needsLoadout: fresh || loadoutChanged });
      }
      // Disable any leftover pooled actors not participating in this scenario
      const activeIds = new Set([...byRole.values()].map((x) => x.ref));
      for (const a of pool.actors.values()) {
        if (!activeIds.has(a.id) && !a.disabled) {
          await this.runCmd(`${a.id}.SetAV Aggression 0`).catch(() => {});
          await this.runCmd(`${a.id}.StopCombat`).catch(() => {});
          await this.runCmd(`${a.id}.Disable`).catch(() => {});
          a.disabled = true;
        }
      }
      if (anyFresh) await this.sleep(600);

      // 3. Resolve Sign-Aspect builds, apply loadouts where fresh or changed, and read verified DT/Guns
      const buildByRef = new Map<string, CharacterBuild>();
      const parity = new Map<string, { dt: number | null; guns: number | null }>();
      for (const { spec, ref, needsLoadout } of byRole.values()) {
        const charId = fighterCharId(spec);
        const sign = fighterSign(spec, charId);
        const build = this.d.charMem
          ? this.d.charMem.ensureBuild(charId, { sign: sign.id, aspect: spec.aspect, level: spec.level }, this.now())
          : rollBuild(sign.id, charId, { aspect: spec.aspect, level: spec.level });
        buildByRef.set(ref, build);
        if (needsLoadout) {
          await this.applyLoadout(pool, spec, ref, build);
        } else if (spec.dt !== undefined) {
          // Re-assert explicit DT (e.g. Pack Brahmin barding) on pool reuse in case engine state drifted across runs
          await this.runCmd(`${ref}.ForceAV DamageThreshold ${spec.dt}`);
        }
        const dt = await evalNum(this.d.game, `${refExpr(ref)}.GetAV DamageThreshold`).catch(() => NaN);
        const guns = await evalNum(this.d.game, `${refExpr(ref)}.GetAV Guns`).catch(() => NaN);
        parity.set(ref, { dt: Number.isFinite(dt) ? dt : null, guns: Number.isFinite(guns) ? guns : null });
      }

      // 4. Stage actors: either directly in place (cut handled in post) or off-camera walk-in / staggered intercept
      const approachPkgName = (spec: FighterSpec) =>
        spec.approachPkg === "walk" ? "DefaultTravelToLinkedPackage64" : "DefaultPatrolDuringCombatWeaponDrawnRun";
      if (inPlace) {
        for (const { spec, ref } of byRole.values()) {
          const em = entryMarks.get(spec.entryMark)!;
          const hp = spec.hp ?? 5000;
          await this.runCmd(`${ref}.SetGhost 1`);
          await this.runCmd(`${ref}.SetRestrained 0`);
          await this.runCmd(`${ref}.SetAV Aggression 0`);
          await this.runCmd(`${ref}.StopCombat`);
          await this.runCmd(`${ref}.StopCombatAlarmOnActor`);
          await this.runCmd(`${ref}.RemoveScriptPackage DefaultTravelToLinkedPackage64`);
          await this.runCmd(`${ref}.RemoveScriptPackage DefaultPatrolDuringCombatWeaponDrawnRun`);
          await this.runCmd(`${ref}.RemoveScriptPackage DefaultGuardLinkedRef512StayAtEdLoc400`);
          await evalNum(this.d.game, `${refExpr(ref)}.SetPosEx ${em.pos[0].toFixed(1)} ${em.pos[1].toFixed(1)} ${em.pos[2].toFixed(1)}`).catch(() => {});
          await this.runCmd(`${ref}.SetAngle Z ${spec.heading}`);
          await this.runCmd(`${ref}.RestoreAV Health ${hp}`);
          for (const av of LIMB_AVS) await this.runCmd(`${ref}.RestoreAV ${av} 100`);
          if (spec.stance === "guard") {
            await this.runCmd(`${ref}.SetLinkedReference ${em.id}`);
            await this.runCmd(`${ref}.AddScriptPackage DefaultGuardLinkedRef512StayAtEdLoc400`);
          } else {
            await this.runCmd(`${ref}.SetLinkedReference`);
          }
          await this.runCmd(`${ref}.EvaluatePackage`);
        }
        await this.sleep(400);
        await captureShot("staged", 0);
        // Optional calm-before-the-storm pre-ambush dialogue exchange while staged in place
        if (sc.openingExchange?.length) {
          const ordered = [...sc.openingExchange].sort((a, b) => a.atSec - b.atSec);
          let prevSec = 0;
          for (let bi = 0; bi < ordered.length; bi++) {
            const beat = ordered[bi]!;
            const waitMs = Math.max(0, Math.round((beat.atSec - prevSec) * 1000));
            if (waitMs > 0) await this.sleep(waitMs);
            prevSec = beat.atSec;
            const speaker = byRole.get(beat.role);
            if (speaker) {
              if (this.d.lines) await this.d.lines.show(speaker.ref, beat.text, (beat.secs ?? 3.5) * 1000).catch(() => {});
              run.phaseLog.push({ atSec: 0, role: beat.role, text: `${speaker.spec.label}: "${beat.text}"` });
              if (bi === ordered.length - 1) {
                await this.sleep(200);
                await captureShot("opening", 0);
              }
            }
          }
          await this.sleep(700);
        }
        for (const { spec, ref } of byRole.values()) {
          await this.runCmd(`${ref}.SetGhost 0`);
          await this.runCmd(`${ref}.RestoreAV Health ${spec.hp ?? 5000}`);
        }
        await this.sleep(200);
      } else {
        const released = new Set<string>();
        const hasDelayed = [...byRole.values()].some(({ spec }) => (spec.approachDelaySec ?? 0) > 0);
        const minDelaySec = hasDelayed
          ? Math.min(...[...byRole.values()].map(({ spec }) => spec.approachDelaySec ?? Infinity).filter((d) => d > 0 && Number.isFinite(d)))
          : 0;
        for (const { spec, ref } of byRole.values()) {
          const sp = arena.stage[spec.stage]!;
          const em = entryMarks.get(spec.entryMark)!;
          const hp = spec.hp ?? 5000;
          const delay = spec.approachDelaySec ?? 0;
          await this.runCmd(`${ref}.SetGhost 1`);
          await this.runCmd(`${ref}.SetAV Aggression 0`);
          await this.runCmd(`${ref}.StopCombat`);
          await this.runCmd(`${ref}.StopCombatAlarmOnActor`);
          await this.runCmd(`${ref}.RemoveScriptPackage DefaultTravelToLinkedPackage64`);
          await this.runCmd(`${ref}.RemoveScriptPackage DefaultPatrolDuringCombatWeaponDrawnRun`);
          await this.runCmd(`${ref}.RemoveScriptPackage DefaultGuardLinkedRef512StayAtEdLoc400`);
          await evalNum(this.d.game, `${refExpr(ref)}.SetPosEx ${sp[0].toFixed(1)} ${sp[1].toFixed(1)} ${sp[2].toFixed(1)}`).catch(() => {});
          await this.runCmd(`${ref}.SetAngle Z ${spec.heading}`);
          await this.runCmd(`${ref}.RestoreAV Health ${hp}`);
          for (const av of LIMB_AVS) await this.runCmd(`${ref}.RestoreAV ${av} 100`);
          await this.runCmd(`${ref}.SetLinkedReference ${em.id}`);
          if (delay > 0) {
            // Hold staggered ambushers cleanly off-camera until their intercept cue!
            await this.runCmd(`${ref}.SetRestrained 1`);
          } else {
            await this.runCmd(`${ref}.SetRestrained 0`);
            await this.runCmd(`${ref}.AddScriptPackage ${approachPkgName(spec)}`);
            released.add(ref);
          }
          await this.runCmd(`${ref}.EvaluatePackage`);
        }

        const approachBeats = (sc.openingExchange ?? []).filter((b) => b.duringApproach).sort((a, b) => a.atSec - b.atSec);
        const arrivalBeats = (sc.openingExchange ?? []).filter((b) => !b.duringApproach).sort((a, b) => a.atSec - b.atSec);
        const firedApproachBeats = new Set<number>();
        let capturedApproach = false;
        let capturedIntercept = false;
        const approachMs = (sc.approachMaxSec ?? 5.5) * 1000;
        const tApp = this.now();
        while (this.now() - tApp < approachMs) {
          await this.sleep(350);
          const appSec = (this.now() - tApp) / 1000;

          // Release any delayed interceptors once their cue arrives
          for (const { spec, ref } of byRole.values()) {
            const delay = spec.approachDelaySec ?? 0;
            if (delay > 0 && !released.has(ref) && appSec >= delay) {
              await this.runCmd(`${ref}.SetRestrained 0`);
              await this.runCmd(`${ref}.AddScriptPackage ${approachPkgName(spec)}`);
              await this.runCmd(`${ref}.EvaluatePackage`);
              released.add(ref);
            }
          }

          // Play mid-approach banter (e.g. Toby's quiet road line while walking in from East)
          for (let bi = 0; bi < approachBeats.length; bi++) {
            const beat = approachBeats[bi]!;
            if (!firedApproachBeats.has(bi) && appSec >= beat.atSec) {
              firedApproachBeats.add(bi);
              const speaker = byRole.get(beat.role);
              if (speaker) {
                if (this.d.lines) await this.d.lines.show(speaker.ref, beat.text, (beat.secs ?? 3.5) * 1000).catch(() => {});
                run.phaseLog.push({ atSec: 0, role: beat.role, text: `${speaker.spec.label}: "${beat.text}"` });
              }
            }
          }

          // Capture mid-approach frames: caravan coming down road before ambush + Khans surging from intercept angle
          if (hasDelayed && !capturedApproach && appSec >= Math.min(5.5, Math.max(2.5, minDelaySec - 2.0))) {
            capturedApproach = true;
            await captureShot("approach", 0);
          }
          if (hasDelayed && !capturedIntercept && appSec >= minDelaySec + 2.2) {
            capturedIntercept = true;
            await captureShot("intercept", 0);
          }

          if (!this.d.game.snapshot) break;
          const sn = await this.d.game.snapshot(false);
          if (!sn.ok || !sn.data) throw new Error(`Stage lost during approach: ${sn.err ?? "no snapshot"}`);
          // Do not terminate early before all delayed ambushers have released!
          if (released.size < byRole.size) continue;
          const snapById = new Map(sn.data.actors.map((a) => [a.form_id.toUpperCase(), a]));
          let maxD = 0;
          for (const { spec, ref } of byRole.values()) {
            const a = snapById.get(ref);
            const mp = entryMarks.get(spec.entryMark)!.pos;
            if (!a || a.pos[0] === null || a.pos[1] === null) { maxD = 9999; continue; }
            const d = Math.hypot(a.pos[0] - mp[0], a.pos[1] - mp[1]);
            if (d > maxD) maxD = d;
          }
          if (maxD < 190) break;
        }

        // 5. Switch to combat stance, fire arrival ambush lines, clear ghosting, and top off HP at t=0
        for (const { spec, ref } of byRole.values()) {
          await this.runCmd(`${ref}.SetRestrained 0`);
          await this.runCmd(`${ref}.RemoveScriptPackage DefaultTravelToLinkedPackage64`);
          await this.runCmd(`${ref}.RemoveScriptPackage DefaultPatrolDuringCombatWeaponDrawnRun`);
          if (spec.stance === "guard") {
            await this.runCmd(`${ref}.AddScriptPackage DefaultGuardLinkedRef512StayAtEdLoc400`);
          } else {
            await this.runCmd(`${ref}.SetLinkedReference`);
          }
          await this.runCmd(`${ref}.EvaluatePackage`);
        }
        if (arrivalBeats.length) {
          let prevSec = 0;
          for (let bi = 0; bi < arrivalBeats.length; bi++) {
            const beat = arrivalBeats[bi]!;
            const waitMs = Math.max(0, Math.round((beat.atSec - prevSec) * 1000));
            if (waitMs > 0) await this.sleep(waitMs);
            prevSec = beat.atSec;
            const speaker = byRole.get(beat.role);
            if (speaker) {
              if (this.d.lines) await this.d.lines.show(speaker.ref, beat.text, (beat.secs ?? 3.5) * 1000).catch(() => {});
              run.phaseLog.push({ atSec: 0, role: beat.role, text: `${speaker.spec.label}: "${beat.text}"` });
              if (bi === arrivalBeats.length - 1) {
                await this.sleep(200);
                await captureShot("opening", 0);
              }
            }
          }
          await this.sleep(450);
        }
        for (const { spec, ref } of byRole.values()) {
          await this.runCmd(`${ref}.SetGhost 0`);
          await this.runCmd(`${ref}.RestoreAV Health ${spec.hp ?? 5000}`);
        }
        await this.sleep(200);
      }

      // 6. Initialize live tracking state & ignite paired combat
      const sn0 = this.d.game.snapshot ? await this.d.game.snapshot(false) : null;
      if (sn0 && (!sn0.ok || !sn0.data)) throw new Error(`Stage lost before combat: ${sn0.err ?? "no snapshot"}`);
      const actor0 = new Map((sn0?.data?.actors ?? []).map((a) => [a.form_id.toUpperCase(), a]));

      const sideA = [...byRole.values()].filter((x) => x.spec.side === "A" && !x.spec.nonCombatant);
      const sideB = [...byRole.values()].filter((x) => x.spec.side === "B" && !x.spec.nonCombatant);
      const sideByRef = new Map<string, "A" | "B">();
      const labelByRef = new Map<string, string>();
      const charIdByLabel = new Map<string, string>();
      const track = new Map<string, {
        spec: FighterSpec;
        charId: string;
        sign: WastelandSign;
        hpStart: number;
        lastHp: number;
        alive: boolean;
        deathSec: number | null;
        killer: string | null;
        killerRef: string | null;
        kills: number;
        lastVictim: string | null;
        lastPos: V3;
        dmgTaken: number;
        distMoved: number;
        maxZ: number | null;
        maneuverTarget: { markId: string; pos: V3; plantAtDist?: number; plantCallout?: string; planted: boolean } | null;
        maneuverMinDist: number | null;
        maneuverArrivedSec: number | null;
        procs: Record<string, number>;
        beatTracker: BeatTracker;
        inFlightBeat: boolean;
      }>();

      for (const { spec, ref } of byRole.values()) {
        const charId = fighterCharId(spec);
        const sign = fighterSign(spec, charId);
        sideByRef.set(ref, spec.side);
        labelByRef.set(ref, spec.label);
        charIdByLabel.set(spec.label.toLowerCase(), charId);
        if (this.d.charMem) {
          this.d.charMem.bind(ref, charId, spec.label, spec.role, this.now());
          this.d.charMem.setPersona(charId, {
            name: spec.label,
            role: spec.role,
            sign: sign.id,
            ...(spec.bio !== undefined ? { bio: spec.bio } : {}),
            ...(spec.voice !== undefined ? { voice: spec.voice } : {}),
          }, this.now());
          if (spec.privateMemory?.length) {
            const existing = new Set(this.d.charMem.episodes(charId, 40).map((e) => e.text));
            for (const line of spec.privateMemory) {
              if (!existing.has(line.trim())) {
                this.d.charMem.remember(charId, line, { importance: 3, kind: "secret", tags: ["seed", "intrigue"], at: this.now() });
              }
            }
          }
        }
        const a = actor0.get(ref);
        const p: V3 = a && a.pos[0] !== null && a.pos[1] !== null && a.pos[2] !== null
          ? [a.pos[0], a.pos[1], a.pos[2]]
          : entryMarks.get(spec.entryMark)!.pos;
        const hp0 = a?.hp ?? (spec.hp ?? 5000);
        track.set(ref, {
          spec,
          charId,
          sign,
          hpStart: hp0,
          lastHp: hp0,
          alive: !(a?.dead),
          deathSec: null,
          killer: null,
          killerRef: null,
          kills: 0,
          lastVictim: null,
          lastPos: p,
          dmgTaken: 0,
          distMoved: 0,
          maxZ: p[2],
          maneuverTarget: null,
          maneuverMinDist: null,
          maneuverArrivedSec: null,
          procs: {},
          beatTracker: newBeatTracker(),
          inFlightBeat: false,
        });
      }

      const initDeadA = [...track.values()].filter((t) => t.spec.side === "A" && !t.spec.nonCombatant && !t.alive).length;
      const initDeadB = [...track.values()].filter((t) => t.spec.side === "B" && !t.spec.nonCombatant && !t.alive).length;
      for (const tr of track.values()) {
        tr.beatTracker.lastAlliesDead = tr.spec.side === "A" ? initDeadA : initDeadB;
      }

      if (sc.respectNeutralAssets) {
        // Explicit mutual enemy relation between combatant factions so Aggression 1 attacks enemies ONLY
        // and neither side deliberately targets neutral mission assets (Pack Brahmin), while stray rounds can still hit them.
        const facA = new Set(sideA.map((x) => x.spec.faction).filter((f): f is string => !!f));
        const facB = new Set(sideB.map((x) => x.spec.faction).filter((f): f is string => !!f));
        for (const fa of facA) {
          for (const fb of facB) {
            if (fa !== fb) await this.runCmd(`SetEnemy ${fa} ${fb}`);
          }
        }
      }
      const defaultAggro = sc.respectNeutralAssets ? 1 : 2;
      for (const { spec, ref } of byRole.values()) {
        if (spec.nonCombatant) {
          await this.runCmd(`${ref}.SetAV Aggression 0`);
          if (sc.respectNeutralAssets) await this.runCmd(`${ref}.SetAV Confidence 1`);
          await this.runCmd(`${ref}.EvaluatePackage`);
          continue;
        }
        await this.runCmd(`${ref}.SetAV Aggression ${spec.aggression ?? defaultAggro}`);
        await this.runCmd(`${ref}.EvaluatePackage`);
      }

      const tFight = this.now();
      run.fightStartedAt = tFight;
      const pairs = Math.max(sideA.length, sideB.length);
      for (let i = 0; i < pairs; i++) {
        const a = sideA[i % sideA.length];
        const b = sideB[i % sideB.length];
        if (a && b) {
          await this.runCmd(`${a.ref}.StartCombat ${b.ref}`);
          await this.runCmd(`${b.ref}.StartCombat ${a.ref}`);
        }
      }
      if (sc.openingLine && this.d.lines) {
        const speaker = byRole.get(sc.openingLine.role);
        if (speaker) {
          await this.d.lines.show(speaker.ref, sc.openingLine.text, (sc.openingLine.secs ?? 4) * 1000).catch(() => {});
          run.phaseLog.push({ atSec: 0, role: sc.openingLine.role, text: sc.openingLine.text });
        }
      }

      // 7. Combat telemetry, timed phases & non-blocking mid-battle experience beats
      const firedPhases = new Set<number>();
      const pendingBeats: Promise<void>[] = [];
      let fightEnded = false;
      let maxCov = 0;
      let sumCov = 0;
      let covPolls = 0;
      let wipeAtMs: number | null = null;
      const durMs = sc.durationSec * 1000;
      const recentLossBySide: Record<"A" | "B", { name: string; atMs: number } | null> = { A: null, B: null };
      const recentAssetHitBySide: Record<"A" | "B", { name: string; atMs: number } | null> = { A: null, B: null };
      const recentAssetLossBySide: Record<"A" | "B", { name: string; atMs: number } | null> = { A: null, B: null };
      const totalA = sideA.length;
      const totalB = sideB.length;
      let capturedFirstBlood = false;
      let capturedMid = false;
      let capturedLate = false;
      const lastShoutMsBySide: Record<"A" | "B", number> = { A: -Infinity, B: -Infinity };
      let lastGlobalShoutMs = -Infinity;

      const triggerBeat = (
        ref: string,
        tr: NonNullable<ReturnType<typeof track.get>>,
        beat: { kind: BeatKind; eventText: string; affect: { emotion: Emotion; stress: number; morale: number; summary: string } },
        situation: string,
      ) => {
        const atSec = Math.round(((this.now() - tFight) / 1000) * 10) / 10;
        const bld = buildByRef.get(ref) ?? null;
        const persona = this.d.charMem?.personaBlock(tr.charId) ?? [
          ...personaLines({ sign: tr.sign.id, bio: tr.spec.bio, voice: tr.spec.voice }),
          ...(bld ? [buildPersonaLine(bld)] : []),
        ];
        const secrets = this.d.charMem?.secrets(tr.charId) ?? tr.spec.privateMemory ?? [];
        const memories = this.d.charMem?.recallLines(tr.charId, 4) ?? [];
        const input: CombatBeatInput = {
          name: tr.spec.label,
          side: tr.spec.side === "A" ? sideAName : sideBName,
          persona,
          affectSummary: beat.affect.summary,
          eventText: beat.eventText,
          situation,
          secrets,
          memories,
        };
        tr.inFlightBeat = true;
        const p = (async () => {
          try {
            const res = this.d.beatFn
              ? await this.d.beatFn(input)
              : await reactCombatBeat(input, { configFile: this.d.mindConfig! });
            const entry: FirefightBeat = {
              atSec,
              role: tr.spec.role,
              label: tr.spec.label,
              charId: tr.charId,
              sign: tr.sign.id,
              kind: beat.kind,
              emotion: beat.affect.emotion,
              stress: beat.affect.stress,
              morale: beat.affect.morale,
              thought: res.thought,
              says: res.says,
            };
            run.beats.push(entry);
            this.d.charMem?.recordThought(tr.charId, res.thought, res.says, {
              context: `${sc.name} @${atSec}s (${beat.kind}, ${beat.affect.emotion})`,
              tags: ["battle", run.id, beat.kind, beat.affect.emotion],
              at: this.now(),
            });
            // Subtitle Director: enforce clean on-screen spacing so amber HUD subtitles never pile up!
            const showNow = this.now();
            const canShowHud =
              !!res.says &&
              !!this.d.lines &&
              tr.alive &&
              !fightEnded &&
              showNow - lastShoutMsBySide[tr.spec.side] >= 2800 &&
              showNow - lastGlobalShoutMs >= 1400;
            entry.shownOnHud = canShowHud;
            if (canShowHud) {
              lastShoutMsBySide[tr.spec.side] = showNow;
              lastGlobalShoutMs = showNow;
              await this.d.lines!.show(ref, res.says!, 3600).catch(() => {});
            }
            this.d.onEvent?.({ ev: "firefight.beat", id, ...entry });
          } catch {
            // Never let an LLM hiccup disturb live combat telemetry.
          } finally {
            tr.inFlightBeat = false;
          }
        })();
        pendingBeats.push(p);
      };

      while (this.now() - tFight < durMs) {
        if (wipeAtMs !== null && this.now() - wipeAtMs >= 2500) break;
        const elapsedSec = (this.now() - tFight) / 1000;
        for (let idx = 0; idx < sc.phases.length; idx++) {
          const ph = sc.phases[idx]!;
          if (firedPhases.has(idx) || elapsedSec < ph.atSec) continue;
          firedPhases.add(idx);
          const target = byRole.get(ph.role);
          if (!target) continue;
          const mk = ph.moveToMark ? entryMarks.get(ph.moveToMark) : null;
          await this.runCmd(`${target.ref}.RemoveScriptPackage DefaultGuardLinkedRef512StayAtEdLoc400`);
          await this.runCmd(`${target.ref}.RemoveScriptPackage DefaultPatrolDuringCombatWeaponDrawnRun`);
          if (mk) await this.runCmd(`${target.ref}.SetLinkedReference ${mk.id}`);
          else if (ph.mode === "free") await this.runCmd(`${target.ref}.SetLinkedReference`);
          if (ph.mode === "run") await this.runCmd(`${target.ref}.AddScriptPackage DefaultPatrolDuringCombatWeaponDrawnRun`);
          else if (ph.mode === "guard") await this.runCmd(`${target.ref}.AddScriptPackage DefaultGuardLinkedRef512StayAtEdLoc400`);
          await this.runCmd(`${target.ref}.EvaluatePackage`);
          if (mk && ph.mode === "run") {
            const tr = track.get(target.ref)!;
            tr.maneuverTarget = { markId: mk.id, pos: mk.pos, plantAtDist: ph.plantAtDist, plantCallout: ph.plantCallout, planted: false };
            tr.maneuverMinDist = Infinity;
          }
          if (ph.callout && this.d.lines) {
            await this.d.lines.show(target.ref, ph.callout, 4000).catch(() => {});
          }
          run.phaseLog.push({ atSec: Math.round(elapsedSec * 10) / 10, role: ph.role, text: ph.callout ?? `${ph.mode} -> ${ph.moveToMark ?? "free"}` });
        }

        await this.sleep(500);
        const [sn, cc] = await Promise.all([
          this.d.game.snapshot ? this.d.game.snapshot(false) : Promise.resolve(null),
          this.d.game.combatCover ? this.d.game.combatCover() : Promise.resolve(null),
        ]);
        if (sn && (!sn.ok || !sn.data)) throw new Error(`Stage lost mid-fight: ${sn.err ?? "no snapshot"}`);
        if (cc?.ok && cc.data) {
          const r = cc.data.reserved_count;
          if (r > maxCov) maxCov = r;
          sumCov += r;
          covPolls++;
        }
        const covById = new Map((cc?.ok && cc.data ? cc.data.actors : []).map((a) => [a.form_id.toUpperCase(), a]));
        const crippledByRef = new Map<string, string[]>();
        const tickNow = this.now();

        for (const a of sn?.data?.actors ?? []) {
          const ref = a.form_id.toUpperCase();
          const tr = track.get(ref);
          if (!tr) continue;
          const crippled: string[] = [];
          for (let li = 0; li < Math.min(a.limbs?.length ?? 0, LIMB_NAMES.length); li++) {
            const lv = a.limbs[li];
            if (typeof lv === "number" && lv <= 0) crippled.push(LIMB_NAMES[li]!);
          }
          crippledByRef.set(ref, crippled);
          if (a.pos[0] !== null && a.pos[1] !== null && a.pos[2] !== null) {
            const d = Math.hypot(a.pos[0] - tr.lastPos[0], a.pos[1] - tr.lastPos[1]);
            if (d < 600) tr.distMoved += d;
            tr.lastPos = [a.pos[0], a.pos[1], a.pos[2]];
            if (tr.maxZ === null || a.pos[2] > tr.maxZ) tr.maxZ = a.pos[2];
            if (tr.maneuverTarget) {
              const df = Math.hypot(a.pos[0] - tr.maneuverTarget.pos[0], a.pos[1] - tr.maneuverTarget.pos[1]);
              if (tr.maneuverMinDist === null || df < tr.maneuverMinDist) tr.maneuverMinDist = df;
              if (!tr.maneuverTarget.planted && tr.maneuverTarget.plantAtDist && df <= tr.maneuverTarget.plantAtDist) {
                tr.maneuverTarget.planted = true;
                const arrSec = Math.round(((this.now() - tFight) / 1000) * 10) / 10;
                tr.maneuverArrivedSec = arrSec;
                await this.runCmd(`${ref}.RemoveScriptPackage DefaultPatrolDuringCombatWeaponDrawnRun`);
                await this.runCmd(`${ref}.AddScriptPackage DefaultGuardLinkedRef512StayAtEdLoc400`);
                await this.runCmd(`${ref}.EvaluatePackage`);
                if (tr.maneuverTarget.plantCallout && this.d.lines) {
                  await this.d.lines.show(ref, tr.maneuverTarget.plantCallout, 3500).catch(() => {});
                }
                run.phaseLog.push({ atSec: arrSec, role: tr.spec.role, text: tr.maneuverTarget.plantCallout ?? "planted at maneuver mark" });
              }
            }
          }
          if (typeof a.hp === "number" && Number.isFinite(a.hp)) {
            const clampedHp = Math.max(0, a.hp);
            const delta = tr.lastHp - clampedHp;
            if (delta > 0.01 && delta < 1500) {
              tr.dmgTaken += delta;
              if (tr.spec.nonCombatant) recentAssetHitBySide[tr.spec.side] = { name: tr.spec.label, atMs: tickNow };
            }
            tr.lastHp = clampedHp;
            if (immortal && a.hp < 2500) {
              await this.runCmd(`${ref}.RestoreAV Health 3000`);
              tr.lastHp = Math.min(tr.spec.hp ?? 5000, a.hp + 3000);
            }
          }
          if (a.dead && tr.alive) {
            tr.alive = false;
            tr.deathSec = Math.round(((tickNow - tFight) / 1000) * 10) / 10;
            const kRef = a.killer?.toUpperCase() ?? null;
            tr.killerRef = kRef;
            tr.killer = kRef ? (labelByRef.get(kRef) ?? kRef) : null;
            if (kRef && track.has(kRef) && !tr.spec.nonCombatant) {
              const kt = track.get(kRef)!;
              kt.kills++;
              kt.lastVictim = tr.spec.label;
            }
            if (tr.spec.nonCombatant) {
              recentAssetLossBySide[tr.spec.side] = { name: tr.spec.label, atMs: tickNow };
              const ownerSide = tr.spec.side === "A" ? sideAName : sideBName;
              run.phaseLog.push({ atSec: tr.deathSec, role: tr.spec.role, text: `${ownerSide} pack asset ${tr.spec.label} killed${tr.killer ? ` by ${tr.killer}` : ""}` });
            } else {
              recentLossBySide[tr.spec.side] = { name: tr.spec.label, atMs: tickNow };
              const fSide = tr.spec.side === "A" ? sideAName : sideBName;
              run.phaseLog.push({ atSec: tr.deathSec, role: tr.spec.role, text: `${tr.spec.label} (${fSide}) KIA${tr.killer ? ` (by ${tr.killer})` : ""}` });
              if (!capturedFirstBlood) {
                capturedFirstBlood = true;
                captureShot("first-blood", tr.deathSec).catch(() => {});
              }
            }
          }
          const ca = covById.get(ref);
          if (ca) tr.procs[ca.procedure] = (tr.procs[ca.procedure] ?? 0) + 1;
        }

        const aliveA = [...track.values()].filter((t) => t.spec.side === "A" && !t.spec.nonCombatant && t.alive).length;
        const aliveB = [...track.values()].filter((t) => t.spec.side === "B" && !t.spec.nonCombatant && t.alive).length;

        // Evaluate non-blocking mid-battle beats (capped <= 2 per fighter; shared squad events capped at 1 speaker per side!)
        if (experienceOn && (this.d.beatFn || this.d.mindConfig)) {
          const liveHits = tabulateHits(this.d.world?.entries ?? [], tFight, activeIds, sideByRef);
          const deadAssetsBySide = {
            A: [...track.values()].filter((t) => t.spec.side === "A" && t.spec.nonCombatant && !t.alive).length,
            B: [...track.values()].filter((t) => t.spec.side === "B" && t.spec.nonCombatant && !t.alive).length,
          };
          const sharedClaimed = new Set<string>(); // `${side}:${kind}` so 1 speaker per side reacts to shared squad events
          // Rotate speaker preference by fewest beats fired so different squadmates share the mic naturally
          const candidates = [...track.entries()]
            .filter(([, tr]) => tr.alive && !tr.spec.nonCombatant && !tr.inFlightBeat)
            .sort(([, a], [, b]) => a.beatTracker.beatsFired - b.beatTracker.beatsFired);

          for (const [ref, tr] of candidates) {
            const alliesAlive = tr.spec.side === "A" ? aliveA : aliveB;
            const alliesTotal = tr.spec.side === "A" ? totalA : totalB;
            const enemiesAlive = tr.spec.side === "A" ? aliveB : aliveA;
            const loss = recentLossBySide[tr.spec.side];
            const recentAllyLost = loss && tickNow - loss.atMs <= 3000 ? loss.name : null;
            const aHit = recentAssetHitBySide[tr.spec.side];
            const recentAssetHit = aHit && tickNow - aHit.atMs <= 3000 ? aHit.name : null;
            const aLoss = recentAssetLossBySide[tr.spec.side];
            const recentAssetLost = aLoss && tickNow - aLoss.atMs <= 3000 ? aLoss.name : null;
            const inCover = covById.get(ref)?.procedure === "be_in_cover";
            const beat = detectCombatBeat(tr.sign, tr.beatTracker, {
              alive: tr.alive,
              nowMs: tickNow,
              hp: tr.lastHp,
              hpMax: tr.hpStart,
              limbsCrippled: crippledByRef.get(ref) ?? [],
              dmgTaken: tr.dmgTaken,
              hitsTaken: liveHits.on[ref] ?? 0,
              hitsDealt: liveHits.by[ref] ?? 0,
              kills: tr.kills,
              alliesAlive,
              alliesTotal,
              enemiesAlive,
              inCover,
              recentAllyLost,
              recentAssetHit,
              recentAssetLost,
              assetsDead: deadAssetsBySide[tr.spec.side],
              lastKillerOrVictim: tr.lastVictim,
              immortal,
            });
            if (beat) {
              const isShared = beat.kind === "squadmate_kia" || beat.kind === "brahmin_hit" || beat.kind === "brahmin_kia";
              const claimKey = `${tr.spec.side}:${beat.kind}`;
              if (isShared) {
                if (sharedClaimed.has(claimKey)) {
                  // Another squadmate already took the mic for this shared event — refund this fighter's beat slot
                  tr.beatTracker.beatsFired = Math.max(0, tr.beatTracker.beatsFired - 1);
                  continue;
                }
                sharedClaimed.add(claimKey);
                // Advance watermarks on squadmates so they don't echo the same shared event on the next tick
                const deadNow = Math.max(0, alliesTotal - alliesAlive);
                for (const [, mate] of track.entries()) {
                  if (mate.spec.side !== tr.spec.side || mate === tr) continue;
                  if (beat.kind === "squadmate_kia") mate.beatTracker.lastAlliesDead = Math.max(mate.beatTracker.lastAlliesDead, deadNow);
                  if (beat.kind === "brahmin_hit") mate.beatTracker.warnedAssetHit = true;
                  if (beat.kind === "brahmin_kia") mate.beatTracker.lastAssetsDead = Math.max(mate.beatTracker.lastAssetsDead, deadAssetsBySide[tr.spec.side]);
                }
              }
              const allyNames = [...track.values()].filter((x) => x.spec.side === tr.spec.side && !x.spec.nonCombatant && x.alive && x !== tr).map((x) => x.spec.label);
              const foeNames = [...track.values()].filter((x) => x.spec.side !== tr.spec.side && !x.spec.nonCombatant && x.alive).map((x) => x.spec.label);
              const sit = `${arena.name}. Allies still up: ${allyNames.length ? allyNames.join(", ") : "none"}. Hostiles still up: ${foeNames.length ? foeNames.join(", ") : "none"}.`;
              triggerBeat(ref, tr, beat, sit);
            }
          }
        }

        const liveElapsed = (tickNow - tFight) / 1000;
        if (!capturedMid && liveElapsed >= 10) {
          capturedMid = true;
          captureShot("midfight", liveElapsed).catch(() => {});
        } else if (!capturedLate && liveElapsed >= 24) {
          capturedLate = true;
          captureShot("climax", liveElapsed).catch(() => {});
        }
        if (!immortal && wipeAtMs === null && (aliveA === 0 || aliveB === 0)) {
          wipeAtMs = this.now();
        }
      }
      fightEnded = true;
      await captureShot("aftermath", (this.now() - tFight) / 1000);

      // Wait briefly (up to 4s) for any in-flight mid-battle beats to land before debriefing.
      if (pendingBeats.length) {
        await Promise.race([Promise.allSettled(pendingBeats), this.sleep(4000)]);
      }

      // 8. Finalize hit/damage tabulation
      await this.sleep(250);
      const hitData = tabulateHits(this.d.world?.entries ?? [], tFight, activeIds, sideByRef);
      let aDmg = 0, bDmg = 0, aHits = 0, bHits = 0, survA = 0, survB = 0;
      for (const [ref, tr] of track.entries()) {
        const dealt = hitData.by[ref] ?? 0;
        const taken = hitData.on[ref] ?? 0;
        if (!tr.spec.nonCombatant) {
          if (tr.spec.side === "A") { aDmg += tr.dmgTaken; aHits += dealt; if (tr.alive) survA++; }
          else { bDmg += tr.dmgTaken; bHits += dealt; if (tr.alive) survB++; }
        }
        const p = parity.get(ref);
        const lo = LOADOUTS[tr.spec.loadout];
        const bld = buildByRef.get(ref) ?? null;
        run.fighters.push({
          role: tr.spec.role,
          label: tr.spec.label,
          charId: tr.charId,
          sign: tr.sign.id,
          aspect: bld?.aspectId ?? null,
          build: bld,
          ...(tr.spec.nonCombatant ? { nonCombatant: true } : {}),
          side: tr.spec.side,
          ref,
          base: tr.spec.base,
          loadout: tr.spec.loadout,
          weapon: tr.spec.weapon ?? lo?.weapon ?? null,
          armor: tr.spec.armor ?? lo?.armor ?? null,
          hpStart: Math.round(tr.hpStart * 10) / 10,
          hpEnd: tr.alive ? Math.round(tr.lastHp * 10) / 10 : 0,
          alive: tr.alive,
          deathSec: tr.deathSec,
          killer: tr.killer,
          kills: tr.kills,
          dt: p?.dt ?? null,
          guns: p?.guns ?? null,
          hitsDealt: dealt,
          hitsTaken: taken,
          dmgTaken: Math.round(tr.dmgTaken * 10) / 10,
          dmgPerHitTaken: taken > 0 ? Math.round((tr.dmgTaken / taken) * 10) / 10 : null,
          vKO: Math.floor(tr.dmgTaken / 50),
          distMoved: Math.round(tr.distMoved),
          maxZ: tr.maxZ !== null ? Math.round(tr.maxZ) : null,
          maneuverMinDist: tr.maneuverMinDist !== null && Number.isFinite(tr.maneuverMinDist) ? Math.round(tr.maneuverMinDist) : null,
          maneuverArrivedSec: tr.maneuverArrivedSec,
          procs: tr.procs,
        });
      }
      run.survivorsA = survA;
      run.survivorsB = survB;
      run.winner = !immortal ? (survA > survB ? "A" : survB > survA ? "B" : "draw") : null;
      run.elapsedSec = Math.round(((this.now() - tFight) / 1000) * 10) / 10;
      run.sideA = { dmgTaken: Math.round(aDmg * 10) / 10, hitsDealt: aHits, dmgPerHitTaken: bHits > 0 ? Math.round((aDmg / bHits) * 10) / 10 : null };
      run.sideB = { dmgTaken: Math.round(bDmg * 10) / 10, hitsDealt: bHits, dmgPerHitTaken: aHits > 0 ? Math.round((bDmg / aHits) * 10) / 10 : null };
      run.ratioBOverA = aDmg > 0 ? Math.round((bDmg / aDmg) * 100) / 100 : null;
      run.maxCoverReserved = maxCov;
      run.meanCoverReserved = covPolls > 0 ? Math.round((sumCov / covPolls) * 100) / 100 : 0;
      run.friendlyFire = hitData.ff;
      run.strayHits = hitData.stray;
      run.noiseBursts = hitData.noise;

      // 9. Persistent character memory: record KIA deaths & generate post-battle survivor journals
      if (this.d.charMem) {
        for (const f of run.fighters) {
          if (!f.alive) {
            this.d.charMem.recordDeath(f.charId, { killer: f.killer, revived: false, at: this.now() });
          }
        }
      }
      if (experienceOn && (this.d.reflectFn || this.d.mindConfig)) {
        const survivors = run.fighters.filter((f) => f.alive && !f.nonCombatant);
        const allParticipants = run.fighters.filter((f) => !f.nonCombatant).map((f) => f.label);
        const squadEvents = run.phaseLog.map((e) => `@${e.atSec}s ${e.text}`);
        const winName = run.winner === "A" ? sideAName : run.winner === "B" ? sideBName : "Draw";
        const outcome = immortal
          ? `Skirmish ended after ${run.elapsedSec}s (${sideAName} dealt ${run.sideA.hitsDealt} hits, ${sideBName} dealt ${run.sideB.hitsDealt} hits).`
          : `${winName} won in ${run.elapsedSec}s (${sideAName}: ${survA}/${totalA} guards left; ${sideBName}: ${survB}/${totalB} fighters left).`;

        const sideARoster = run.fighters.filter((x) => x.side === "A").map((x) => `${x.label}${x.nonCombatant ? " [pack asset]" : ""}${x.alive ? " (survived)" : " (KIA)"}`);
        const sideBRoster = run.fighters.filter((x) => x.side === "B").map((x) => `${x.label}${x.nonCombatant ? " [pack asset]" : ""}${x.alive ? " (survived)" : " (KIA)"}`);

        const reflectTasks = survivors.map(async (f) => {
          const mySide = f.side === "A" ? sideAName : sideBName;
          const enemySide = f.side === "A" ? sideBName : sideAName;
          const persona = this.d.charMem?.personaBlock(f.charId) ?? personaLines({ sign: f.sign });
          const specRef = byRole.get(f.role)?.spec;
          const secrets = this.d.charMem?.secrets(f.charId) ?? specRef?.privateMemory ?? [];
          const longTerm = this.d.charMem?.recallLines(f.charId, 6) ?? [];
          const myBeats = run.beats
            .filter((b) => b.charId === f.charId)
            .map((b) => `@${b.atSec}s (${b.kind}, felt ${b.emotion}): thought "${b.thought}"${b.says ? `; shouted "${b.says}"` : ""}`);
          const personalSummary = `Finished at ${f.hpEnd}/${f.hpStart} HP, landed ${f.hitsDealt} hits, took ${f.hitsTaken} hits (${f.dmgTaken} dmg), scored ${f.kills} kill${f.kills === 1 ? "" : "s"}.`;
          const input: BattleReflectionInput = {
            name: f.label,
            side: mySide,
            enemySide,
            allies: f.side === "A" ? sideARoster : sideBRoster,
            enemies: f.side === "A" ? sideBRoster : sideARoster,
            persona,
            secrets,
            longTerm,
            battleName: sc.name,
            outcome,
            personalSummary,
            squadEvents,
            midBattleThoughts: myBeats,
            participants: allParticipants.filter((n) => n !== f.label),
          };
          const out = this.d.reflectFn
            ? await this.d.reflectFn(input)
            : await reflectBattle(input, { configFile: this.d.mindConfig! });
          const entry: FirefightReflection = {
            role: f.role,
            label: f.label,
            charId: f.charId,
            sign: f.sign,
            mood: out.mood,
            journal: out.journal,
            relationships: out.relationships,
          };
          run.reflections.push(entry);
          this.d.charMem?.recordReflection(f.charId, {
            journal: out.journal,
            mood: out.mood,
            battleId: run.id,
            at: this.now(),
            relationships: out.relationships.map((rel) => ({
              otherId: charIdByLabel.get(rel.who.toLowerCase()) ?? slugId(rel.who),
              otherName: rel.who,
              delta: rel.delta,
              reason: rel.reason,
            })),
          });
          this.d.onEvent?.({ ev: "firefight.reflection", id, ...entry });
        });
        await Promise.allSettled(reflectTasks);
      }

      run.status = "done";
      run.endedAt = this.now();
      run.diagnostics = diagnoseRun(run);

      // Persist structured run JSON + Markdown self-improvement report (git-ignored tower/data/firefights/)
      fs.mkdirSync(this.outDir, { recursive: true });
      fs.writeFileSync(path.join(this.outDir, `${run.id}.json`), JSON.stringify(run, null, 2));
      writeRunReport(run, this.outDir);
      this.d.onEvent?.({ ev: "firefight.done", id, name: sc.name, ratio: run.ratioBOverA, maxCov, diagnostics: run.diagnostics });

      if (opts.parkAfter !== false) await this.park();
      return run;
    } catch (err) {
      run.status = "error";
      run.error = (err as Error).message;
      run.endedAt = this.now();
      this.d.onEvent?.({ ev: "firefight.error", id, name: sc.name, error: run.error });
      throw err;
    } finally {
      this.runs.push(run);
      if (this.runs.length > 30) this.runs.shift();
      this.running = null;
    }
  }
}
