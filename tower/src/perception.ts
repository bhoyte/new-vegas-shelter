// What NPCs perceive, read from the running game through script commands only (rung 2 of ADR-004: vanilla, JIP LN,
// JohnnyGuitar; no offsets). Probed 2026-11-28 in Goodsprings (wiki/perception.md has the findings and the gaps).
//
// What the game gives us:
//   sight      - vanilla GetLOS (line of sight, 1/0), JIP GetDetectionValue (the engine's detection number for one
//                target: > 0 detected, -100 = no data), JIP GetDetectedActors / GetDetectingActors (the actor's own
//                detection lists, HighProcess +0x25C / +0x260, filtered to value > 0), vanilla GetHeadingAngle
//                (how far it would turn to face the target: near 0 = facing it).
//   light      - JIP GetActorLightAmount (light on the actor; 100 in Goodsprings daylight).
//   activity   - the current package's editor ID (xNVSE GetCurrentPackage) and the AI procedure (vanilla
//                GetCurrentAIProcedure, numbered as JIP's eProcedure: 7 wander, 17 done, 46 use idle marker seen).
//   combat     - JIP GetCombatTargets / GetCombatAllies / IsFleeing / GetTargetUnreachable.
//   ground     - JohnnyGuitar GetPointInNavMesh x y z 0 <max>: the nearest navmesh point within <max>, or none.
// Only "high process" actors (JIP GetActorProcessingLevel 0) run their senses; others have no detection data.
// beliefs   - VaultStage 0.4.0 npc.detection (rung 3): the raw records, with the level, where the actor believes
//              the other is (DetectionViewData +0x0C) and a timestamp. Optional: an older plugin says so.
// Not readable here: hearing (detection events), cover.

import { type Game, type DetectionRecord, ToolError, evalNum, evalStr, evalForm, refExpr, inBatches } from "./tools.ts";

/** The engine's detection levels (decomp include/BaseProcess.h:425-436, `_DetectionLevel`). */
export const LEVELS = ["lost", "unseen", "noticed", "seen"];

/** One raw detection record (VaultStage 0.4.0 npc.detection) made readable: where this actor believes the other one
 *  is, against where it really is now. */
export interface Belief {
  ref: string; name: string | null;
  /** "detects" (value > 0) or "lost". Not taken from the record's level field: see engineLevel. */
  level: string; value: number; los: boolean;
  /** The record's +0x04 as read. 3 for NPC-to-NPC records with value > 0, but 0 for records of the player even while
   *  value > 0 and in sight (Goodsprings tour 2026-11-29: Chet, Easy Pete, mantises), so the label doesn't use it. */
  engineLevel: number;
  thinksAt: Pos | null; // the record's location; null = never placed (the engine leaves 0,0,0 and no time)
  actuallyAt: Pos | null; // GetPos now
  off: number | null; // distance between the two: how wrong (or stale) the belief is
  time: number | null; // raw stamp of the last position fix: real-time seconds, zero point unknown (2026-11-29)
  staleBy: number | null; // seconds this fix is older than the actor's freshest record (a stand-in for "how long ago")
}

/** JIP LN nvse/GameForms.h `eProcedure` (its comment: checked against the GECK wiki). In game 2026-11-28: bighorners
 *  and a raven wandering = 7, a settler raking at a raking marker = 46, Easy Pete in his chair package = 17. */
export const PROCEDURES = [
  "travel", "activate", "acquire", "wait", "dialogue", "greet", "greet dead", "wander", "sleep", "observe combat",
  "eat", "follow", "escort", "combat", "alarm", "pursue", "flee", "done", "yield", "travel to target",
  "create follow", "get up", "mount horse", "dismount horse", "do nothing", "unknown 25", "unknown 26", "accompany",
  "use item at", "sandman", "wait in ambush", "surface", "wait for spell", "choose cast", "flee (not combat)",
  "remove worn items", "search", "clear mount position", "summon creature defend", "avoid area", "unequip armor",
  "patrol", "use weapon", "dialogue activate", "guard", "sandbox", "use idle marker", "take back item", "sitting",
  "movement blocked", "cannibal feed",
];
export const procedureName = (n: number | null) => (n === null || n < 0 ? null : PROCEDURES[n] ?? `procedure ${n}`);
/** JIP GetPCDetectionState (GameObjects.cpp PlayerCharacter::GetDetectionState). */
// JIP GetPCDetectionState 0-3. The game labels 0 "hidden" (the sneak-meter word), but it only means no one detects
// the player, sneaking or not, so Tower says "unnoticed".
export const PC_STATES = ["unnoticed", "caution", "detected", "danger"];

type Pos = { x: number; y: number; z: number };
const r1 = (v: number) => Math.round(v * 10) / 10;
const isNull = (id: string) => /^0+$/.test(id);

/** An actor list from a command that returns an array; JIP returns no array for "none" (ar_Size -1). */
export async function actorList(g: Game, expr: string, max = 40): Promise<string[]> {
  const n = await evalNum(g, `ar_Size (${expr})`).catch(() => -1);
  if (n <= 0) return [];
  const ids = await inBatches([...Array(Math.min(n, max)).keys()], 12, (i) => evalForm(g, `(${expr})[${i}]`));
  return [...new Set(ids.filter((x) => x && !isNull(x.id)).map((x) => x!.id))];
}

/** Nearest navmesh point within `max` of a point (JohnnyGuitar GetPointInNavMesh; loaded cells only). */
export async function navNearest(g: Game, p: Pos, max: number): Promise<{ point: Pos; dist: number } | null> {
  const e = `(GetPointInNavMesh ${p.x.toFixed(1)} ${p.y.toFixed(1)} ${p.z.toFixed(1)} 0 ${max.toFixed(1)})`;
  const n = await evalNum(g, `ar_Size ${e}`).catch(() => -1);
  if (n < 4) return null;
  const [x, y, z, d] = await Promise.all([0, 1, 2, 3].map((i) => evalNum(g, `${e}[${i}]`)));
  return { point: { x: r1(x), y: r1(y), z: r1(z) }, dist: r1(d) };
}

export interface Other {
  ref: string;
  name: string | null;
  dist: number | null;
  value: number | null; // the detection number: > 0 detected; -100 no data
  sees: boolean | null; // line of sight
  facing: number | null; // degrees it would turn to face the other (only for the ones this actor detects)
}

export interface Perception {
  ref: string; expr: string; name: string | null; editorId: string | null; kind: string;
  pos: Pos | null; heading: number | null; dist: number | null; dead: boolean; health: number | null;
  processed: boolean; // high process: the game runs its senses
  doing: { package: string | null; procedure: string | null; procedureId: number | null; inCombat: boolean; fleeing: boolean; targetUnreachable: boolean; sneaking: boolean };
  senses: { light: number | null; perception: number | null };
  ground: { onNavmesh: boolean; navmeshDist: number | null } | null;
  player: { itDetects: number | null; itSees: boolean | null; playerSees: boolean | null; level: number | null; facing: number | null };
  detects: Other[];
  detectedBy: Other[];
  combatTargets: Other[];
  combatAllies: Other[];
  /** From VaultStage 0.4.0: every record, not only value > 0. null when the plugin can't read them. */
  beliefs: { about: Belief[]; by: Belief[] } | null;
  beliefsNote?: string;
}

/** Read an actor's detection records through VaultStage and resolve names and current positions. */
export async function beliefs(g: Game, e: string, max = 24): Promise<{ about: Belief[]; by: Belief[] } | { note: string }> {
  if (!g.detection) return { note: "this Tower has no detection reader" };
  const r = await g.detection(e);
  if (!r.ok || !r.data) return { note: r.err === "unknown_command" ? "needs VaultStage 0.4.0 (npc.detection); the game runs an older plugin" : `npc.detection: ${r.err ?? "failed"}` };
  const one = async (d: DetectionRecord): Promise<Belief> => {
    const oe = refExpr(d.form_id);
    const [name, x, y, z] = await Promise.all([evalStr(g, `GetName ${oe}`), num(g, `${oe}.GetPos X`), num(g, `${oe}.GetPos Y`), num(g, `${oe}.GetPos Z`)]);
    // never placed: 0,0,0 with a NaN stamp (seen 2026-11-29 for every target an actor hadn't located)
    const placed = d.pos.length === 3 && d.pos.every((v) => typeof v === "number") && d.pos.some((v) => v !== 0);
    const thinksAt = placed ? { x: r1(d.pos[0]!), y: r1(d.pos[1]!), z: r1(d.pos[2]!) } : null;
    const actuallyAt = x !== null && y !== null && z !== null ? { x: r1(x), y: r1(y), z: r1(z) } : null;
    const off = thinksAt && actuallyAt ? Math.round(Math.hypot(thinksAt.x - actuallyAt.x, thinksAt.y - actuallyAt.y, thinksAt.z - actuallyAt.z)) : null;
    const id = d.form_id.toUpperCase();
    return { ref: id, name: id === "00000014" ? `the player (${name || "?"})` : name || null, level: d.value > 0 ? "detects" : "lost", engineLevel: d.level, value: d.value, los: d.los, thinksAt, actuallyAt, off, time: placed ? d.time : null, staleBy: null };
  };
  const [about, by] = await Promise.all([inBatches(r.data.detected.slice(0, max), 6, one), inBatches(r.data.detecting.slice(0, max), 6, one)]);
  const times = about.map((b) => b.time).filter((t): t is number => typeof t === "number");
  const freshest = times.length ? Math.max(...times) : null;
  for (const b of about) b.staleBy = freshest !== null && b.time !== null ? Math.round(freshest - b.time) : null;
  // detected first, highest detection value first
  about.sort((a, b) => b.value - a.value);
  return { about, by };
}

const num = (g: Game, e: string) => evalNum(g, e).catch(() => null);
/** GetDistance gives 3.40282e+38 (FLT_MAX) for an actor in another cell (Goodsprings tour 2026-11-29, from inside the
 *  general store): report that as null, "elsewhere", not as a distance. */
const distance = (d: number | null) => (d === null || d > 1e30 ? null : Math.round(d));
const yes = (v: number | null) => (v === null ? null : v === 1);

/** One actor's view of the world right now. Values move from second to second (the settler's detection value of the
 *  player went -17 -> 42 in a minute as it raked), so read this as a snapshot. */
export async function perceive(g: Game, refHex: string, o: { max?: number } = {}): Promise<Perception> {
  const max = o.max ?? 12;
  const e = refExpr(refHex);
  const base = await evalForm(g, `${e}.GetBaseObject`);
  if (!base) throw new ToolError(`no such ref: ${refHex}`);
  if (base.type !== 0x2a && base.type !== 0x2b) throw new ToolError(`${refHex} isn't an actor`);
  const [name, editorId, pkg] = await Promise.all([evalStr(g, `GetName ${e}`), evalStr(g, `GetEditorID (${e}.GetBaseObject)`), evalStr(g, `GetEditorID (${e}.GetCurrentPackage)`)]);
  const [x, y, z, heading, dist, dead, health, level, proc, combat, flee, unreach, sneak, light, per] = await Promise.all([
    "GetPos X", "GetPos Y", "GetPos Z", "GetAngle Z", "GetDistance player", "GetDead", "GetAV Health", "GetActorProcessingLevel",
    "GetCurrentAIProcedure", "IsInCombat", "IsFleeing", "GetTargetUnreachable", "IsSneaking", "GetActorLightAmount", "GetAV Perception",
  ].map((c) => num(g, `${e}.${c}`)));
  const [pValue, pSees, pSeen, pLevel, pFacing] = await Promise.all([
    num(g, `${e}.GetDetectionValue player`), num(g, `${e}.GetLOS player`), num(g, `player.GetLOS ${e}`),
    num(g, `player.GetDetectionLevel ${e}`), num(g, `${e}.GetHeadingAngle player`),
  ]);
  const pos = [x, y, z].every((v) => v !== null) ? { x: r1(x!), y: r1(y!), z: r1(z!) } : null;
  const processed = level === 0;
  const [detIds, byIds, tgtIds, allyIds] = processed
    ? await Promise.all([`${e}.GetDetectedActors`, `${e}.GetDetectingActors`, `${e}.GetCombatTargets`, `${e}.GetCombatAllies`].map((l) => actorList(g, l, max)))
    : [[], [], [], []];
  const other = (id: string, mine: boolean) => async (): Promise<Other> => {
    const oe = refExpr(id);
    const [n, d, v, s, f] = await Promise.all([
      evalStr(g, `GetName ${oe}`), num(g, `${e}.GetDistance ${oe}`),
      num(g, mine ? `${e}.GetDetectionValue ${oe}` : `${oe}.GetDetectionValue ${e}`),
      num(g, mine ? `${e}.GetLOS ${oe}` : `${oe}.GetLOS ${e}`),
      mine ? num(g, `${e}.GetHeadingAngle ${oe}`) : Promise.resolve(null),
    ]);
    return { ref: id, name: id === "00000014" ? `the player (${n || "?"})` : n || null, dist: distance(d), value: v, sees: yes(s), facing: f === null ? null : Math.round(f) };
  };
  const many = (ids: string[], mine: boolean) => inBatches(ids, 6, (id) => other(id, mine)());
  const [detects, detectedBy, combatTargets, combatAllies] = await Promise.all([many(detIds, true), many(byIds, false), many(tgtIds, true), many(allyIds, true)]);
  const nav = pos ? await navNearest(g, pos, 128).catch(() => null) : null;
  const b = processed ? await beliefs(g, e).catch((x) => ({ note: String(x?.message ?? x) })) : { note: "not processed: no records" };
  return {
    beliefs: "note" in b ? null : b,
    ...("note" in b ? { beliefsNote: b.note } : {}),
    ref: refHex.toUpperCase(), expr: e, name: name || null, editorId: editorId || null, kind: base.type === 0x2a ? "npc" : "creature",
    pos, heading: heading === null ? null : r1(heading), dist: distance(dist), dead: dead === 1, health,
    processed,
    doing: { package: pkg || null, procedure: procedureName(proc), procedureId: proc, inCombat: combat === 1, fleeing: flee === 1, targetUnreachable: unreach === 1, sneaking: sneak === 1 },
    senses: { light, perception: per },
    ground: pos ? { onNavmesh: !!nav && nav.dist <= 32, navmeshDist: nav ? nav.dist : null } : null,
    player: { itDetects: pValue, itSees: yes(pSees), playerSees: yes(pSeen), level: pLevel, facing: pFacing === null ? null : Math.round(pFacing) },
    detects, detectedBy, combatTargets, combatAllies,
  };
}

const who = (xs: Other[]) => xs.map((o) => `${o.name ?? o.ref}${o.sees ? " (in sight)" : ""}`).join(", ");

/** The same snapshot in a few plain lines, for a model or a person. */
export function describe(p: Perception): string {
  const nm = p.name ?? p.editorId ?? p.ref;
  if (p.dead) return `${nm} is dead.`;
  const lines = [`${nm} (${p.kind}, ${p.ref}), ${p.dist ?? "?"} from the player.`];
  const act = [p.doing.procedure, p.doing.package && `package ${p.doing.package}`].filter(Boolean).join(", ");
  if (act) lines.push(`Doing: ${act}${p.doing.inCombat ? "; in combat" : ""}${p.doing.fleeing ? "; fleeing" : ""}${p.doing.sneaking ? "; sneaking" : ""}${p.doing.targetUnreachable ? "; can't reach its target" : ""}.`);
  if (!p.processed) {
    lines.push("Not fully processed by the game (too far or not loaded): it has no senses running, so it knows of no one.");
    return lines.join("\n");
  }
  const pl = p.player;
  lines.push(pl.itDetects !== null && pl.itDetects > 0
    ? `It detects the player (value ${pl.itDetects}${pl.itSees ? ", in sight" : ", not in sight"}).`
    : `It doesn't detect the player${pl.itSees ? " though it has line of sight" : ""}.`);
  if (p.detects.length) lines.push(`Detects: ${who(p.detects)}.`);
  if (p.detectedBy.length) lines.push(`Detected by: ${p.detectedBy.map((o) => o.name ?? o.ref).join(", ")}.`);
  if (p.combatTargets.length) lines.push(`Fighting: ${who(p.combatTargets)}.`);
  if (p.combatAllies.length) lines.push(`Allies in the fight: ${who(p.combatAllies)}.`);
  if (p.beliefs) {
    const placed = p.beliefs.about.filter((b) => b.thinksAt);
    const never = p.beliefs.about.length - placed.length;
    const one = (b: Belief) => `${b.name ?? b.ref}: ${b.level}${b.los ? ", in sight" : ""}${b.off !== null ? (b.off <= 16 ? ", knows where they are" : `, places them ${b.off} from where they are`) : ""}${b.staleBy ? ` (fix ${b.staleBy} s older than its newest)` : ""}`;
    if (placed.length) lines.push(`What it believes (engine records): ${placed.map(one).join("; ")}.`);
    if (never) lines.push(`${never} more it keeps a record of but has never placed.`);
    if (!p.beliefs.about.length) lines.push("It keeps no detection records right now.");
  } else if (p.beliefsNote) lines.push(`Beliefs: ${p.beliefsNote}.`);
  if (p.senses.light !== null) lines.push(`Light on it: ${p.senses.light}.`);
  if (p.ground) lines.push(p.ground.onNavmesh ? "Standing on navmesh." : p.ground.navmeshDist === null ? "No navmesh within 128 of its feet." : `Navmesh ${p.ground.navmeshDist} from its feet.`);
  return lines.join("\n");
}

export interface SceneActor {
  ref: string; name: string | null; editorId: string | null; dist: number | null; dead: boolean;
  procedure: string | null; package: string | null; inCombat: boolean;
  detectsPlayer: number | null; seesPlayer: boolean | null; detects: { ref: string; name: string }[]; // whom it detects
}

/** Everyone the game is fully processing near the player, and who knows about whom. */
export async function scene(g: Game, o: { radius: number; limit: number }) {
  const ids = await actorList(g, "GetActorsByProcessingLevel 0", 80);
  const actors = await inBatches(ids, 6, async (id): Promise<SceneActor> => {
    const e = refExpr(id);
    const [name, editorId, pkg] = await Promise.all([evalStr(g, `GetName ${e}`), evalStr(g, `GetEditorID (${e}.GetBaseObject)`), evalStr(g, `GetEditorID (${e}.GetCurrentPackage)`)]);
    const [dist, dead, proc, combat, value, sees] = await Promise.all(["GetDistance player", "GetDead", "GetCurrentAIProcedure", "IsInCombat", "GetDetectionValue player", "GetLOS player"].map((c) => num(g, `${e}.${c}`)));
    return { ref: id, name: name || null, editorId: editorId || null, dist: distance(dist), dead: dead === 1, procedure: procedureName(proc), package: pkg || null, inCombat: combat === 1, detectsPlayer: value, seesPlayer: yes(sees), detects: [] };
  });
  const near = actors.filter((a) => a.dist === null || a.dist <= o.radius).sort((a, b) => (a.dist ?? 1e9) - (b.dist ?? 1e9)).slice(0, o.limit);
  const names = new Map(actors.map((a) => [a.ref, a.name ?? a.editorId ?? a.ref]));
  names.set("00000014", "the player");
  const nameOf = async (id: string) => {
    if (!names.has(id)) names.set(id, (await evalStr(g, `GetName ${refExpr(id)}`)) || id); // detected but not processed itself
    return names.get(id)!;
  };
  await inBatches(near, 6, async (a) => {
    const ids = await actorList(g, `${refExpr(a.ref)}.GetDetectedActors`, 20);
    a.detects = [];
    for (const id of ids) a.detects.push({ ref: id, name: await nameOf(id) });
  });
  const [state, sneaking] = await Promise.all([num(g, "GetPCDetectionState"), num(g, "player.IsSneaking")]);
  const player = { state: state === null || state < 0 ? null : PC_STATES[state] ?? String(state), sneaking: sneaking === 1, detectedBy: near.filter((a) => (a.detectsPlayer ?? 0) > 0).map((a) => a.name ?? a.ref) };
  return { processed: actors.length, actors: near, player };
}
