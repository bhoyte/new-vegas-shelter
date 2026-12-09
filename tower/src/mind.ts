// The NPC's mind (B-01 step 5): what one NPC knows right now, and what a model makes of it.
//
//   packet()  everything the NPC could know, and nothing else: its senses and beliefs (perception.ts, including the
//             engine's detection records), the lines it said or heard (world-events.ts), its own state, the place,
//             the hour, the weather. The SkyrimNet idea, and S-15's rule: memory holds only what the records showed.
//   think()   the packet to a model through OpenRouter: an inner thought and the line it would say. The bench uses it
//             as a check on the packet: is it rich enough to sound aware? Code owns every number (ADR-002).
//
// The OpenRouter key is read from tower/data/openrouter.json ({"key": "...", "model": "..."}) at call time. The host
// fills that file in; it is gitignored with the rest of tower/data and never logged or returned.

import * as fs from "node:fs";
import { type Game, evalNum, refExpr, inBatches, ToolError } from "./tools.ts";
import { actorList } from "./perception.ts";
import { actorFacts, actorLine, label, placeFacts, placeLine, relation, signature, where, type ActorFacts } from "./describe.ts";
import { line as memLine, type LogEntry } from "./perception-log.ts";
import { placeKey } from "./vision.ts";
import type { WorldLog, WorldEntry } from "./world-events.ts";
import { line as worldLine } from "./world-events.ts";

export interface Packet {
  ref: string;
  name: string | null;
  place: { cell: string | null; inside: boolean | null };
  hour: number | null;
  weather: string | null;
  /** The NPC itself, from the engine (describe.ts). */
  me: ActorFacts | null;
  /** Who it sees now (engine detection value > 0) and who it senses without seeing (-20 < value <= 0). */
  sees: string[];
  senses: string[];
  /** Its perception log (what it noticed, saw, lost, heard, saw die), oldest first. */
  memories: string[];
  heard: string[];      // lines it said or that were said near it, oldest first (world_events)
  text: string;         // the whole packet as plain lines: what a model is given
}

const HEAR_RADIUS = 1500; // a subtitle this close to the NPC counts as heard (a first guess; P7 measures hearing)

/** What the NPC heard or said: its own lines, dialogue lines spoken to it, subtitles spoken near it. */
export function heardBy(entries: WorldEntry[], ref: string, at: { x: number; y: number; z: number } | null, sinceMs: number): WorldEntry[] {
  return entries.filter((w) => {
    if (w.at < sinceMs) return false;
    if (w.kind === "said") return w.speaker?.ref === ref;
    if (w.kind === "choice") return w.target?.ref === ref;
    if (w.kind === "subtitle") {
      if (w.speaker?.ref === ref || w.target?.ref === ref) return true;
      return !!(at && w.pos && Math.hypot(w.pos.x - at.x, w.pos.y - at.y, w.pos.z - at.z) <= HEAR_RADIUS);
    }
    if (w.kind === "dying") return false; // who saw a death is a perception question (detection at the time), not yet tied
    return false;
  });
}

/** What one NPC knows right now, in plain words: itself, the place, who it sees and senses (the engine's own
 *  detection values), its memories (the perception log + persistent long-term memory) and what it heard.
 *  Everyone is labelled "Name [id]". */
export async function packet(g: Game, ref: string, o: { world?: WorldLog; minutes?: number; memory?: (ref: string) => LogEntry[]; memoryLimit?: number;
  /** Member NPCs: cached vision descriptions (vision.ts), shown only for people it sees now and for its place. */
  looks?: { actor(ref: string, sigNow?: string): string | null; place(key: string): string | null };
  /** Lines this NPC said lately through Tower (speech.ts), so it doesn't repeat itself. */
  said?: (ref: string) => string[];
  /** Persistent character-ID memories & relationships from SQLite (survives reloads/respawns). */
  longTerm?: string[] } = {}): Promise<Packet> {
  const id = ref.toUpperCase();
  const snapRes = g.snapshot ? await g.snapshot(true).catch(() => null) : null;
  const snapMap = snapRes?.ok && snapRes.data ? new Map(snapRes.data.actors.map((a) => [a.form_id.toUpperCase(), a] as const)) : null;
  const meSnap = snapMap?.get(id) ?? null;
  const [me, place] = await Promise.all([actorFacts(g, id, meSnap).catch(() => null), placeFacts(g, id).catch(() => null)]);

  let reads: { id: string; v: number | null }[];
  if (meSnap) {
    reads = meSnap.detected.map((d) => ({ id: d.form_id.toUpperCase(), v: d.value })).filter((x) => x.id !== id);
  } else {
    const others = (await actorList(g, "GetActorsByProcessingLevel 0", 40).catch(() => [] as string[])).filter((x) => x !== id);
    const r = refExpr(id);
    reads = await inBatches(others, 10, async (o2) => {
      const e = o2 === "00000014" ? "player" : refExpr(o2);
      const v = await evalNum(g, `${r}.GetDetectionValue ${e}`).catch(() => null);
      return { id: o2, v };
    });
  }

  const sees: string[] = [], senses: string[] = [];
  for (const x of reads) {
    if (x.v === null || x.v <= -20) continue;
    const f = await actorFacts(g, x.id, snapMap?.get(x.id) ?? null).catch(() => null);
    if (!f) continue;
    if (x.v > 0) { const look = o.looks?.actor(x.id, signature(f)); sees.push(actorLine(f, me?.pos ?? null, await relation(g, id, x.id)) + (look ? `\n    looks: ${look}` : "")); }
    else senses.push(`someone you can't see, ${where(me?.pos ?? null, f.pos) || "nearby"}`);
  }
  const allMem = o.memory?.(id) ?? [];
  const memories = allMem.filter((e) => e.kind !== "heard_speech").slice(-(o.memoryLimit ?? 15)).map((e) => memLine(e, false));
  const overheard = allMem.filter((e) => e.kind === "heard_speech").slice(-10).map((e) => memLine(e, false));
  const since = Date.now() - (o.minutes ?? 30) * 60_000;
  const heard = [...(o.world ? heardBy(o.world.entries, id, me?.pos ?? null, since).map(worldLine) : []), ...overheard, ...(o.said?.(id) ?? [])];
  // Tactical cover awareness when in combat (VaultStage 0.8.0 nav.cover + combat.cover, < 0.5 ms)
  let coverLine: string | null = null;
  if (me?.fighting && me.pos && (g.navCover || g.combatCover)) {
    const tgtPos = me.target ? snapMap?.get(me.target)?.pos : null;
    const [nc, cc] = await Promise.all([
      g.navCover ? g.navCover({ actor: id, radius: 600, max: 3, ...(tgtPos && tgtPos[0] !== null && tgtPos[1] !== null ? { threat_x: tgtPos[0]!, threat_y: tgtPos[1]! } : {}) }).catch(() => null) : Promise.resolve(null),
      g.combatCover ? g.combatCover().catch(() => null) : Promise.resolve(null),
    ]);
    const myCov = cc?.ok && cc.data ? cc.data.actors.find((a) => a.form_id.toUpperCase() === id) : null;
    const bits: string[] = [];
    if (myCov?.procedure === "be_in_cover" && myCov.cover_state) bits.push(`taking cover (${myCov.cover_state.replace(/_/g, " ")})`);
    else if (nc?.ok && nc.data) bits.push(nc.data.has_cover ? "at cover" : "in the open");
    if (nc?.ok && nc.data && nc.data.spots.length) {
      const s0 = nc.data.spots[0]!;
      if (s0.pos[0] !== null && s0.pos[1] !== null && s0.pos[2] !== null) {
        bits.push(`nearest cover ${where(me.pos, { x: s0.pos[0]!, y: s0.pos[1]!, z: s0.pos[2]! })}${s0.faces_threat ? " (facing the threat)" : ""}`);
      }
    }
    if (bits.length) coverLine = `Cover: ${bits.join("; ")}.`;
  }
  const text = [
    `You: ${me ? actorLine(me) : label(null, id)}.`,
    `Where: ${place ? placeLine(place) : "?"}.`,
    coverLine,
    (() => { const l = place && o.looks?.place(placeKey(place.cell, place.inside, me?.pos ?? null, place.hour)); return l ? `It looks like: ${l}` : null; })(),
    sees.length ? `You see:\n${sees.map((l) => "  " + l).join("\n")}` : "You see no one.",
    senses.length ? `You sense, without seeing:\n${senses.map((l) => "  " + l).join("\n")}` : null,
    o.longTerm?.length ? `Your lasting memories & relationships:\n${o.longTerm.map((l) => "  " + l).join("\n")}` : null,
    memories.length ? `What you remember (oldest first):\n${memories.map((l) => "  " + l).join("\n")}` : "You remember nothing in particular from the last while.",
    heard.length ? `What you said or heard lately:\n${heard.map((l) => "  " + l).join("\n")}` : null,
  ].filter(Boolean).join("\n");
  return { ref: id, name: me?.name ?? null, place: { cell: place?.cell ?? null, inside: place?.inside ?? null }, hour: place?.hour ?? null,
    weather: place?.weather ?? null, me, sees, senses, memories, heard, text };
}

export interface Thought { model: string; thought: string; says: string | null; action?: string | null; raw: string; ms: number }

const SYSTEM = [
  "You are a character in Fallout: New Vegas. You will be given what you perceive and remember right now, as plain lines",
  "written by the game engine's sensors. That is ALL you know: never invent people, places or events that aren't in it.",
  "If you don't detect someone, you don't know they're there. If your record places someone somewhere, that's where you",
  "believe they are, even if it is out of date. People are labelled \"Name [id]\": the id only tells apart people with the",
  "same name; never say it out loud. Answer in JSON only: {\"thought\": \"one or two sentences of inner",
  "thought, in your own voice\", \"says\": \"a short line you would say out loud now, or null if you'd stay quiet\",",
  "\"action\": \"optional physical verb or null: draw | holster | look <id> | gesture wave|salute|angry|laugh|cheer|cower|hands_up|smoke | walk_to <id> | follow <id> | stop_combat | flee\"}.",
].join(" ");

/** The model's take on a packet. `key` and `model` come from tower/data/openrouter.json unless given. */
/** `now`: what just happened, when something started this line (speech.ts); the NPC reacts to it. */
export async function think(pk: Packet, o: { configFile: string; model?: string; fetchImpl?: typeof fetch; now?: string[] }): Promise<Thought> {
  let cfg: { key?: string; model?: string; reasoning?: string } = {};
  try { cfg = JSON.parse(fs.readFileSync(o.configFile, "utf8")); } catch { /* checked below */ }
  if (!cfg.key) throw new ToolError(`no OpenRouter key: put {"key": "...", "model": "..."} in ${o.configFile} (host only; it stays out of git)`);
  const model = o.model || cfg.model || "openrouter/auto";
  const t0 = Date.now();
  const r = await (o.fetchImpl ?? fetch)("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { authorization: `Bearer ${cfg.key}`, "content-type": "application/json", "x-title": "NV Tower bench" },
    body: JSON.stringify({
      model,
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: `You are ${label(pk.name, pk.ref)}.\n${pk.text}${o.now?.length ? `\nJust now (react to this; a short line, or null if you would keep quiet):\n${o.now.map((l) => "  " + l).join("\n")}` : ""}` },
      ],
      temperature: 0.7,
      // Reasoning effort (host 2026-12-04: GPT-6 Luna, low). Reasoning tokens count against max_tokens, hence 1500.
      ...(cfg.reasoning === "none" ? {} : { reasoning: { effort: cfg.reasoning || "low" } }),
      max_tokens: 1500,
    }),
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new ToolError(`OpenRouter ${r.status}: ${String(j?.error?.message ?? "no reply").slice(0, 200)}`);
  const raw = String(j?.choices?.[0]?.message?.content ?? "");
  const used = String(j?.model ?? model);
  let thought = raw, says: string | null = null, action: string | null = null;
  const m = raw.match(/\{[\s\S]*\}/);
  if (m) {
    try {
      const o2 = JSON.parse(m[0]);
      thought = String(o2.thought ?? raw);
      says = o2.says == null || o2.says === "null" ? null : String(o2.says);
      action = o2.action == null || o2.action === "null" ? null : String(o2.action).trim() || null;
    } catch { /* keep raw */ }
  }
  return { model: used, thought, says, ...(action ? { action } : {}), raw, ms: Date.now() - t0 };
}
