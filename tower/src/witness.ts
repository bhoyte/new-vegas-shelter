// Witnesses: what NPCs heard or saw happen, written to the perception log (heard_shot, saw_death, heard_door).
// Recording only: nobody is moved, turned or alerted. (Moving bystanders by hand was a dead end: wiki/dead-ends.md.)
// The memory is for the mind and the narration ("the guard heard shots to the north before the raid").
//
// Sources (VaultStage 0.6.0, all confirmed in game 2026-12-04, detection-formula.md):
//   world.noise  the engine's record of where an NPC's round landed; source = the shooter (whose position we read)
//   world.death  source died, other = the killer; pos = where
//   world.open / world.close  source = the door (or container); pos = where
// Who counts as a witness: the fully processed actors (GetActorsByProcessingLevel 0), not dead, not the source.
//   heard_shot  within shotRadius of the shooter (x interiorMult indoors). Our number, not the engine's: the engine
//               only lets hostiles hear, and that is its business; this is what an NPC would know.
//   saw_death   the listener was seeing the victim: the watcher's last read, or the engine's own detection record
//               (level 3 or in line of sight); GetLOS to a body reads 0 (2026-12-05). Within deathRadius
//   heard_door  within doorRadius
import { type Game, evalNum, evalStr, refExpr } from "./tools.ts";
import { actorList } from "./perception.ts";
import { type LogEntry, bearing } from "./perception-log.ts";

type Pos = { x: number; y: number; z: number };
export interface WitnessSettings { shotRadius: number; interiorMult: number; deathRadius: number; doorRadius: number; burstS: number }
export const DEFAULT_WITNESS: WitnessSettings = { shotRadius: 5000, interiorMult: 0.5, deathRadius: 4000, doorRadius: 800, burstS: 3 };

/** Who heard a shot: pure, so the radius rule is testable. */
export function inEarshot(s: WitnessSettings, listener: Pos & { interior?: boolean }, at: Pos, radius = s.shotRadius): { yes: boolean; dist: number } {
  const dist = Math.hypot(listener.x - at.x, listener.y - at.y, listener.z - at.z);
  return { yes: dist <= radius * (listener.interior ? s.interiorMult : 1), dist };
}

const ID = /^[0-9A-F]{8}$/;
const PLAYER = "00000014";

export class Witness {
  s: WitnessSettings = { ...DEFAULT_WITNESS };
  private g: Game;
  private add: (es: LogEntry[]) => void;
  private on: () => boolean;
  private seeing: (observer: string, target: string) => boolean;
  private lastShot = new Map<string, number>();
  private names = new Map<string, string | null>();
  constructor(g: Game, add: (es: LogEntry[]) => void, on: () => boolean, seeing: (observer: string, target: string) => boolean = () => false) {
    this.g = g; this.add = add; this.on = on; this.seeing = seeing;
  }

  /** What the witness has done since Tower started: so a quiet log can be told apart from a broken one. */
  stats = { events: 0, skippedOff: 0, throttled: 0, noPlace: 0, listeners: 0, written: 0, lastErr: null as string | null, lastAt: null as string | null };

  async onStage(e: Record<string, unknown>): Promise<void> {
    this.stats.events++;
    if (!this.on()) { this.stats.skippedOff++; return; }
    try { await this.handle(e); } catch (err) { this.stats.lastErr = `${new Date().toISOString()} ${(err as Error).message}`; }
  }

  private async handle(e: Record<string, unknown>): Promise<void> {
    const kind = e.ev === "world.noise" ? "shot" : e.ev === "world.death" ? "death" : e.ev === "world.open" || e.ev === "world.close" ? "door" : null;
    if (!kind) return;
    const src = String(e.source ?? "").toUpperCase();
    if (!ID.test(src) || /^0+$/.test(src)) return;
    const at0 = new Date(typeof e.ts === "number" ? e.ts : Date.now()).toISOString();
    if (kind === "shot") {
      if (src === PLAYER) return; // the player's shots leave no record anyway (2026-12-04)
      const now = Date.now();
      if (now - (this.lastShot.get(src) ?? 0) < this.s.burstS * 1000) { this.stats.throttled++; return; } // one per burst
      this.lastShot.set(src, now);
    }
    // what went off: the weapon and its type (explosives are heard where they blow up, guns where they're fired)
    const [weapon, wtype] = kind === "shot" ? await Promise.all([
      evalStr(this.g, `GetName (${refExpr(src)}.GetEquippedObject 5)`).catch(() => null),
      evalNum(this.g, `GetWeaponType (${refExpr(src)}.GetEquippedObject 5)`).catch(() => null)]) : [null, null];
    const blast = wtype !== null && wtype >= 9 && wtype <= 13;
    const recPos = Array.isArray(e.pos) && e.pos.length === 3 && e.pos.every((v) => typeof v === "number") ? { x: e.pos[0], y: e.pos[1], z: e.pos[2] } as Pos : null;
    // where it happened: the shooter's position for a shot (the record itself is where the round landed); a blast where it landed
    let at: Pos | null = null;
    if (kind === "shot") at = blast && recPos ? recPos : await this.pos(src);
    else if (Array.isArray(e.pos) && e.pos.length === 3 && e.pos.every((v) => typeof v === "number")) at = { x: e.pos[0], y: e.pos[1], z: e.pos[2] } as Pos;
    if (!at) { this.stats.noPlace++; return; }
    const [srcName, killer] = await Promise.all([
      this.name(src),
      kind === "death" && ID.test(String(e.other ?? "").toUpperCase()) ? this.name(String(e.other).toUpperCase()) : Promise.resolve(null),
    ]);
    const ids = (await actorList(this.g, "GetActorsByProcessingLevel 0", 40).catch(() => [] as string[])).filter((id) => id !== PLAYER && id !== src);
    this.stats.listeners += ids.length;
    const out: LogEntry[] = [];
    await Promise.all(ids.map(async (id) => {
      const r = refExpr(id);
      const [p, dead, inside] = await Promise.all([this.pos(id), evalNum(this.g, `${r}.GetDead`).catch(() => 1), evalNum(this.g, `${r}.IsInInterior`).catch(() => 0)]);
      if (!p || dead === 1) return;
      const radius = kind === "shot" ? this.s.shotRadius : kind === "death" ? this.s.deathRadius : this.s.doorRadius;
      const h = inEarshot(this.s, { ...p, interior: inside === 1 }, at!, radius);
      if (!h.yes) return;
      if (kind === "death" && !this.seeing(id, src) && !(await this.engineSaw(id, src))) return;
      const k: LogEntry["kind"] = kind === "shot" ? "heard_shot" : kind === "death" ? "saw_death" : "heard_door";
      const what: LogEntry["what"] = kind === "shot" ? { weapon: weapon || null, loudness: typeof e.action === "number" ? e.action : undefined, ...(wtype !== null ? { weaponType: wtype } : {}) }
        : kind === "death" ? { killer: killer ?? null } : { door: e.ev === "world.close" ? "closed" : "opened" };
      out.push({ at: at0, observer: id, observerName: await this.name(id), target: src, targetName: srcName, kind: k,
        dist: Math.round(h.dist), bearing: bearing(p, at!), pos: { x: Math.round(at!.x), y: Math.round(at!.y), z: Math.round(at!.z) }, what });
    }));
    if (out.length) this.add(out);
    this.stats.written += out.length; this.stats.lastAt = new Date().toISOString();
  }

  /** The engine's own detection record of the target, read from the listener's process (VaultStage npc.detection):
   *  level 3 = seen. Covers listeners the watcher wasn't reading. */
  private async engineSaw(listener: string, target: string): Promise<boolean> {
    if (!this.g.detection) return false;
    const a = await this.g.detection(refExpr(listener)).catch(() => null);
    return !!a?.ok && !!a.data?.detected?.some((d) => d.form_id.toUpperCase() === target && (d.level >= 3 || d.los));
  }

  private async pos(id: string): Promise<Pos | null> {
    const r = id === PLAYER ? "player" : refExpr(id);
    const [x, y, z] = await Promise.all(["X", "Y", "Z"].map((k) => evalNum(this.g, `${r}.GetPos ${k}`).catch(() => NaN)));
    return [x, y, z].every(Number.isFinite) ? { x, y, z } : null;
  }
  private async name(id: string): Promise<string | null> {
    if (id === PLAYER) return "the player";
    if (!this.names.has(id)) this.names.set(id, (await evalStr(this.g, `GetName ${refExpr(id)}`).catch(() => null)) || null);
    return this.names.get(id) ?? null;
  }
}
