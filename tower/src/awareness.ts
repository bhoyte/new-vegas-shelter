// Who sees, notices or is unaware of whom, for a group of actors at once (wiki/detection-formula.md).
// Per actor: one batch of reads (position, facing, Perception, Sneak, level, sneaking, combat, light, ...).
// Per ordered pair: only line of sight and the engine's own value. The formula (detect.ts) gives the state and reach.
import { type Game, evalNum, evalStr, evalForm, refExpr, inBatches } from "./tools.ts";
import { actorList } from "./perception.ts";
import { detect, radius, offFacing, DEFAULT_SETTINGS, type Inputs, type Settings, type State } from "./detect.ts";

export interface AwareActor {
  ref: string; name: string | null; readAt: number; x: number; y: number; z: number; heading: number;
  perception: number; level: number; sneak: number; sneaking: boolean; inCombat: boolean; dead: boolean;
  light: number; exterior: boolean; invisible: boolean; moving: boolean; running: boolean;
  /** Its current combat target (hex), if any: an observer in combat with someone else is "busy" (Perception x0.8, not x1.2). */
  combatTarget: string | null;
  /** Units per second over the read (positions read twice); > 10 counts as moving, > 200 as running. */
  speed?: number;
  /** Perception alone, any direction: how far it notices a standing target like itself. */
  noticeReach: number | null;
  /** In its view cone, a standing target in daylight: how far it sees one. */
  sightReach: number | null;
}
export interface AwarePair { from: string; to: string; dist: number; los: boolean; inCone: boolean; formula: number; engine: number | null; state: State; agree: boolean }
export interface Awareness { at: string; actors: AwareActor[]; pairs: AwarePair[]; cone: number; mismatches: number }

const HEX = (r: string) => (r === "00000014" ? "player" : refExpr(r));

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

/** Awareness among `refs` (hex form ids), or among the fully processed actors within `radius` of the player. */
export async function awareness(g: Game, o: { refs?: string[]; radius?: number; limit?: number; settings?: Settings }): Promise<Awareness> {
  const s = o.settings ?? DEFAULT_SETTINGS, limit = Math.min(16, o.limit ?? 8); // 16: the horde test (5-8 attackers + defenders + a member)
  let refs = (o.refs ?? []).map((r) => r.toUpperCase());
  if (!refs.length) {
    const all = (await actorList(g, "GetActorsByProcessingLevel 0", 40)).filter((r) => r !== "00000014");
    const d = await inBatches(all, 12, async (r) => ({ r, d: await evalNum(g, `${refExpr(r)}.GetDistance player`).catch(() => 1e9) }));
    refs = d.filter((x) => x.d <= (o.radius ?? 4000)).sort((a, b) => a.d - b.d).slice(0, limit).map((x) => x.r);
  }
  const actors = (await inBatches(refs.slice(0, limit), 3, (r) => readActor(g, r, s))).filter((a): a is AwareActor => !!a && !a.dead);
  const pairs: AwarePair[] = [];
  const ordered = actors.flatMap((a) => actors.filter((b) => b !== a).map((b) => [a, b] as const));
  const reads = await inBatches(ordered, 12, async ([a, b]) => ({
    los: await evalNum(g, `${HEX(a.ref)}.GetLOS ${HEX(b.ref)}`).catch(() => null),
    engine: await evalNum(g, `${HEX(a.ref)}.GetDetectionValue ${HEX(b.ref)}`).catch(() => null),
  }));
  // Movement: IsMoving missed a wandering bighorner (2026-12-03), so also measure it from positions before and after the pair reads.
  await inBatches(actors, 6, async (a) => {
    const e = HEX(a.ref);
    const [x2, y2] = [await evalNum(g, `${e}.GetPos X`).catch(() => null), await evalNum(g, `${e}.GetPos Y`).catch(() => null)];
    if (x2 === null || y2 === null) return;
    const dt = Math.max(0.05, (Date.now() - a.readAt) / 1000);
    a.speed = Math.round(Math.hypot(x2 - a.x, y2 - a.y) / dt);
    if (a.speed > 10) a.moving = true;
    if (a.speed > 200) a.running = true;
  });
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
  return { at: new Date().toISOString(), actors, pairs, cone: s.fDetectionViewCone, mismatches: pairs.filter((p) => !p.agree).length };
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
