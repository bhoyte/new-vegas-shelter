// Perception log: what each NPC noticed, saw and lost, over time (wiki/detection-formula.md, "Perception log").
// The engine keeps only "now" plus one frozen last-seen spot per target. Tower watches the awareness picture
// (awareness.ts) and records the changes, so an NPC has a history: who it saw, doing what, where, and when it lost them.
// A state change counts once it holds for `confirm` reads in a row (threshold flicker would otherwise flood the log).
import * as fs from "node:fs";
import * as path from "node:path";
import { type Game, evalNum, evalStr, refExpr } from "./tools.ts";
import type { Awareness, AwareActor } from "./awareness.ts";
import type { State } from "./detect.ts";

/** heard_shot, saw_death, heard_door: things an NPC witnessed (witness.ts), recorded only, nobody is moved. */
export type Kind = "noticed" | "saw" | "lost_sight" | "lost_track" | "heard_shot" | "saw_death" | "heard_door"
  /** a member's look of someone was retaken and differs from before (vision.ts): what changed, in the observer's memory */
  | "saw_change";
export interface LogEntry {
  at: string;                 // ISO time
  observer: string; observerName: string | null;
  target: string; targetName: string | null;
  kind: Kind;
  dist: number;
  /** Compass direction from the observer to the target (N = +y). */
  bearing: string;
  /** Where the target was (last seen, for lost_sight). */
  pos: { x: number; y: number; z: number };
  /** What the target was doing when seen (filled for "saw"). */
  what?: { weapon?: string | null; weaponOut?: boolean; outfit?: string | null; sneaking?: boolean; inCombat?: boolean; fighting?: string | null; moving?: boolean; running?: boolean;
    /** saw_death: who killed them; heard_door: opened or closed; heard_shot: how loud (the engine's sound level of where it landed) */
    killer?: string | null; door?: "opened" | "closed"; loudness?: number;
    /** heard_shot: the weapon's type (GetWeaponType): 9 launcher, 10 grenade, 11-12 mines, 13 thrown; the place is then
     *  where it went off (the explosion is what's heard), not where the thrower stood */
    weaponType?: number;
    /** saw_change: what's different from the last time (the vision model's words, or the engine's) */
    change?: string };
}

const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
export function bearing(from: { x: number; y: number }, to: { x: number; y: number }): string {
  const a = ((Math.atan2(to.x - from.x, to.y - from.y) * 180) / Math.PI + 360) % 360;
  return COMPASS[Math.round(a / 45) % 8]!;
}

/** Per ordered pair: the confirmed state, a pending one and how many reads it has held, where the target was last seen. */
type Where = { x: number; y: number; z: number; dist: number; bearing: string };
/** lastKnown: where the target was on the last read the observer saw or noticed it (what it knows, not where the target is now). */
export interface PairMemory { state: State; pending: State | null; count: number; lastSeen?: Where; lastKnown?: Where }
export type Memory = Map<string, PairMemory>;

/** Pure: the changes between the remembered states and a new awareness read. Mutates `mem`. */
export function diff(mem: Memory, w: Awareness, confirm = 2): LogEntry[] {
  const out: LogEntry[] = [];
  const byRef = new Map(w.actors.map((a) => [a.ref, a] as const));
  for (const p of w.pairs) {
    const a = byRef.get(p.from), b = byRef.get(p.to);
    if (!a || !b) continue;
    // the engine's own value decides the state when we have it; the formula is the fallback
    const v = p.engine ?? p.formula, state: State = v > 0 ? "seen" : v > -20 ? "noticed" : "unaware";
    const key = `${p.from}>${p.to}`, m = mem.get(key);
    const here = { x: b.x, y: b.y, z: b.z, dist: p.dist, bearing: bearing(a, b) };
    if (!m) { // first sight of this pair: take its state as the baseline; only a first "seen"/"noticed" is news
      mem.set(key, { state, pending: null, count: 0, lastSeen: state === "seen" ? here : undefined, lastKnown: state !== "unaware" ? here : undefined });
      if (state !== "unaware") out.push(entry(w.at, a, b, state === "seen" ? "saw" : "noticed", p.dist, here));
      continue;
    }
    if (state === "seen") m.lastSeen = here;
    if (state !== "unaware") m.lastKnown = here;
    if (state === m.state) { m.pending = null; m.count = 0; continue; }
    if (m.pending === state) m.count++; else { m.pending = state; m.count = 1; }
    if (m.count < confirm) continue;
    const from = m.state;
    m.state = state; m.pending = null; m.count = 0;
    if (state === "seen") out.push(entry(w.at, a, b, "saw", p.dist, here));
    else if (from === "seen") out.push(entry(w.at, a, b, "lost_sight", m.lastSeen?.dist ?? p.dist, m.lastSeen ?? here));
    else if (state === "noticed") out.push(entry(w.at, a, b, "noticed", p.dist, here));
    else out.push(entry(w.at, a, b, "lost_track", m.lastKnown?.dist ?? p.dist, m.lastKnown ?? here));
  }
  return out;
}

function entry(at: string, a: AwareActor, b: AwareActor, kind: Kind, dist: number, where: { x: number; y: number; z: number; bearing: string }): LogEntry {
  return { at, observer: a.ref, observerName: a.name, target: b.ref, targetName: b.name, kind, dist: Math.round(dist), bearing: where.bearing, pos: { x: Math.round(where.x), y: Math.round(where.y), z: Math.round(where.z) } };
}

/** What the target is doing right now: filled into "saw" entries. Script commands only. */
export async function enrich(g: Game, e: LogEntry, b?: AwareActor): Promise<void> {
  const t = e.target === "00000014" ? "player" : refExpr(e.target);
  const [weapon, outfit, out] = await Promise.all([
    evalStr(g, `GetName (${t}.GetEquippedObject 5)`).catch(() => null),
    evalStr(g, `GetName (${t}.GetEquippedObject 2)`).catch(() => null),
    evalNum(g, `${t}.IsWeaponOut`).catch(() => null),
  ]);
  let fighting: string | null = null;
  if (b?.combatTarget) fighting = await evalStr(g, `GetName ${refExpr(b.combatTarget)}`).catch(() => null);
  e.what = { weapon: weapon || null, weaponOut: out === 1, outfit: outfit || null, sneaking: b?.sneaking, inCombat: b?.inCombat, fighting, moving: b?.moving, running: b?.running };
}

/** "a Service Rifle", "an Assault Carbine", "Dynamite" (sold by the stick: no article). Pure. */
export function withArticle(name: string): string {
  if (/^(dynamite|long fuse dynamite|c-4|c4)/i.test(name)) return name;
  return /^[aeiou]/i.test(name) ? `an ${name}` : `a ${name}`;
}

/** One entry as a plain line, from the observer's side. */
export function line(e: LogEntry, withObserver = false): string {
  const t = new Date(e.at).toLocaleTimeString("en-GB"), who = `${e.targetName ?? "someone"} [${e.target}]`;
  const head = withObserver ? `${e.observerName ?? e.observer}: ` : "";
  if (e.kind === "saw") {
    const w = e.what ?? {};
    const doing = [w.sneaking ? "crouched" : null, w.running ? "running" : w.moving ? "moving" : null,
      w.weaponOut && w.weapon ? `${w.weapon} drawn` : w.weapon ? `carrying a ${w.weapon}` : null, w.outfit ? `wearing ${w.outfit}` : null,
      w.inCombat ? (w.fighting ? `fighting ${w.fighting}` : "in a fight") : null].filter(Boolean).join(", ");
    return `${t} ${head}saw ${who} ${e.dist} away to the ${e.bearing}${doing ? `: ${doing}` : ""}`;
  }
  if (e.kind === "lost_sight") return `${t} ${head}lost sight of ${who}; last seen ${e.dist} away to the ${e.bearing}`;
  if (e.kind === "heard_shot") {
    const wt = e.what?.weaponType, w = e.what?.weapon;
    if (wt !== undefined && wt >= 9 && wt <= 13) { // explosives: what's heard is the blast, where it went off
      const how = wt === 9 ? `fired ${w ? withArticle(w) : "a launcher"}` : wt === 11 || wt === 12 ? `set ${w ? withArticle(w) : "a mine"}` : `threw ${w ? withArticle(w) : "something"}`;
      return `${t} ${head}heard an explosion ${e.dist} away to the ${e.bearing} (${who} ${how})`;
    }
    return `${t} ${head}heard ${who} fire${w ? ` ${withArticle(w)}` : ""} ${e.dist} away to the ${e.bearing}`;
  }
  if (e.kind === "saw_change") return `${t} ${head}saw that ${who} had changed since last time: ${e.what?.change ?? "they look different"}`;
  if (e.kind === "saw_death") return `${t} ${head}saw ${who} die ${e.dist} away to the ${e.bearing}${e.what?.killer ? `, killed by ${e.what.killer}` : ""}`;
  if (e.kind === "heard_door") return `${t} ${head}heard ${e.targetName ?? "a door"} ${e.what?.door ?? "open"} ${e.dist} away to the ${e.bearing}`;
  if (e.kind === "noticed") return `${t} ${head}sensed ${who} ${e.dist} away to the ${e.bearing}, without seeing them`;
  return `${t} ${head}lost track of ${who}; last sensed ${e.dist} away to the ${e.bearing}`;
}

/** The log on disk (append-only JSONL) plus the last entries per observer in memory. */
export class PerceptionLog {
  readonly file: string;
  private recent: LogEntry[] = [];
  readonly mem: Memory = new Map();
  private keep: number;
  constructor(dataDir: string, keep = 2000) {
    this.keep = keep;
    this.file = path.join(dataDir, "perception-log.jsonl");
    try { this.recent = fs.readFileSync(this.file, "utf8").trim().split("\n").filter(Boolean).slice(-keep).map((l) => JSON.parse(l)); } catch { /* new log */ }
  }
  add(es: LogEntry[]) {
    if (!es.length) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.appendFileSync(this.file, es.map((e) => JSON.stringify(e)).join("\n") + "\n");
    this.recent.push(...es);
    if (this.recent.length > this.keep) this.recent.splice(0, this.recent.length - this.keep);
    try { this.onAdd?.(es); } catch { /* a listener must not stop the log */ }
  }
  /** Called with every batch written (speech.ts listens for members' cues). */
  onAdd?: (es: LogEntry[]) => void;
  /** Entries for one observer (or all), newest last. */
  of(ref?: string, limit = 30, since?: string): LogEntry[] {
    return this.recent.filter((e) => (!ref || e.observer === ref.toUpperCase()) && (!since || e.at > since)).slice(-limit);
  }
  /** Forget the pair states (e.g. a new game session): the next read becomes the baseline again. */
  resetStates() { this.mem.clear(); }
}
