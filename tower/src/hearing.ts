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

import { type Game, evalNum, evalForm, refExpr, inBatches } from "./tools.ts";
import { actorList } from "./perception.ts";

type Pos = { x: number; y: number; z: number };
export interface HearingSettings { on: boolean; shotRadius: number; interiorMult: number; burstS: number; cooldownS: number; turnMs: number; alert: boolean; freezeS: number }
export const DEFAULT_HEARING: HearingSettings = { on: false, shotRadius: 5000, interiorMult: 0.5, burstS: 2, cooldownS: 10, turnMs: 600, alert: true, freezeS: 4 };

export interface Reaction {
  at: string; listener: string; listenerName: string | null; shooter: string; shooterName: string | null;
  dist: number; bearing: string; turnedFrom: number | null; alerted: boolean; froze: number; ms: number;
  /** ms from the shot's stage timestamp to the first turn step */
  startedMs: number;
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

/** What we know about a processed actor, refreshed in the background so a shot needs no reads before the cue. */
interface Listener { id: string; name: string | null; person: boolean; armed: boolean; pos: Pos; dead: boolean; fighting: boolean; restrained: boolean; interior: boolean; seen: number }

export class Hearing {
  s: HearingSettings = { ...DEFAULT_HEARING };
  reactions: Reaction[] = [];
  private lastShot = new Map<string, number>();   // shooter -> ms
  private lastReact = new Map<string, number>();  // listener -> ms
  private roster = new Map<string, Listener>();
  private timer: NodeJS.Timeout | null = null;
  private refreshing = false;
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
    if (this.s.on && !this.timer) { this.timer = setInterval(() => this.refresh().catch(() => {}), 1500); this.refresh().catch(() => {}); }
    if (!this.s.on && this.timer) { clearInterval(this.timer); this.timer = null; }
    return this.s;
  }

  /** Every 1.5 s: who is fully processed, where, and their state; name, person and armed once per actor. */
  private async refresh() {
    if (this.refreshing) return;
    this.refreshing = true;
    try {
      const ids = (await actorList(this.g, "GetActorsByProcessingLevel 0", 40).catch(() => [] as string[])).filter((id) => id !== "00000014");
      const now = Date.now();
      await inBatches(ids, 10, async (id) => {
        const r = refExpr(id);
        const [p, dead, fighting, restrained, interior] = await Promise.all([posOf(this.g, id), evalNum(this.g, `${r}.GetDead`).catch(() => 1),
          evalNum(this.g, `${r}.IsInCombat`).catch(() => 1), evalNum(this.g, `${r}.GetRestrained`).catch(() => 1), evalNum(this.g, `${r}.IsInInterior`).catch(() => 0)]);
        if (!p) return;
        let l = this.roster.get(id);
        if (!l) {
          const person = (await evalNum(this.g, `GetType (${r}.GetBaseObject)`).catch(() => NaN)) === 42; // NPC_; creatures can't draw
          const armed = person && !!(await evalForm(this.g, `${r}.GetEquippedObject 5`).catch(() => null));
          l = { id, name: await this.name(id), person, armed, pos: p, dead: false, fighting: false, restrained: false, interior: false, seen: now };
          this.roster.set(id, l);
        }
        // an actor we froze reads as restrained: keep it as "free" so it can react again later
        const ours = (this.frozenUntil.get(id) ?? 0) > Date.now();
        Object.assign(l, { pos: p, dead: dead === 1, fighting: fighting === 1, restrained: restrained === 1 && !ours, interior: interior === 1, seen: now });
      });
      for (const [id, l] of this.roster) if (now - l.seen > 10_000) this.roster.delete(id);
    } finally { this.refreshing = false; }
  }
  private frozenUntil = new Map<string, number>();

  /** A raw stage event, straight from the link: world.noise (source fired) or world.hit (other, if an actor, fired). */
  async onStage(e: Record<string, unknown>): Promise<void> {
    if (!this.s.on) return;
    const t0 = Date.now();
    const shooter = String(e.ev === "world.noise" ? e.source : e.ev === "world.hit" ? e.other : "").toUpperCase();
    if (!/^[0-9A-F]{8}$/.test(shooter) || shooter === "00000014" || /^0+$/.test(shooter)) return;
    if (t0 - (this.lastShot.get(shooter) ?? 0) < this.s.burstS * 1000) return;
    // a hit names the attacker: only an actor we know counts (projectiles, the player's bullets are skipped)
    if (e.ev === "world.hit" && !this.roster.has(shooter)) return;
    this.lastShot.set(shooter, t0);
    const at = await posOf(this.g, shooter);
    if (!at) return;
    const shooterName = this.roster.get(shooter)?.name ?? null;
    const shotAt = typeof e.ts === "number" ? e.ts : t0;
    const out: Promise<void>[] = [];
    for (const l of this.roster.values()) {
      if (l.id === shooter || l.dead || l.fighting || l.restrained) continue;
      if (Date.now() - (this.lastReact.get(l.id) ?? 0) < this.s.cooldownS * 1000) continue;
      const h = hears(this.s, { ...l.pos, interior: l.interior }, at);
      if (!h.yes) continue;
      this.lastReact.set(l.id, Date.now());
      out.push(this.cue(l, shooter, shooterName, at, h.dist, shotAt));
    }
    await Promise.all(out);
  }

  /** The cue: freeze, draw, turn, all sent at once; nothing is read first but the heading. */
  private async cue(l: Listener, shooter: string, shooterName: string | null, at: Pos, dist: number, shotAt: number) {
    const id = l.id, t0 = Date.now();
    const froze = this.s.freezeS > 0 ? this.s.freezeS : 0;
    if (froze) {
      this.frozenUntil.set(id, Date.now() + froze * 1000 + 500);
      this.g.run(`${id}.SetRestrained 1`).catch(() => {});
      setTimeout(() => { this.g.run(`${id}.SetRestrained 0`).catch(() => {}); }, froze * 1000);
    }
    const alerted = this.s.alert && l.armed;
    if (alerted) this.g.run(`${id}.SetAlert 1`).catch(() => {});
    const [h, me] = await Promise.all([evalNum(this.g, `${refExpr(id)}.GetAngle Z`).catch(() => NaN), posOf(this.g, id)]);
    const startedMs = Date.now() - shotAt;
    let from: number | null = null;
    if (Number.isFinite(h)) {
      from = h;
      const steps = turnSteps(h, headingTo(me ?? l.pos, at));
      for (const a of steps) { await this.g.run(`${id}.SetAngle Z ${a.toFixed(1)}`); if (steps.length > 1) await sleep(this.s.turnMs / steps.length); }
      // hold the mark: while frozen, put it back on the shots if anything turned it away (one trial in three, 2026-12-05)
      if (froze) void this.holdMark(id, at, Date.now() + froze * 1000);
    }
    const rec: Reaction = { at: new Date().toISOString(), listener: id, listenerName: l.name, shooter, shooterName,
      dist: Math.round(dist), bearing: compass(headingTo(l.pos, at)), turnedFrom: from, alerted, froze, ms: Date.now() - t0, startedMs };
    this.reactions.push(rec);
    if (this.reactions.length > 300) this.reactions.splice(0, this.reactions.length - 300);
    this.onReact?.(rec);
  }

  private async holdMark(id: string, at: Pos, until: number) {
    while (Date.now() < until - 300) {
      await sleep(700);
      const [h, me] = await Promise.all([evalNum(this.g, `${refExpr(id)}.GetAngle Z`).catch(() => NaN), posOf(this.g, id)]);
      if (!Number.isFinite(h) || !me) return;
      const want = headingTo(me, at);
      if (Math.abs(turnBy(h, want)) > 20) await this.g.run(`${id}.SetAngle Z ${want.toFixed(1)}`);
    }
  }

  private async name(id: string) {
    const a = await this.g.eval(`GetName ${refExpr(id)}`).catch(() => null);
    return a?.ok && typeof a.data?.str === "string" ? a.data.str : null;
  }
}

export const reactionLine = (r: Reaction) =>
  `${r.at.slice(11, 19)} ${r.listenerName ?? r.listener} (${r.listener}) heard ${r.shooterName ?? r.shooter} fire ${r.dist} away to the ${r.bearing}: turned to face it${r.turnedFrom !== null ? ` (was facing ${Math.round(r.turnedFrom)})` : ""}${r.alerted ? ", weapon drawn" : ""}${r.froze ? `, held still ${r.froze} s` : ""} (cue began ${r.startedMs} ms after the shot, took ${r.ms} ms)`;
