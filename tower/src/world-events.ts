// World events: what NPCs said, lines overheard, deaths, actors entering or leaving full processing.
// They come from VaultStage 0.5.0, which listens to JohnnyGuitar's plugin messages (wiki/perception.md, events spike).
// Tower names the actors, keeps the last `max` in memory and appends each to a JSONL file (tower/data, not in git).
//
//   npc.said        a dialogue response: text, voice file, emotion, the dialogue partner (GetMenuTargetRef 1009)
//   world.subtitle  a subtitle shown in the HUD (ambient lines): text, the target, where it came from
//   actor.dying     an actor is dying
//   actor.process   an actor's process level changed (0 = high: the ones whose senses run)
// VaultStage 0.6.0 adds game events from xNVSE's event manager, each with the source's position:
//   world.fire      source fired a weapon (other: the weapon)        world.hit     source was hit (other: the attacker)
//   world.open/close source (a door or container) opened/closed (other: who)
//   world.combat    source started combat (other: the target)        world.death   source died (other: the killer)
//   world.noise     the engine's own noise record for source changed (HighProcess +0x3dc): action, type, where, ref

import * as fs from "node:fs";
import { type Game, evalForm, evalNum, evalStr, refExpr } from "./tools.ts";
import { actorList } from "./perception.ts";

/** GECK emotion types, in order (0-7). */
export const EMOTIONS = ["neutral", "anger", "disgust", "fear", "sad", "happy", "surprise", "pained"];
export const PLAYER = "00000014";

type Pos = { x: number; y: number; z: number };
export interface Who { ref: string; name: string | null }
export interface WorldEntry {
  n: number; at: number; kind: "said" | "subtitle" | "choice" | "dying" | "process" | GameKind;
  text?: string; voice?: string; emotion?: string; emotionValue?: number; response?: number;
  /** player.choice (VaultStage 0.8.0): DialogMenu strCurrTopicID selected by the player */
  topic?: string; dialogState?: number;
  speaker?: Who | null;            // said: who is talking (the dialogue partner); subtitle: the nearest processed actor
  speakerDist?: number | null;     // subtitle: how far that actor is from where the line came from
  target?: Who | null;             // subtitle: whom it's aimed at (usually the player)
  pos?: Pos | null;                // subtitle: where the line came from
  actor?: Who | null; old?: number; new?: number;  // dying, process
  other?: Who | null;              // game events: the second form (see the list at the top)
  action?: number; noiseType?: number; stamp?: number;  // noise: the engine's action value (sound level), type, timer
  sourcePos?: Pos; fromSource?: number; targetPos?: Pos;  // noise: maker on arrival, distance to it, its combat target's spot                 // noise: where its maker was on arrival, and how far the noise was from it
}
export const GAME_KINDS = ["fire", "hit", "open", "close", "combat", "death", "noise"] as const;
export type GameKind = typeof GAME_KINDS[number];

const WORLD_EVENTS = new Set(["npc.said", "world.subtitle", "player.choice", "actor.dying", "actor.process", ...GAME_KINDS.map((k) => `world.${k}`)]);
export const isWorldEvent = (ev: unknown) => WORLD_EVENTS.has(String(ev));

export class WorldLog {
  entries: WorldEntry[] = [];
  private seq = 0;
  private names = new Map<string, string | null>();
  private g: Game;
  private file: string | null;
  private max: number;
  constructor(g: Game, file: string | null, max = 500) {
    this.g = g; this.file = file; this.max = max;
    // Pick up where the last Tower left off, so a restart doesn't forget what was said.
    if (file && fs.existsSync(file)) {
      try {
        const lines = fs.readFileSync(file, "utf8").trim().split("\n").filter(Boolean).slice(-max);
        for (const l of lines) { try { this.entries.push(JSON.parse(l)); } catch { /* a torn last line */ } }
        this.seq = this.entries.reduce((m, w) => Math.max(m, Number(w.n) || 0), 0);
      } catch { /* unreadable: start empty */ }
    }
  }

  async who(id: unknown): Promise<Who | null> {
    if (typeof id !== "string" || !/^[0-9A-Fa-f]{8}$/.test(id) || /^0+$/.test(id)) return null;
    const ref = id.toUpperCase();
    if (ref === PLAYER) return { ref, name: "the player" };
    if (!this.names.has(ref)) this.names.set(ref, (await evalStr(this.g, `GetName ${refExpr(ref)}`).catch(() => null)) || null);
    return { ref, name: this.names.get(ref) ?? null };
  }

  /** The processed actor closest to a point (who probably spoke a subtitle). */
  async nearest(p: Pos): Promise<{ who: Who; dist: number } | null> {
    const ids = await actorList(this.g, "GetActorsByProcessingLevel 0", 40).catch(() => []);
    let best: { id: string; dist: number } | null = null;
    for (const id of ids) {
      if (id === PLAYER) continue;
      const e = refExpr(id);
      const [x, y, z] = await Promise.all(["X", "Y", "Z"].map((a) => evalNum(this.g, `${e}.GetPos ${a}`).catch(() => NaN)));
      const d = Math.hypot(x - p.x, y - p.y, z - p.z);
      if (Number.isFinite(d) && (!best || d < best.dist)) best = { id, dist: d };
    }
    if (!best) return null;
    const who = await this.who(best.id);
    return who ? { who, dist: Math.round(best.dist) } : null;
  }

  /** A stage event; returns the entry for world events, null for anything else. */
  async onEvent(e: Record<string, unknown>): Promise<WorldEntry | null> {
    if (!isWorldEvent(e.ev)) return null;
    const at = typeof e.ts === "number" ? e.ts : Date.now();
    const w: WorldEntry = { n: ++this.seq, at, kind: "said" };
    this.entries.push(w); // in arrival order; names are filled in below
    if (this.entries.length > this.max) this.entries.splice(0, this.entries.length - this.max);
    try {
      if (e.ev === "npc.said") {
        w.kind = "said";
        w.text = String(e.text ?? ""); w.voice = String(e.voice ?? "");
        w.emotion = EMOTIONS[Number(e.emotion)] ?? `emotion ${e.emotion}`; w.emotionValue = Number(e.emotion_value); w.response = Number(e.response);
        w.speaker = await this.who(e.speaker);
      } else if (e.ev === "world.subtitle") {
        w.kind = "subtitle";
        w.text = String(e.text ?? "");
        w.target = await this.who(e.target);
        const p = Array.isArray(e.pos) && e.pos.length === 3 && e.pos.every((v) => typeof v === "number") ? { x: e.pos[0], y: e.pos[1], z: e.pos[2] } as Pos : null;
        w.pos = p;
        const near = p ? await this.nearest(p) : null;
        w.speaker = near?.who ?? null; w.speakerDist = near?.dist ?? null;
      } else if (typeof e.ev === "string" && (GAME_KINDS as readonly string[]).includes(e.ev.slice(6)) && e.ev.startsWith("world.")) {
        w.kind = e.ev.slice(6) as GameKind;
        const p = Array.isArray(e.pos) && e.pos.length === 3 && e.pos.every((v) => typeof v === "number") ? { x: e.pos[0], y: e.pos[1], z: e.pos[2] } as Pos : null;
        w.pos = p;
        [w.actor, w.other] = await Promise.all([this.who(e.source), this.who(e.other)]);
        if (w.kind === "noise") {
          w.action = Number(e.action); w.noiseType = Number(e.type); w.stamp = Number(e.stamp);
          // where the noise-maker is now (read on arrival, ~0.1 s late): the record's location isn't the maker's
          if (w.actor) {
            const r = refExpr(w.actor.ref);
            const [x, y, z] = await Promise.all(["X", "Y", "Z"].map((k) => evalNum(this.g, `${r}.GetPos ${k}`).catch(() => NaN)));
            if ([x, y, z].every(Number.isFinite)) {
              w.sourcePos = { x, y, z };
              if (p) w.fromSource = Math.round(Math.hypot(p.x - x, p.y - y, p.z - z));
            }
            // whom it was fighting and where they were: lets a test check the record against the line of fire
            const ct = await evalForm(this.g, `${r}.GetCombatTarget`).catch(() => null);
            if (ct) {
              const tr = ct.id === PLAYER ? "player" : refExpr(ct.id);
              const [tx, ty, tz] = await Promise.all(["X", "Y", "Z"].map((k) => evalNum(this.g, `${tr}.GetPos ${k}`).catch(() => NaN)));
              w.target = await this.who(ct.id);
              if ([tx, ty, tz].every(Number.isFinite)) w.targetPos = { x: tx, y: ty, z: tz };
            }
          }
        }
      } else if (e.ev === "player.choice") {
        w.kind = "choice";
        w.topic = String(e.topic ?? "");
        w.dialogState = Number(e.state);
        w.speaker = { ref: PLAYER, name: "the player" };
        w.target = await this.who(e.speaker);
      } else if (e.ev === "actor.dying") {
        w.kind = "dying";
        w.actor = await this.who(e.form_id);
      } else {
        w.kind = "process";
        w.actor = await this.who(e.form_id); w.old = Number(e.old); w.new = Number(e.new);
      }
    } catch { /* keep what we have: the raw event is in the recorder too */ }
    if (this.file) try { fs.appendFileSync(this.file, JSON.stringify(w) + "\n"); } catch { /* a full disk shouldn't stop the show */ }
    return w;
  }

  recent(limit = 30, kinds: WorldEntry["kind"][] = ["said", "subtitle", "choice", "dying"]): WorldEntry[] {
    return this.entries.filter((w) => kinds.includes(w.kind)).slice(-limit);
  }
}

const nm = (w: Who | null | undefined) => (w ? w.name || w.ref : "someone");
const clock = (ms: number) => new Date(ms).toTimeString().slice(0, 8);

/** One plain line per entry. */
export function line(w: WorldEntry): string {
  const t = clock(w.at);
  if (w.kind === "said") return `${t} ${nm(w.speaker)} says${w.emotion && w.emotion !== "neutral" ? ` (${w.emotion} ${w.emotionValue})` : ""}: "${w.text}"`;
  if (w.kind === "subtitle") {
    const by = w.speaker ? `${nm(w.speaker)}${w.speakerDist !== null && w.speakerDist !== undefined && w.speakerDist > 200 ? ` (nearest, ${w.speakerDist} from the sound)` : ""}` : "someone";
    return `${t} ${by}, overheard${w.target && w.target.ref !== PLAYER ? ` (to ${nm(w.target)})` : ""}: "${w.text}"`;
  }
  if (w.kind === "choice") return `${t} the player chose topic "${w.topic ?? ""}" talking to ${nm(w.target)}`;
  if (w.kind === "dying") return `${t} ${nm(w.actor)} is dying`;
  const at = w.pos ? ` at ${Math.round(w.pos.x)}, ${Math.round(w.pos.y)}, ${Math.round(w.pos.z)}` : "";
  if (w.kind === "fire") return `${t} ${nm(w.actor)} fired${w.other ? ` a ${nm(w.other)}` : ""}${at}`;
  if (w.kind === "hit") return `${t} ${nm(w.actor)} was hit${w.other ? ` by ${nm(w.other)}` : ""}${at}`;
  if (w.kind === "open" || w.kind === "close") return `${t} ${nm(w.actor)} ${w.kind === "open" ? "opened" : "closed"}${w.other ? ` by ${nm(w.other)}` : ""}${at}`;
  if (w.kind === "combat") return `${t} ${nm(w.actor)} started a fight${w.other ? ` with ${nm(w.other)}` : ""}${at}`;
  if (w.kind === "noise") return `${t} ${nm(w.actor)} made a noise (action ${w.action}, type ${w.noiseType}${w.other ? `, ref ${nm(w.other)}` : ""})${at}${w.fromSource !== undefined ? `, ${w.fromSource} from it` : ""}`;
  if (w.kind === "death") return `${t} ${nm(w.actor)} died${w.other ? `, killed by ${nm(w.other)}` : ""}${at}`;
  return `${t} ${nm(w.actor)}: process ${w.old} -> ${w.new}${w.new === 0 ? " (senses running)" : ""}`;
}
