// Who sees, notices or is unaware of whom, for a group of actors at once (wiki/detection-formula.md).
// Fast path (VaultStage 0.7.0+): one `scene.snapshot` C++ call (~0.1 ms) reads all high-process actors, positions,
// headings, combat targets, perception/sneak, limbs, dead-seen lists, and detection records in a single pass.
// Fallback (older plugins / unit-test fakes): per-actor and per-pair script evals.
import { type Game, type SnapshotActor, evalNum, evalStr, evalForm, refExpr, inBatches } from "./tools.ts";
import { actorList } from "./perception.ts";
import { detect, radius, offFacing, DEFAULT_SETTINGS, type Inputs, type Settings, type State } from "./detect.ts";

export interface AwareActor {
  ref: string; name: string | null; readAt: number; x: number; y: number; z: number; heading: number;
  perception: number; level: number; sneak: number; sneaking: boolean; inCombat: boolean; dead: boolean;
  light: number; exterior: boolean; invisible: boolean; moving: boolean; running: boolean;
  /** Its current combat target (hex), if any: an observer in combat with someone else is "busy" (Perception x0.8, not x1.2). */
  combatTarget: string | null;
  /** Units per second over the read (positions read twice or across ticks); > 10 counts as moving, > 200 as running. */
  speed?: number;
  /** Perception alone, any direction: how far it notices a standing target like itself. */
  noticeReach: number | null;
  /** In its view cone, a standing target in daylight: how far it sees one. */
  sightReach: number | null;
  /** Read with the basic kit (readBasic): position, facing, sneaking, combat, dead; the formula's other inputs are defaults. */
  basic?: boolean;
  /** Rich engine fields from VaultStage 0.7.0+ `scene.snapshot` (zero extra script evals). */
  cellId?: string | null;
  hp?: number | null;
  hpMax?: number | null;
  limbs?: (number | null)[];
  weaponDrawn?: boolean;
  sitSleep?: number;
  packageId?: string | null;
  deadSeen?: string[];
  killer?: string | null;
}
export interface AwarePair { from: string; to: string; dist: number; los: boolean; inCone: boolean; formula: number; engine: number | null; state: State; agree: boolean }
export interface Awareness { at: string; actors: AwareActor[]; pairs: AwarePair[]; cone: number; mismatches: number; fromSnapshot?: boolean; snapshotUs?: number;
  corpses?: { ref: string; pos: { x: number; y: number; z: number } }[] }

const HEX = (r: string) => (r === "00000014" ? "player" : refExpr(r));
const prevPos = new Map<string, { x: number; y: number; at: number }>();

function snapSpeed(ref: string, x: number, y: number, now: number): number | undefined {
  const prev = prevPos.get(ref);
  prevPos.set(ref, { x, y, at: now });
  if (!prev) return undefined;
  const dt = (now - prev.at) / 1000;
  if (dt < 0.05 || dt > 15) return undefined;
  return Math.round(Math.hypot(x - prev.x, y - prev.y) / dt);
}

async function readActor(g: Game, ref: string, s: Settings): Promise<AwareActor | null> {
  const e = HEX(ref), n = (x: string) => evalNum(g, `${e}.${x}`).catch(() => null), readAt = Date.now();
  const [x, y, z, h, per, lvl, snk, sneaking, combat, dead, light, interior, inv, cham, mov, run] = await inBatches(
    ["GetPos X", "GetPos Y", "GetPos Z", "GetAngle Z", "GetAV Perception", "GetLevel", "GetAV Sneak", "IsSneaking", "IsInCombat",
      "GetDead", "GetActorLightAmount", "IsInInterior", "GetAV Invisibility", "GetAV Chameleon", "IsMoving", "IsRunning"], 8, n);
  if (x === null || y === null || z === null || h === null) return null;
  const name = await evalStr(g, `GetName ${e}`).catch(() => null);
  const ct = combat === 1 ? await evalForm(g, `${e}.GetCombatTarget`).catch(() => null) : null;
  const base: Inputs = { dist: 0, los: true, inCone: false, light: 100, perception: per ?? 5, exterior: interior !== 1, observerInCombat: combat === 1 };
  return {
    ref, name, readAt, x, y, z, heading: h, perception: per ?? 5, level: lvl ?? 1, sneak: snk ?? 0, sneaking: sneaking === 1, inCombat: combat === 1,
    combatTarget: ct && !/^0+$/.test(ct.id) ? ct.id.toUpperCase() : null, dead: dead === 1, light: light ?? 100, exterior: interior !== 1, invisible: (inv ?? 0) > 0 || (cham ?? 0) > 0, moving: (mov ?? 0) > 0, running: (run ?? 0) > 0,
    noticeReach: radius(base, "noticed", s), sightReach: radius({ ...base, inCone: true }, "seen", s),
  };
}

/** Names don't change: one read per actor per Tower run (the basic kit reads a lot of actors every couple of seconds). */
const names = new Map<string, string | null>();
async function nameOf(g: Game, ref: string): Promise<string | null> {
  if (ref === "00000014") return "the player";
  if (names.has(ref)) return names.get(ref)!;
  const n = await evalStr(g, `GetName ${HEX(ref)}`).catch(() => null);
  if (n !== null) names.set(ref, n);
  return n;
}
/** Forget cached names (a spawn reuses an id for someone else). */
export function forgetName(ref: string) { const id = ref.toUpperCase(); names.delete(id); prevPos.delete(id); }

/** Build an AwareActor from a VaultStage `scene.snapshot` record. Basic actors need 0 script evals once named;
 *  full (member) actors read only the 5 formula fields not yet in the snapshot (level, light, interior, invis, cham). */
async function actorFromSnap(g: Game, sa: SnapshotActor, mode: "full" | "basic", s: Settings): Promise<AwareActor | null> {
  const [x, y, z] = sa.pos;
  if (x === null || y === null || z === null || sa.heading === null) return null;
  const ref = sa.form_id.toUpperCase(), readAt = Date.now();
  const speed = snapSpeed(ref, x, y, readAt);
  const moving = (speed ?? 0) > 10, running = (speed ?? 0) > 200;
  const per = sa.perception ?? 5, snk = sa.sneak ?? 0;
  const common = {
    ref, readAt, x, y, z, heading: sa.heading, perception: per, sneak: snk, sneaking: sa.sneaking,
    inCombat: sa.in_combat, combatTarget: sa.combat_target ? sa.combat_target.toUpperCase() : null, dead: sa.dead,
    moving, running, ...(speed !== undefined ? { speed } : {}),
    cellId: sa.cell_id ? sa.cell_id.toUpperCase() : null, hp: sa.hp, hpMax: sa.hp_max, limbs: sa.limbs,
    weaponDrawn: sa.weapon_drawn, sitSleep: sa.sit_sleep, packageId: sa.package_id ? sa.package_id.toUpperCase() : null,
    deadSeen: sa.dead_seen.map((d) => d.toUpperCase()), killer: sa.killer ? sa.killer.toUpperCase() : null,
  };
  if (mode === "basic") {
    const name = await nameOf(g, ref);
    return { ...common, name, level: 1, light: 100, exterior: true, invisible: false, noticeReach: null, sightReach: null, basic: true };
  }
  const e = HEX(ref), n = (q: string) => evalNum(g, `${e}.${q}`).catch(() => null);
  const [name, lvl, light, interior, inv, cham] = await Promise.all([
    nameOf(g, ref), n("GetLevel"), n("GetActorLightAmount"), n("IsInInterior"), n("GetAV Invisibility"), n("GetAV Chameleon"),
  ]);
  const base: Inputs = { dist: 0, los: true, inCone: false, light: 100, perception: per, exterior: interior !== 1, observerInCombat: sa.in_combat };
  return {
    ...common, name, level: lvl ?? 1, light: light ?? 100, exterior: interior !== 1, invisible: (inv ?? 0) > 0 || (cham ?? 0) > 0,
    noticeReach: radius(base, "noticed", s), sightReach: radius({ ...base, inCone: true }, "seen", s),
  };
}

/** The basic kit (host 2026-12-05: everyone but members): where it is, its facing, sneaking, combat, dead. Perception,
 *  Sneak, level and light are left at defaults: its pairs use the engine's own detection value, not the formula. */
async function readBasic(g: Game, ref: string, s: Settings): Promise<AwareActor | null> {
  const e = HEX(ref), n = (x: string) => evalNum(g, `${e}.${x}`).catch(() => null), readAt = Date.now();
  const [[x, y, z, h, sneaking, combat, dead], name] = await Promise.all([
    Promise.all(["GetPos X", "GetPos Y", "GetPos Z", "GetAngle Z", "IsSneaking", "IsInCombat", "GetDead"].map(n)), nameOf(g, ref)]);
  if (x === null || y === null || z === null || h === null) return null;
  const ct = combat === 1 ? await evalForm(g, `${e}.GetCombatTarget`).catch(() => null) : null;
  return {
    ref, name, readAt, x, y, z, heading: h, perception: 5, level: 1, sneak: 0, sneaking: sneaking === 1, inCombat: combat === 1,
    combatTarget: ct && !/^0+$/.test(ct.id) ? ct.id.toUpperCase() : null, dead: dead === 1, light: 100, exterior: true, invisible: false, moving: false, running: false,
    noticeReach: null, sightReach: null, basic: true,
  };
}

/** Awareness among `refs` (hex form ids), or among the fully processed actors within `radius` of the player.
 *  `tier`: who gets the full read (members) and who the basic one (engine detection only, no line-of-sight reads);
 *  default full for all. `group`: actors in the same non-null group don't read each other (the horde doesn't watch
 *  itself). Uses VaultStage 0.7.0+ `scene.snapshot` when available, falling back to script evals. */
export async function awareness(g: Game, o: { refs?: string[]; radius?: number; limit?: number; settings?: Settings;
  tier?: (ref: string) => "full" | "basic"; group?: (ref: string) => string | null }): Promise<Awareness> {
  const s = o.settings ?? DEFAULT_SETTINGS, limit = Math.min(16, o.limit ?? 8); // 16: the horde test (5-8 attackers + defenders + a member)
  const snapRes = g.snapshot ? await g.snapshot(true).catch(() => null) : null;
  const snap = snapRes?.ok && snapRes.data ? snapRes.data : null;
  const snapMap = snap ? new Map(snap.actors.map((a) => [a.form_id.toUpperCase(), a] as const)) : null;

  let refs = (o.refs ?? []).map((r) => r.toUpperCase());
  if (!refs.length) {
    if (snapMap) {
      const pl = snapMap.get("00000014");
      const px = pl?.pos[0] ?? 0, py = pl?.pos[1] ?? 0, pz = pl?.pos[2] ?? 0;
      const maxR = o.radius ?? 4000;
      refs = snap!.actors
        .filter((a) => a.form_id.toUpperCase() !== "00000014" && !a.dead && a.pos[0] !== null && a.pos[1] !== null && a.pos[2] !== null)
        .map((a) => ({ r: a.form_id.toUpperCase(), d: pl ? Math.hypot(a.pos[0]! - px, a.pos[1]! - py, a.pos[2]! - pz) : 0 }))
        .filter((x) => x.d <= maxR)
        .sort((a, b) => a.d - b.d)
        .slice(0, limit)
        .map((x) => x.r);
    } else {
      const all = (await actorList(g, "GetActorsByProcessingLevel 0", 40)).filter((r) => r !== "00000014");
      const d = await inBatches(all, 12, async (r) => ({ r, d: await evalNum(g, `${refExpr(r)}.GetDistance player`).catch(() => 1e9) }));
      refs = d.filter((x) => x.d <= (o.radius ?? 4000)).sort((a, b) => a.d - b.d).slice(0, limit).map((x) => x.r);
    }
  }
  const tier = o.tier ?? (() => "full" as const), group = o.group ?? (() => null);
  const actors = (await inBatches(refs.slice(0, limit), 16, (r) => {
    const sa = snapMap?.get(r);
    if (sa) return actorFromSnap(g, sa, tier(r), s);
    return tier(r) === "basic" ? readBasic(g, r, s) : readActor(g, r, s);
  })).filter((a): a is AwareActor => !!a && !a.dead);

  const pairs: AwarePair[] = [];
  const ordered = actors.flatMap((a) => actors.filter((b) => b !== a && !(group(a.ref) !== null && group(a.ref) === group(b.ref))).map((b) => [a, b] as const));

  // Build detection lookup map from snapshot when available
  const snapDet = new Map<string, { value: number; los: boolean }>();
  if (snapMap) {
    for (const a of actors) {
      const sa = snapMap.get(a.ref);
      if (!sa) continue;
      for (const d of sa.detected) snapDet.set(`${a.ref}>${d.form_id.toUpperCase()}`, { value: d.value, los: d.los });
    }
  }

  const reads = await inBatches(ordered, 32, async ([a, b]) => {
    if (snapMap?.has(a.ref)) {
      const rec = snapDet.get(`${a.ref}>${b.ref}`);
      if (rec) return { los: rec.los ? 1 : 0, engine: rec.value };
      // No detection record in HighProcess::detected means unaware (-100); only full-tier observers still verify LOS if needed
      return { los: a.basic ? null : 0, engine: -100 };
    }
    const [los, engine] = await Promise.all([
      a.basic ? Promise.resolve(null) : evalNum(g, `${HEX(a.ref)}.GetLOS ${HEX(b.ref)}`).catch(() => null),
      evalNum(g, `${HEX(a.ref)}.GetDetectionValue ${HEX(b.ref)}`).catch(() => null)]);
    return { los, engine };
  });

  // Movement (script fallback only: snapshot path tracks speed across ticks with zero extra script calls)
  if (!snapMap) {
    await inBatches(actors, 16, async (a) => {
      const e = HEX(a.ref);
      const [x2, y2] = await Promise.all([evalNum(g, `${e}.GetPos X`).catch(() => null), evalNum(g, `${e}.GetPos Y`).catch(() => null)]);
      if (x2 === null || y2 === null) return;
      const dt = Math.max(0.05, (Date.now() - a.readAt) / 1000);
      a.speed = Math.round(Math.hypot(x2 - a.x, y2 - a.y) / dt);
      if (a.speed > 10) a.moving = true;
      if (a.speed > 200) a.running = true;
    });
  }

  const losOf = new Map(ordered.map(([a, b], i) => [`${a.ref}>${b.ref}`, reads[i]!.los]));
  ordered.forEach(([a, b], i) => {
    const dist = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    const los = losOf.get(`${a.ref}>${b.ref}`) === 1 || losOf.get(`${b.ref}>${a.ref}`) === 1; // GetLOS includes the caller's cone
    const inCone = Math.abs(offFacing(a, b)) <= s.fDetectionViewCone / 2;
    const r = detect({ dist, los, inCone, light: b.light, perception: a.perception, exterior: a.exterior, targetSneaking: b.sneaking, targetSneak: b.sneak,
      targetLevel: b.level, observerLevel: a.level, observerInCombat: a.inCombat,
      observerBusy: a.inCombat && !!a.combatTarget && a.combatTarget !== b.ref, targetInvisible: b.invisible, moving: b.moving, running: b.running }, s);
    const engine = reads[i]!.engine;
    pairs.push({ from: a.ref, to: b.ref, dist: Math.round(dist), los, inCone, formula: r.value, engine, state: r.state, agree: engine === null || Math.abs(engine - r.value) <= 1 });
  });
  const corpses = snap
    ? snap.actors.filter((a) => a.dead && a.pos[0] !== null && a.pos[1] !== null && a.pos[2] !== null)
      .map((a) => ({ ref: a.form_id.toUpperCase(), pos: { x: a.pos[0]!, y: a.pos[1]!, z: a.pos[2]! } }))
    : undefined;
  return { at: new Date().toISOString(), actors, pairs, cone: s.fDetectionViewCone, mismatches: pairs.filter((p) => !p.agree).length,
    ...(snap ? { fromSnapshot: true, snapshotUs: snap.us, corpses } : {}) };
}

export function awarenessText(w: Awareness): string {
  const name = (ref: string) => { const a = w.actors.find((x) => x.ref === ref); return a ? `${a.name ?? "?"} (${ref})` : ref; };
  const out = [`${w.actors.length} actors, ${w.pairs.length} pairs; formula and engine disagree on ${w.mismatches}.`];
  for (const a of w.actors) {
    const sees = w.pairs.filter((p) => p.from === a.ref && p.state === "seen").map((p) => name(p.to));
    const notices = w.pairs.filter((p) => p.from === a.ref && p.state === "noticed").map((p) => name(p.to));
    out.push(`${name(a.ref)}${a.inCombat ? " [in combat]" : ""}${a.sneaking ? " [sneaking]" : ""}: Perception ${a.perception}, notices out to ${a.noticeReach ?? "never"}, sees out to ${a.sightReach ?? "never"} in its cone. ` +
      `Sees: ${sees.join(", ") || "nobody"}. Notices: ${notices.join(", ") || "nobody"}.`);
  }
  for (const p of w.pairs.filter((x) => !x.agree)) out.push(`MISMATCH ${name(p.from)} -> ${name(p.to)}: formula ${p.formula}, engine ${p.engine}.`);
  return out.join("\n");
}
