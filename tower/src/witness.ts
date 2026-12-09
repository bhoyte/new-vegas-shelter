// Witnesses: what NPCs heard or saw happen, written to the perception log (heard_shot, saw_death, heard_door, hit,
// saw_hit, heard_speech). Recording only: nobody is moved, turned or alerted.
//
// Sources (VaultStage 0.6.0+, all confirmed in game):
//   world.noise  the engine's record of where an NPC's round landed; source = the shooter (whose position we read)
//   world.death  source died, other = the killer; pos = where
//   world.hit    source was hit by other; pos = where (Gap 2: direct hits + friendly fire)
//   world.open / world.close  source = the door (or container); pos = where
//   onTowerSpeech (speech.ts)  Tower-spoken line from speakerRef (Gap 1: NPC-to-NPC overheard conversation)
//
// Hearing occlusion (Gap 3): interior-cell mismatch or JIP GetP2PRayCastRange wall hit marks the sound muffled
// (`occluded: true`) and scales range by `wallMult`.
import { type Game, evalNum, evalStr, refExpr } from "./tools.ts";
import { actorList } from "./perception.ts";
import { type LogEntry, bearing } from "./perception-log.ts";

type Pos = { x: number; y: number; z: number };
export interface WitnessSettings {
  shotRadius: number; interiorMult: number; deathRadius: number; doorRadius: number;
  speechRadius: number; hitRadius: number; wallMult: number; burstS: number; hitBurstS: number;
}
export const DEFAULT_WITNESS: WitnessSettings = {
  shotRadius: 5000, interiorMult: 0.5, deathRadius: 4000, doorRadius: 800,
  speechRadius: 1500, hitRadius: 3000, wallMult: 0.65, burstS: 3, hitBurstS: 3,
};

/** Who heard a sound: pure, so the radius + wall-occlusion rules are testable. */
export function inEarshot(s: WitnessSettings, listener: Pos & { interior?: boolean; occluded?: boolean }, at: Pos, radius = s.shotRadius): { yes: boolean; dist: number } {
  const dist = Math.hypot(listener.x - at.x, listener.y - at.y, listener.z - at.z);
  const eff = radius * (listener.interior ? s.interiorMult : 1) * (listener.occluded ? s.wallMult : 1);
  return { yes: dist <= eff, dist };
}

/** Interpret JIP `GetP2PRayCastRange` (distance from hit to far point; ~0 when clear). Ignore hits within 35 units
 *  of either endpoint so the listener's/source's own body doesn't count as a wall. Pure. */
export function rayBlocked(hitToFar: number | null, totalDist: number): boolean {
  if (hitToFar === null || !Number.isFinite(hitToFar) || totalDist < 80) return false;
  return hitToFar >= 35 && hitToFar <= totalDist - 35;
}

const ID = /^[0-9A-F]{8}$/;
const PLAYER = "00000014";

interface ListenerInfo { id: string; pos: Pos; inside: boolean; cellId: string | null; detected?: { form_id: string; level: number; los: boolean }[] }

export class Witness {
  s: WitnessSettings = { ...DEFAULT_WITNESS };
  private g: Game;
  private add: (es: LogEntry[]) => void;
  private on: () => boolean;
  private seeing: (observer: string, target: string) => boolean;
  private lastShot = new Map<string, number>();
  private lastHit = new Map<string, number>();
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

  /** Gap 1: broadcast a Tower-spoken line from `speakerRef` into nearby live NPCs' perception logs. */
  async onTowerSpeech(speakerRef: string, text: string): Promise<number> {
    const src = speakerRef.toUpperCase();
    const clean = text.trim();
    if (!ID.test(src) || !clean) return 0;
    const at0 = new Date().toISOString();
    const snap = this.g.snapshot ? await this.g.snapshot(false).catch(() => null) : null;
    const snapActors = snap?.ok && snap.data ? snap.data.actors : null;
    const spSnap = snapActors?.find((a) => a.form_id.toUpperCase() === src);
    const at: Pos | null = spSnap && spSnap.pos[0] !== null && spSnap.pos[1] !== null && spSnap.pos[2] !== null
      ? { x: spSnap.pos[0]!, y: spSnap.pos[1]!, z: spSnap.pos[2]! }
      : await this.pos(src);
    if (!at) return 0;
    const srcCell = spSnap?.cell_id ? spSnap.cell_id.toUpperCase() : null;
    const srcName = await this.name(src);
    const listeners = await this.listeners(src, snapActors);
    const out: LogEntry[] = [];
    await Promise.all(listeners.map(async (L) => {
      const prelim = inEarshot(this.s, { ...L.pos, interior: L.inside }, at, this.s.speechRadius);
      if (!prelim.yes) return;
      // Different interior cell = cannot hear normal speech across a loading door
      if (L.inside && srcCell && L.cellId && L.cellId !== srcCell) return;
      const occluded = await this.wallBetween(L.pos, at, prelim.dist);
      const h = inEarshot(this.s, { ...L.pos, interior: L.inside, occluded }, at, this.s.speechRadius);
      if (!h.yes) return;
      out.push({
        at: at0, observer: L.id, observerName: await this.name(L.id), target: src, targetName: srcName,
        kind: "heard_speech", dist: Math.round(h.dist), bearing: bearing(L.pos, at),
        pos: { x: Math.round(at.x), y: Math.round(at.y), z: Math.round(at.z) },
        what: { text: clean, ...(occluded ? { occluded: true } : {}) },
      });
    }));
    if (out.length) this.add(out);
    this.stats.written += out.length;
    this.stats.lastAt = new Date().toISOString();
    return out.length;
  }

  private async handle(e: Record<string, unknown>): Promise<void> {
    const kind = e.ev === "world.noise" ? "shot"
      : e.ev === "world.death" ? "death"
      : e.ev === "world.hit" ? "hit"
      : e.ev === "world.open" || e.ev === "world.close" ? "door"
      : null;
    if (!kind) return;
    const src = String(e.source ?? "").toUpperCase();
    if (!ID.test(src) || /^0+$/.test(src)) return;
    const other = String(e.other ?? "").toUpperCase();
    const hasOther = ID.test(other) && !/^0+$/.test(other);
    const at0 = new Date(typeof e.ts === "number" ? e.ts : Date.now()).toISOString();

    if (kind === "shot") {
      if (src === PLAYER) return; // the player's shots leave no record anyway (2026-12-04)
      const now = Date.now();
      if (now - (this.lastShot.get(src) ?? 0) < this.s.burstS * 1000) { this.stats.throttled++; return; } // one per burst
      this.lastShot.set(src, now);
    }
    if (kind === "hit") {
      if (!hasOther || src === other) return;
      const now = Date.now(), key = `${src}<${other}`;
      if (now - (this.lastHit.get(key) ?? 0) < this.s.hitBurstS * 1000) { this.stats.throttled++; return; }
      this.lastHit.set(key, now);
    }

    const snap = this.g.snapshot ? await this.g.snapshot(kind === "death" || kind === "hit").catch(() => null) : null;
    const snapActors = snap?.ok && snap.data ? snap.data.actors : null;
    const srcSnap = snapActors?.find((a) => a.form_id.toUpperCase() === src);

    // what went off: the weapon and its type (explosives are heard where they blow up, guns where they're fired)
    const [weapon, wtype] = kind === "shot" ? await Promise.all([
      evalStr(this.g, `GetName (${refExpr(src)}.GetEquippedObject 5)`).catch(() => null),
      evalNum(this.g, `GetWeaponType (${refExpr(src)}.GetEquippedObject 5)`).catch(() => null)]) : [null, null];
    const blast = wtype !== null && wtype >= 9 && wtype <= 13;
    const recPos = Array.isArray(e.pos) && e.pos.length === 3 && e.pos.every((v) => typeof v === "number") ? { x: e.pos[0], y: e.pos[1], z: e.pos[2] } as Pos : null;

    // where it happened: shooter's pos for a gun, landing pos for a blast; event pos (or snapshot pos) for death/hit/door
    let at: Pos | null = null;
    if (kind === "shot") {
      at = blast && recPos ? recPos : (srcSnap && srcSnap.pos[0] !== null ? { x: srcSnap.pos[0]!, y: srcSnap.pos[1]!, z: srcSnap.pos[2]! } : await this.pos(src));
    } else if (recPos) {
      at = recPos;
    } else if (srcSnap && srcSnap.pos[0] !== null) {
      at = { x: srcSnap.pos[0]!, y: srcSnap.pos[1]!, z: srcSnap.pos[2]! };
    }
    if (!at) { this.stats.noPlace++; return; }

    const srcCell = srcSnap?.cell_id ? srcSnap.cell_id.toUpperCase() : null;
    const [srcName, otherName] = await Promise.all([
      this.name(src),
      (kind === "death" || kind === "hit") && hasOther ? this.name(other) : Promise.resolve(null),
    ]);

    // Check friendly fire on world.hit (GetFactionRelation: 2 = ally, 3 = friend)
    let friendlyFire = false;
    if (kind === "hit" && hasOther) {
      const rel = await evalNum(this.g, `${src === PLAYER ? "player" : refExpr(src)}.GetFactionRelation ${other === PLAYER ? "player" : refExpr(other)}`).catch(() => null);
      friendlyFire = rel === 2 || rel === 3;
    }

    const out: LogEntry[] = [];

    // Direct victim memory on world.hit (even if victim isn't looking at the attacker!)
    if (kind === "hit" && src !== PLAYER && hasOther) {
      const victimDead = srcSnap ? srcSnap.dead : (await evalNum(this.g, `${refExpr(src)}.GetDead`).catch(() => 1)) === 1;
      if (!victimDead) {
        const atkSnap = snapActors?.find((a) => a.form_id.toUpperCase() === other);
        const atkPos = atkSnap && atkSnap.pos[0] !== null ? { x: atkSnap.pos[0]!, y: atkSnap.pos[1]!, z: atkSnap.pos[2]! } : await this.pos(other);
        const from = atkPos ?? at;
        const dist = Math.round(Math.hypot(from.x - at.x, from.y - at.y, from.z - at.z));
        out.push({
          at: at0, observer: src, observerName: srcName, target: other, targetName: otherName, kind: "hit",
          dist, bearing: bearing(at, from), pos: { x: Math.round(from.x), y: Math.round(from.y), z: Math.round(from.z) },
          what: friendlyFire ? { friendlyFire: true } : undefined,
        });
      }
    }

    const listeners = await this.listeners(src, snapActors, kind === "hit" ? other : undefined);
    this.stats.listeners += listeners.length;
    await Promise.all(listeners.map(async (L) => {
      const radius = kind === "shot" ? this.s.shotRadius : kind === "death" ? this.s.deathRadius : kind === "hit" ? this.s.hitRadius : this.s.doorRadius;
      const prelim = inEarshot(this.s, { ...L.pos, interior: L.inside }, at!, radius);
      if (!prelim.yes) return;
      if (kind === "death" || kind === "hit") {
        const saw = this.seeing(L.id, src) || this.snapSaw(L, src) || (!(L.detected) && await this.engineSaw(L.id, src));
        if (!saw) return;
        const k: LogEntry["kind"] = kind === "death" ? "saw_death" : "saw_hit";
        const what: LogEntry["what"] = kind === "death"
          ? { killer: otherName ?? null }
          : { attacker: otherName ?? null, ...(friendlyFire ? { friendlyFire: true } : {}) };
        out.push({ at: at0, observer: L.id, observerName: await this.name(L.id), target: src, targetName: srcName, kind: k,
          dist: Math.round(prelim.dist), bearing: bearing(L.pos, at!), pos: { x: Math.round(at!.x), y: Math.round(at!.y), z: Math.round(at!.z) }, what });
        return;
      }
      // Audio events (shot / door): check interior cell mismatch or wall raycast occlusion
      const diffCell = !!(L.inside && srcCell && L.cellId && L.cellId !== srcCell);
      if (kind === "door" && diffCell) return;
      const occluded = diffCell || await this.wallBetween(L.pos, at!, prelim.dist);
      const h = inEarshot(this.s, { ...L.pos, interior: L.inside, occluded }, at!, radius);
      if (!h.yes) return;
      const k: LogEntry["kind"] = kind === "shot" ? "heard_shot" : "heard_door";
      const what: LogEntry["what"] = kind === "shot"
        ? { weapon: weapon || null, loudness: typeof e.action === "number" ? e.action : undefined, ...(wtype !== null ? { weaponType: wtype } : {}), ...(occluded ? { occluded: true } : {}) }
        : { door: e.ev === "world.close" ? "closed" : "opened", ...(occluded ? { occluded: true } : {}) };
      out.push({ at: at0, observer: L.id, observerName: await this.name(L.id), target: src, targetName: srcName, kind: k,
        dist: Math.round(h.dist), bearing: bearing(L.pos, at!), pos: { x: Math.round(at!.x), y: Math.round(at!.y), z: Math.round(at!.z) }, what });
    }));
    if (out.length) this.add(out);
    this.stats.written += out.length; this.stats.lastAt = new Date().toISOString();
  }

  private async listeners(exclude: string, snapActors: { form_id: string; dead: boolean; pos: (number | null)[]; cell_id: string | null; detected?: { form_id: string; level: number; los: boolean }[] }[] | null, exclude2?: string): Promise<ListenerInfo[]> {
    if (snapActors) {
      const insidePlayer = (await evalNum(this.g, "player.IsInInterior").catch(() => 0)) === 1;
      const out: ListenerInfo[] = [];
      for (const a of snapActors) {
        const id = a.form_id.toUpperCase();
        if (id === PLAYER || id === exclude || id === exclude2 || a.dead) continue;
        if (a.pos[0] === null || a.pos[1] === null || a.pos[2] === null) continue;
        out.push({ id, pos: { x: a.pos[0]!, y: a.pos[1]!, z: a.pos[2]! }, inside: insidePlayer, cellId: a.cell_id ? a.cell_id.toUpperCase() : null, detected: a.detected });
      }
      return out;
    }
    const ids = (await actorList(this.g, "GetActorsByProcessingLevel 0", 40).catch(() => [] as string[])).filter((id) => id !== PLAYER && id !== exclude && id !== exclude2);
    const out: ListenerInfo[] = [];
    await Promise.all(ids.map(async (id) => {
      const r = refExpr(id);
      const [p, dead, inside] = await Promise.all([this.pos(id), evalNum(this.g, `${r}.GetDead`).catch(() => 1), evalNum(this.g, `${r}.IsInInterior`).catch(() => 0)]);
      if (p && dead !== 1) out.push({ id, pos: p, inside: inside === 1, cellId: null });
    }));
    return out;
  }

  private snapSaw(L: ListenerInfo, target: string): boolean {
    return !!L.detected?.some((d) => d.form_id.toUpperCase() === target && (d.level >= 3 || d.los));
  }

  private async wallBetween(a: Pos, b: Pos, dist: number): Promise<boolean> {
    if (dist < 80) return false;
    const hit = await evalNum(this.g, `GetP2PRayCastRange ${a.x.toFixed(1)} ${a.y.toFixed(1)} ${(a.z + 96).toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)} ${(b.z + 96).toFixed(1)}`).catch(() => null);
    return rayBlocked(hit, dist);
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
