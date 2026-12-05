// Hearing: when an NPC fires, the NPCs around it notice, the way they would in real life or a modern game.
// Vanilla FNV only lets the shooter's enemies react to gunfire; townsfolk and friends keep walking.
//
// Source: VaultStage 0.6.0 `world.noise` (the engine's own record of where a round landed, with the shooter: confirmed
// 2026-12-04, wiki/detection-formula.md) and `world.hit` naming an actor as attacker. Each gives a *shot* at the
// shooter's position (read on arrival, ~0.1 s late). One shot per shooter per `burstS` (automatic fire = one burst).
//
// Who hears: every fully processed actor (GetActorsByProcessingLevel 0) within `shotRadius` of the shooter
// (`interiorMult` x indoors), not dead, not the shooter, not the player, not already fighting.
// What they do (engine commands only, each checked in game 2026-12-05 before use):
//   turn   face the shooter: SetAngle Z stepped over `turnMs` (Look did not turn a free NPC's body: 0/9 trials)
//   alert  draw their weapon: SetAlert 1 (9/9 trials), if they carry one
//   freeze stop where they are for freezeS s (SetRestrained 1, then 0): the show is a performance (host 2026-12-05)
// Not yet: investigate (walk over), civilians fleeing or taking cover (Confidence 0 + StartCombat makes a settler run,
// but puts it in combat with the shooter: not acceptable as is).

import { type Game, evalNum, evalForm, refExpr } from "./tools.ts";
import { actorList } from "./perception.ts";
import type { WorldEntry } from "./world-events.ts";

type Pos = { x: number; y: number; z: number };
export interface HearingSettings { on: boolean; shotRadius: number; interiorMult: number; burstS: number; cooldownS: number; turnMs: number; alert: boolean; freezeS: number }
export const DEFAULT_HEARING: HearingSettings = { on: false, shotRadius: 5000, interiorMult: 0.5, burstS: 2, cooldownS: 10, turnMs: 600, alert: true, freezeS: 4 };

export interface Reaction {
  at: string; listener: string; listenerName: string | null; shooter: string; shooterName: string | null;
  dist: number; bearing: string; turnedFrom: number | null; alerted: boolean; froze: number; ms: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
/** Compass heading in degrees (0 = north = +y, clockwise), as the game's GetAngle Z. */
export const headingTo = (from: Pos, to: Pos) => ((Math.atan2(to.x - from.x, to.y - from.y) * 180) / Math.PI + 360) % 360;
export const compass = (deg: number) => COMPASS[Math.round(deg / 45) % 8];
/** Shortest signed turn from heading a to heading b, in degrees (-180..180]. */
export const turnBy = (a: number, b: number) => { const d = (((b - a) % 360) + 540) % 360 - 180; return d === -180 ? 180 : d; };
/** The headings to set, in steps of at most `maxStep` degrees, ending exactly on `to`. */
export function turnSteps(from: number, to: number, maxStep = 30): number[] {
  const d = turnBy(from, to), n = Math.max(1, Math.ceil(Math.abs(d) / maxStep));
  return [...Array(n).keys()].map((i) => (((from + (d * (i + 1)) / n) % 360) + 360) % 360);
}
/** Who hears a shot: pure, so the radius rule is testable. */
export function hears(s: HearingSettings, listener: Pos & { interior?: boolean }, shot: Pos): { yes: boolean; dist: number } {
  const dist = Math.hypot(listener.x - shot.x, listener.y - shot.y, listener.z - shot.z);
  return { yes: dist <= s.shotRadius * (listener.interior ? s.interiorMult : 1), dist };
}

const posOf = async (g: Game, ref: string): Promise<Pos | null> => {
  const r = ref === "00000014" ? "player" : refExpr(ref);
  const [x, y, z] = await Promise.all(["X", "Y", "Z"].map((k) => evalNum(g, `${r}.GetPos ${k}`).catch(() => NaN)));
  return [x, y, z].every(Number.isFinite) ? { x, y, z } : null;
};

/** Turn an actor to face a point, a few degrees at a time so it reads as a turn, not a snap. Returns the start heading. */
export async function turnToward(g: Game, ref: string, to: Pos, ms = 600): Promise<number | null> {
  const r = refExpr(ref);
  const [me, h] = await Promise.all([posOf(g, ref), evalNum(g, `${r}.GetAngle Z`).catch(() => NaN)]);
  if (!me || !Number.isFinite(h)) return null;
  const steps = turnSteps(h, headingTo(me, to));
  for (const a of steps) { await g.run(`${ref}.SetAngle Z ${a.toFixed(1)}`); if (steps.length > 1) await sleep(ms / steps.length); }
  return h;
}

export class Hearing {
  s: HearingSettings = { ...DEFAULT_HEARING };
  reactions: Reaction[] = [];
  private lastShot = new Map<string, number>();   // shooter -> ms
  private lastReact = new Map<string, number>();  // listener -> ms
  private g: Game;
  private onReact?: (r: Reaction) => void;
  constructor(g: Game, onReact?: (r: Reaction) => void) { this.g = g; this.onReact = onReact; }

  set(o: Partial<HearingSettings>) {
    for (const k of Object.keys(DEFAULT_HEARING) as (keyof HearingSettings)[]) {
      const v = (o as any)[k];
      if (v === undefined) continue;
      if (typeof DEFAULT_HEARING[k] === "boolean") (this.s as any)[k] = !!v;
      else if (Number.isFinite(Number(v))) (this.s as any)[k] = Number(v);
    }
    return this.s;
  }

  /** A world entry from WorldLog: noise (the maker fired) or hit (an actor attacker fired). */
  async onWorld(w: WorldEntry): Promise<void> {
    if (!this.s.on) return;
    let shooter: string | undefined, at: Pos | null | undefined;
    if (w.kind === "noise" && w.actor) { shooter = w.actor.ref; at = w.sourcePos; }
    else if (w.kind === "hit" && w.other && /^FF|^00/.test(w.other.ref)) shooter = w.other.ref;
    if (!shooter || shooter === "00000014") return;
    const now = Date.now();
    if (now - (this.lastShot.get(shooter) ?? 0) < this.s.burstS * 1000) return;
    this.lastShot.set(shooter, now);
    if (!at) {
      // a hit names the attacker: only an actor counts (projectiles and the player's bullets are skipped)
      const t = await evalNum(this.g, `GetType (${refExpr(shooter)}.GetBaseObject)`).catch(() => NaN);
      if (t !== 42 && t !== 43) return; // NPC_ 42, CREA 43 (xNVSE FormType)
      at = await posOf(this.g, shooter);
    }
    if (!at) return;
    await this.shot(shooter, at, w.kind === "noise" ? w.actor?.name ?? null : w.other?.name ?? null);
  }

  private async shot(shooter: string, at: Pos, shooterName: string | null) {
    const ids = await actorList(this.g, "GetActorsByProcessingLevel 0", 40).catch(() => [] as string[]);
    const now = Date.now();
    const jobs = ids.filter((id) => id !== shooter && id !== "00000014" && now - (this.lastReact.get(id) ?? 0) > this.s.cooldownS * 1000);
    await Promise.all(jobs.map(async (id) => {
      const r = refExpr(id);
      const [p, dead, fighting, inside] = await Promise.all([posOf(this.g, id), evalNum(this.g, `${r}.GetDead`).catch(() => 1),
        evalNum(this.g, `${r}.IsInCombat`).catch(() => 1), evalNum(this.g, `${r}.IsInInterior`).catch(() => 0)]);
      if (!p || dead === 1 || fighting === 1) return;
      const h = hears(this.s, { ...p, interior: inside === 1 }, at);
      if (!h.yes) return;
      this.lastReact.set(id, Date.now());
      const t0 = Date.now();
      // only people draw a weapon (creatures report an "equipped weapon" too: bighorners did, 2026-12-05)
      const person = (await evalNum(this.g, `GetType (${r}.GetBaseObject)`).catch(() => NaN)) === 42;
      const armed = this.s.alert && person ? await evalForm(this.g, `${r}.GetEquippedObject 5`).catch(() => null) : null;
      if (armed) await this.g.run(`${id}.SetAlert 1`);
      // The show is a performance: the listener stops where it is and keeps facing the shots for freezeS seconds
      // (its own walking AI would turn it away again within a second: 2026-12-05). Only release what we froze.
      let froze = 0;
      if (this.s.freezeS > 0 && (await evalNum(this.g, `${r}.GetRestrained`).catch(() => 1)) === 0) {
        froze = this.s.freezeS;
        await this.g.run(`${id}.SetRestrained 1`);
        setTimeout(() => { this.g.run(`${id}.SetRestrained 0`).catch(() => {}); }, froze * 1000);
      }
      const from = await turnToward(this.g, id, at, this.s.turnMs);
      const [name, sName] = await Promise.all([this.name(id), shooterName ? Promise.resolve(shooterName) : this.name(shooter)]);
      const rec: Reaction = { at: new Date().toISOString(), listener: id, listenerName: name, shooter, shooterName: sName,
        dist: Math.round(h.dist), bearing: compass(headingTo(p, at)), turnedFrom: from, alerted: !!armed, froze, ms: Date.now() - t0 };
      this.reactions.push(rec);
      if (this.reactions.length > 300) this.reactions.splice(0, this.reactions.length - 300);
      this.onReact?.(rec);
    }));
  }

  private async name(id: string) {
    const a = await this.g.eval(`GetName ${refExpr(id)}`).catch(() => null);
    return a?.ok && typeof a.data?.str === "string" ? a.data.str : null;
  }
}

export const reactionLine = (r: Reaction) =>
  `${r.at.slice(11, 19)} ${r.listenerName ?? r.listener} (${r.listener}) heard ${r.shooterName ?? r.shooter} fire ${r.dist} away to the ${r.bearing}: turned to face it${r.turnedFrom !== null ? ` (was facing ${Math.round(r.turnedFrom)})` : ""}${r.alerted ? ", weapon drawn" : ""}${r.froze ? `, held still ${r.froze} s` : ""} (${r.ms} ms)`;
