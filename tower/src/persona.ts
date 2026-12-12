// "Born Under the Atom" — Wasteland Zodiac & Deterministic Combat Affect Engine.
//
// Design (ADR-002):
//   - Code owns personality weights, somatic stress/morale math, and high-salience combat beat detection.
//   - Models voice the inner thought, shouted callout, and post-battle journal in that sign's cadence.
//   - Twelve Mojave creature signs give viewers an intuitive, Fallout-native shorthand (like astrology /
//     Myers-Briggs) while making two fighters hit by the same bullet react in distinct, repeatable ways.

export type SignId =
  | "deathclaw"
  | "bighorner"
  | "radscorpion"
  | "cazador"
  | "nightstalker"
  | "gecko"
  | "brahmin"
  | "coyote"
  | "yao_guai"
  | "mantis"
  | "bloatfly"
  | "lakelurk";

export interface SignWeights {
  /** Resistance to fear/panic under fire (-2 skittish .. +2 fearless). */
  courage: number;
  /** Heat of reaction to wounds, kills, and losses (-2 clinical .. +2 volcanic). */
  temper: number;
  /** Weight placed on squadmates and losses (-2 detached .. +2 protective). */
  empathy: number;
  /** Loudness & swagger when winning or trading fire (-2 quiet .. +2 boastful). */
  bravado: number;
}

export interface WastelandSign {
  id: SignId;
  name: string;
  title: string;
  isotope: string;
  archetype: string;
  voice: string;
  weights: SignWeights;
}

export const WASTELAND_SIGNS: Record<SignId, WastelandSign> = {
  deathclaw: {
    id: "deathclaw",
    name: "The Deathclaw",
    title: "Apex Fury",
    isotope: "Plutonium-239",
    archetype: "Fearless, territorial, and terrifying when cornered; pain only sharpens the hunt.",
    voice: "Short, predatory, contemptuous; never begs, snarls when bleeding.",
    weights: { courage: 2, temper: 2, empathy: -1, bravado: 2 },
  },
  bighorner: {
    id: "bighorner",
    name: "The Bighorner",
    title: "Iron Herd",
    isotope: "Cobalt-60",
    archetype: "Stubborn protector who plants their hooves for the squad and won't yield an inch.",
    voice: "Steady, blunt, squad-first; barks calm orders and takes squad losses personally.",
    weights: { courage: 2, temper: 0, empathy: 2, bravado: 0 },
  },
  radscorpion: {
    id: "radscorpion",
    name: "The Radscorpion",
    title: "Armored Grudge",
    isotope: "Strontium-90",
    archetype: "Thick-skinned, patient, and vindictive; remembers every slight and stings last.",
    voice: "Dry, bitter, cold; keeps score out loud and promises payback.",
    weights: { courage: 1, temper: 2, empathy: -1, bravado: 0 },
  },
  cazador: {
    id: "cazador",
    name: "The Cazador",
    title: "Frantic Swarm",
    isotope: "Tritium-3",
    archetype: "Jittery, fast, and hyper-aggressive; thrives on chaos and darts in before thinking.",
    voice: "Clipped, manic, taunting; talks fast and wild when the adrenaline hits.",
    weights: { courage: 0, temper: 2, empathy: -1, bravado: 2 },
  },
  nightstalker: {
    id: "nightstalker",
    name: "The Nightstalker",
    title: "Silent Pack",
    isotope: "Cesium-137",
    archetype: "Cunning, watchful, and eerily calm; hates open ground and trusts only the pack.",
    voice: "Low, watchful, sardonic; tracks angles, flanks, and blood in the dirt.",
    weights: { courage: 1, temper: 0, empathy: 1, bravado: -1 },
  },
  gecko: {
    id: "gecko",
    name: "The Gecko",
    title: "Skittish Survivor",
    isotope: "Radon-222",
    archetype: "Nervy, observant, and desperate to live another day; flinches first, laughs if they walk away.",
    voice: "Nervous, candid, hurried; curses thin cover, counts rounds, mutters prayers under fire.",
    weights: { courage: -2, temper: -1, empathy: 1, bravado: -2 },
  },
  brahmin: {
    id: "brahmin",
    name: "The Brahmin",
    title: "Two-Headed Mule",
    isotope: "Carbon-14",
    archetype: "Long-suffering, loyal, and slow to anger; carries everyone's weight until pushed too far.",
    voice: "Weary, grounded, dryly fatalistic; grumbles through gunfire and checks on mates.",
    weights: { courage: 0, temper: -1, empathy: 2, bravado: -1 },
  },
  coyote: {
    id: "coyote",
    name: "The Coyote",
    title: "Scrappy Scavenger",
    isotope: "Uranium-235",
    archetype: "Opportunistic, sharp-tongued, and proud; bold with the pack, quick to swear when pinned.",
    voice: "Cocky, street-smart, banter-heavy; crows on a kill, snaps when hemmed in.",
    weights: { courage: 0, temper: 1, empathy: 0, bravado: 1 },
  },
  yao_guai: {
    id: "yao_guai",
    name: "The Yao Guai",
    title: "Wounded Bear",
    isotope: "Thorium-232",
    archetype: "Brooding, heavy, and volcanic; absorbs punishment in silence until the rage snaps.",
    voice: "Gravelly, terse, menacing; says little until hurt, then roars.",
    weights: { courage: 2, temper: 2, empathy: 0, bravado: 1 },
  },
  mantis: {
    id: "mantis",
    name: "The Mantis",
    title: "Cold Stalker",
    isotope: "Iodine-131",
    archetype: "Detached, clinical, and eerily unbothered by gore; treats a firefight like math.",
    voice: "Flat, surgical, unsentimental; notes wounds and drop-counts like weather.",
    weights: { courage: 1, temper: -2, empathy: -2, bravado: -1 },
  },
  bloatfly: {
    id: "bloatfly",
    name: "The Bloatfly",
    title: "Loud Pest",
    isotope: "Potassium-40",
    archetype: "Mouthy, theatrical, and allergic to taking a hit; talks huge behind cover, panics in the open.",
    voice: "Loud, boastful, whiny when clipped; brags on hits and yelps when rounds come close.",
    weights: { courage: -2, temper: 1, empathy: -1, bravado: 2 },
  },
  lakelurk: {
    id: "lakelurk",
    name: "The Lakelurk",
    title: "Deep Stillness",
    isotope: "Radium-226",
    archetype: "Quiet, superstitious, and fiercely protective of home turf; listens for omens in the static.",
    voice: "Measured, fatalistic, haunted; talks about the atom, bad luck, and the dead.",
    weights: { courage: 1, temper: -1, empathy: 1, bravado: -1 },
  },
};

export const SIGN_IDS = Object.keys(WASTELAND_SIGNS) as SignId[];

/** Lookup a Wasteland Sign by id or display name (case-insensitive, spaces/hyphens tolerated). */
export function getSign(idOrName: string | null | undefined): WastelandSign | null {
  if (!idOrName) return null;
  const norm = idOrName.trim().toLowerCase().replace(/^the\s+/, "").replace(/[\s-]+/g, "_");
  return (WASTELAND_SIGNS as Record<string, WastelandSign>)[norm] ?? null;
}

/** Deterministic sign assignment from any durable character ID or name (FNV-1a 32-bit hash). */
export function signFor(seed: string): WastelandSign {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  const idx = (h >>> 0) % SIGN_IDS.length;
  return WASTELAND_SIGNS[SIGN_IDS[idx]!]!;
}

export function listSigns(): WastelandSign[] {
  return SIGN_IDS.map((id) => WASTELAND_SIGNS[id]);
}

/** Plain-text persona block for `mind.ts` packets & battle reflections. */
export function personaLines(p: {
  sign?: string | null;
  bio?: string | null;
  voice?: string | null;
  mood?: string | null;
}): string[] {
  const out: string[] = [];
  const s = getSign(p.sign);
  if (s) {
    out.push(`Born under: ${s.name} (${s.title}, ${s.isotope}) — ${s.archetype}`);
    out.push(`Voice: ${p.voice || s.voice}`);
  } else if (p.voice) {
    out.push(`Voice: ${p.voice}`);
  }
  if (p.bio) out.push(`Background: ${p.bio}`);
  if (p.mood) out.push(`Current mood: ${p.mood}`);
  return out;
}

export type Emotion =
  | "steady"
  | "wired"
  | "rattled"
  | "panicked"
  | "furious"
  | "bloodlust"
  | "grieving"
  | "cornered"
  | "cold"
  | "triumphant"
  | "grim";

export interface AffectInput {
  hp: number;
  hpMax: number;
  limbsCrippled: string[];
  dmgTaken: number;
  hitsTaken: number;
  hitsDealt: number;
  kills: number;
  alliesAlive: number;
  alliesTotal: number;
  enemiesAlive: number;
  inCover: boolean;
  /** Name of the most recently fallen ally, if any. */
  recentAllyLost?: string | null;
  /** Name of a non-combatant caravan asset (e.g. Pack Brahmin) recently hit or killed. */
  recentAssetHit?: string | null;
  recentAssetLost?: string | null;
  /** True when combat uses immortal tabulation (HP ~5000); scales wound stress off dmgTaken instead of hp%. */
  immortal?: boolean;
}

export interface CombatAffect {
  /** 0..100 physiological & tactical strain. */
  stress: number;
  /** 0..100 resolve & willingness to keep pushing. */
  morale: number;
  emotion: Emotion;
  /** Concise first-person-ready somatic & emotional line for the model. */
  summary: string;
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(n)));

/** Pure deterministic affect model: turns live combat telemetry + Wasteland Sign into stress, morale & emotion. */
export function computeAffect(sign: WastelandSign, st: AffectInput): CombatAffect {
  const w = sign.weights;
  const hpMax = Math.max(1, st.hpMax);
  const woundFrac = st.immortal
    ? Math.min(1, st.dmgTaken / 180)
    : Math.max(0, Math.min(1, 1 - Math.max(0, st.hp) / hpMax));
  const alliesLost = Math.max(0, st.alliesTotal - st.alliesAlive);
  const outnumbered = st.enemiesAlive > st.alliesAlive;
  const lastStanding = st.alliesTotal > 1 && st.alliesAlive === 1 && st.enemiesAlive >= 1;

  // Stress rises with wounds, crippled limbs, incoming hits, squad losses, open ground, and low courage.
  let stress = 14;
  stress += woundFrac * 36;
  stress += st.limbsCrippled.length * 10;
  stress += Math.min(14, st.hitsTaken * 2.5);
  stress += alliesLost * (7 + Math.max(0, w.empathy) * 4);
  if (!st.inCover) stress += 7;
  if (outnumbered) stress += 7;
  if (lastStanding) stress += 12;
  stress -= w.courage * 11;
  if (w.temper <= -2) stress -= 10; // clinical detachment blunts acute panic
  stress -= Math.min(12, st.kills * 5);
  stress = clamp(stress, 0, 100);

  // Morale rises with kills, courage, bravado, and squad advantage; drops with wounds & losses.
  let morale = 60;
  morale += w.courage * 9 + w.bravado * 5;
  morale += st.kills * (11 + Math.max(0, w.bravado) * 3);
  morale += Math.min(12, st.hitsDealt * 1.5);
  morale -= woundFrac * (36 - w.courage * 6 - Math.max(0, w.temper) * 4);
  morale -= st.limbsCrippled.length * 10;
  morale -= alliesLost * (9 + Math.max(0, w.empathy) * 4);
  if (outnumbered) morale -= 8;
  if (lastStanding) morale -= 12 - w.courage * 4;
  morale = clamp(morale, 0, 100);

  // Resolve primary emotion from sign + telemetry.
  let emotion: Emotion = "steady";
  if (w.temper <= -2 && w.empathy <= -1 && !lastStanding) {
    emotion = st.kills > 0 ? "cold" : woundFrac > 0.5 ? "wired" : "cold";
  } else if (lastStanding && morale <= 45 && w.courage <= 0) {
    emotion = "panicked";
  } else if (lastStanding) {
    emotion = w.temper >= 1 ? "furious" : "cornered";
  } else if (st.recentAllyLost && w.empathy >= 1) {
    emotion = w.temper >= 1 ? "furious" : "grieving";
  } else if (woundFrac >= 0.45 && w.temper >= 2 && w.courage >= 1) {
    emotion = "furious";
  } else if (stress >= 68 && morale <= 35) {
    emotion = "panicked";
  } else if (stress >= 54 && morale <= 48) {
    emotion = "rattled";
  } else if (st.kills >= 1 && morale >= 65) {
    emotion = w.temper >= 2 || w.bravado >= 2 ? "bloodlust" : w.bravado >= 1 ? "triumphant" : "grim";
  } else if (woundFrac >= 0.35 && w.temper >= 1) {
    emotion = "furious";
  } else if (stress >= 42) {
    emotion = w.courage >= 1 ? "wired" : "rattled";
  } else if (st.recentAllyLost) {
    emotion = w.temper >= 1 ? "furious" : "grim";
  } else {
    emotion = st.hitsDealt > 0 || st.hitsTaken > 0 ? "wired" : "steady";
  }

  // Natural-language somatic line (grounding the LLM in exact measured numbers).
  const bodyBits: string[] = [];
  if (!st.immortal) {
    if (woundFrac >= 0.65) bodyBits.push(`bleeding hard (${Math.round(st.hp)}/${Math.round(hpMax)} HP)`);
    else if (woundFrac >= 0.3) bodyBits.push(`wounded (${Math.round(st.hp)}/${Math.round(hpMax)} HP)`);
    else bodyBits.push(`intact (${Math.round(st.hp)}/${Math.round(hpMax)} HP)`);
  } else if (st.dmgTaken > 0) {
    bodyBits.push(`took ${Math.round(st.dmgTaken)} combat damage`);
  }
  if (st.limbsCrippled.length) bodyBits.push(`crippled ${st.limbsCrippled.join(", ")}`);
  bodyBits.push(st.inCover ? "in cover" : "exposed in the open");
  if (st.kills > 0) bodyBits.push(`${st.kills} kill${st.kills > 1 ? "s" : ""}`);
  if (st.recentAllyLost) bodyBits.push(`just watched ${st.recentAllyLost} go down`);
  else if (lastStanding) bodyBits.push(`last one standing against ${st.enemiesAlive}`);
  else if (alliesLost > 0) bodyBits.push(`${alliesLost} squadmate${alliesLost > 1 ? "s" : ""} down`);

  const summary = `${emotion} (stress ${stress}/100, morale ${morale}/100) — ${bodyBits.join("; ")}`;
  return { stress, morale, emotion, summary };
}

export type BeatKind =
  | "last_stand"
  | "squadmate_kia"
  | "brahmin_kia"
  | "brahmin_hit"
  | "wounded_critical"
  | "crippled"
  | "scored_kill";

export interface BeatTracker {
  beatsFired: number;
  lastBeatMs: number;
  warnedLastStand: boolean;
  warnedCritical: boolean;
  warnedCrippled: boolean;
  warnedAssetHit: boolean;
  lastKills: number;
  lastAlliesDead: number;
  lastAssetsDead: number;
}

export function newBeatTracker(): BeatTracker {
  return {
    beatsFired: 0,
    lastBeatMs: -Infinity,
    warnedLastStand: false,
    warnedCritical: false,
    warnedCrippled: false,
    warnedAssetHit: false,
    lastKills: 0,
    lastAlliesDead: 0,
    lastAssetsDead: 0,
  };
}

export interface DetectedBeat {
  kind: BeatKind;
  eventText: string;
  affect: CombatAffect;
}

/** Pure high-salience combat beat detector: returns at most `maxBeats` moments per fighter spaced by `minGapMs`. */
export function detectCombatBeat(
  sign: WastelandSign,
  tr: BeatTracker,
  st: AffectInput & { alive: boolean; nowMs: number; lastKillerOrVictim?: string | null; assetsDead?: number },
  opts: { maxBeats?: number; minGapMs?: number } = {},
): DetectedBeat | null {
  const maxBeats = opts.maxBeats ?? 2;
  const minGapMs = opts.minGapMs ?? 6500;
  if (!st.alive) return null;

  const alliesDead = Math.max(0, st.alliesTotal - st.alliesAlive);
  const assetsDead = st.assetsDead ?? 0;
  const woundFrac = st.immortal
    ? Math.min(1, st.dmgTaken / 180)
    : Math.max(0, Math.min(1, 1 - Math.max(0, st.hp) / Math.max(1, st.hpMax)));
  const lastStanding = st.alliesTotal > 1 && st.alliesAlive === 1 && st.enemiesAlive >= 1;

  const canFire = tr.beatsFired < maxBeats && st.nowMs - tr.lastBeatMs >= minGapMs;

  let hit: { kind: BeatKind; eventText: string } | null = null;
  if (lastStanding && !tr.warnedLastStand) {
    hit = {
      kind: "last_stand",
      eventText: `Your entire squad is down. You are the last one standing against ${st.enemiesAlive} hostile${st.enemiesAlive > 1 ? "s" : ""}.`,
    };
    if (canFire) tr.warnedLastStand = true;
  } else if (alliesDead > tr.lastAlliesDead) {
    const lost = st.recentAllyLost ? `${st.recentAllyLost} just got gunned down` : "a squadmate just went down";
    hit = { kind: "squadmate_kia", eventText: `${lost} right in front of you.` };
    tr.lastAlliesDead = alliesDead;
  } else if (assetsDead > tr.lastAssetsDead) {
    const lost = st.recentAssetLost ? `${st.recentAssetLost} just went down in the crossfire` : "one of your pack brahmin just got killed";
    hit = { kind: "brahmin_kia", eventText: `${lost} — cargo spilling onto the road.` };
    tr.lastAssetsDead = assetsDead;
  } else if (woundFrac >= 0.6 && !tr.warnedCritical) {
    hit = {
      kind: "wounded_critical",
      eventText: st.immortal
        ? `You just absorbed a brutal burst (${Math.round(st.dmgTaken)} damage taken).`
        : `You took a bad hit — bleeding at ${Math.round(st.hp)}/${Math.round(st.hpMax)} HP.`,
    };
    if (canFire) tr.warnedCritical = true;
  } else if (st.limbsCrippled.length > 0 && !tr.warnedCrippled) {
    hit = {
      kind: "crippled",
      eventText: `A shot just crippled your ${st.limbsCrippled.join(" and ")}.`,
    };
    if (canFire) tr.warnedCrippled = true;
  } else if (st.recentAssetHit && !tr.warnedAssetHit) {
    hit = {
      kind: "brahmin_hit",
      eventText: `Gunfire just clipped ${st.recentAssetHit} — the pack brahmin is bellowing and panicking.`,
    };
    if (canFire) tr.warnedAssetHit = true;
  } else if (st.kills > tr.lastKills) {
    const victim = st.lastKillerOrVictim ? `dropped ${st.lastKillerOrVictim}` : "dropped an enemy";
    hit = { kind: "scored_kill", eventText: `You just ${victim} in the firefight.` };
    tr.lastKills = st.kills;
  }

  if (!hit || !canFire) return null;
  tr.beatsFired++;
  tr.lastBeatMs = st.nowMs;
  const affect = computeAffect(sign, st);
  return { ...hit, affect };
}
