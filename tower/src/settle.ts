// Has the game settled? (host 2026-12-06: tests must not start the instant the game is up; "it's about understanding
// the game state, not an arbitrary amount of time passing"). Read from the game itself, each time a job asks:
//   - a save is loaded (stage state VAULT) and the main loop is running (no stall);
//   - no menu, message box, Pip-Boy or console is open (MenuMode);
//   - the player isn't crossing a load door (IsPlayerMovingIntoNewSpace) and their controls aren't locked
//     (GetPlayerControlsDisabled, if the game knows it);
//   - the frame rate has steadied: full speed (>= 55) on every one of the last few reads in a row, not the stutter
//     right after a load.
// The host's ready key (F8 by default) is a go: the host has judged the game settled, so a waiting test starts at
// once (host 2026-12-06: "if I'm pressing F8, that means the game is settled"). The settled check is for a test
// Tower starts on its own, without the key.
import { type Game, evalNum } from "./tools.ts";

export interface SettleSample { at: number; state: string | null; fps: number; stalledMs: number; menuMode: number | null; moving: number | null; controlsOff: number | null }
export const SETTLE_READS = 5;        // in a row
export const SETTLE_FPS = 55;
const GAP_MS = 8000;                   // reads further apart than this don't count as "in a row"

/** What's still in the way on one read (empty = this read passes). Pure. */
export function blockers(s: SettleSample): string[] {
  const out: string[] = [];
  if (s.state !== "VAULT") out.push(`no save loaded (stage state ${s.state ?? "unknown"})`);
  if (s.stalledMs > 0) out.push(`the game's main loop is stalled (${s.stalledMs} ms)`);
  if (s.menuMode === null) out.push("couldn't read whether a menu is open");
  else if (s.menuMode !== 0) out.push("a menu or pop-up is open");
  if (s.moving === 1) out.push("the player is going through a load door");
  if (s.controlsOff !== null && s.controlsOff !== 0) out.push("the player's controls are locked");
  if (s.fps < SETTLE_FPS) out.push(`frame rate ${s.fps.toFixed(0)} (waiting for ${SETTLE_FPS}+)`);
  return out;
}

/** Settled when the last SETTLE_READS reads, close together, all pass. Pure. */
export function verdict(samples: SettleSample[], need = SETTLE_READS): { settled: boolean; streak: number; why: string[] } {
  let streak = 0;
  for (let i = samples.length - 1; i >= 0; i--) {
    const s = samples[i]!;
    if (blockers(s).length) break;
    if (i < samples.length - 1 && samples[i + 1]!.at - s.at > GAP_MS) break;
    streak++;
  }
  const last = samples[samples.length - 1];
  const why = last ? blockers(last) : ["no reads yet"];
  if (!why.length && streak < need) why.push(`steady for ${streak} of ${need} reads in a row`);
  return { settled: streak >= need, streak, why };
}

export class Settle {
  samples: SettleSample[] = [];
  readyAt: number | null = null;
  /** The F8 press a job has already taken (game_settled claim): one press starts one test (2026-12-06: two waiting
   *  copies of a job both started on one F8 and replaced each other's actors mid-fight; the game hung). */
  claimedAt: number | null = null;
  /** When a job last asked (a test is waiting if it asked in the last few seconds). */
  askedAt = 0;
  waiting() { return Date.now() - this.askedAt < 10_000; }
  private g: Game; private hb: () => { state: string | null; fps: number; stalledMs: number; alive: boolean };
  constructor(g: Game, hb: () => { state: string | null; fps: number; stalledMs: number; alive: boolean }) { this.g = g; this.hb = hb; }
  /** One read of the game, then the verdict. Reads nothing from the game unless a save is loaded and it's running. */
  async read(): Promise<ReturnType<typeof verdict> & { sample: SettleSample }> {
    this.askedAt = Date.now();
    const h = this.hb();
    const live = h.alive && h.state === "VAULT" && !h.stalledMs;
    const n = (e: string) => (live ? evalNum(this.g, e).catch(() => null) : Promise.resolve(null));
    const [menuMode, moving, controlsOff] = await Promise.all([n("MenuMode"), n("IsPlayerMovingIntoNewSpace"), n("GetPlayerControlsDisabled")]);
    const s: SettleSample = { at: Date.now(), state: h.alive ? h.state : "not connected", fps: h.fps, stalledMs: h.stalledMs, menuMode, moving, controlsOff };
    this.samples.push(s);
    if (this.samples.length > 50) this.samples.splice(0, this.samples.length - 50);
    return { ...verdict(this.samples), sample: s };
  }
}
