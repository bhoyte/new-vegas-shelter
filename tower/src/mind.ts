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
import { type Game, evalNum, evalStr, refExpr, ToolError } from "./tools.ts";
import { perceive, describe, type Perception } from "./perception.ts";
import type { WorldLog, WorldEntry } from "./world-events.ts";
import { line as worldLine } from "./world-events.ts";

export interface Packet {
  ref: string;
  name: string | null;
  place: { cell: string | null; inside: boolean | null };
  hour: number | null;
  weather: string | null;
  perception: Perception;
  heard: string[];      // lines it said or that were said near it, oldest first (world_events)
  text: string;         // the whole packet as plain lines: what a model is given
}

const HEAR_RADIUS = 1500; // a subtitle this close to the NPC counts as heard (a first guess; P7 measures hearing)

/** What the NPC heard or said: its own lines, dialogue lines spoken to it, subtitles spoken near it. */
export function heardBy(entries: WorldEntry[], ref: string, at: { x: number; y: number; z: number } | null, sinceMs: number): WorldEntry[] {
  return entries.filter((w) => {
    if (w.at < sinceMs) return false;
    if (w.kind === "said") return w.speaker?.ref === ref;
    if (w.kind === "subtitle") {
      if (w.speaker?.ref === ref || w.target?.ref === ref) return true;
      return !!(at && w.pos && Math.hypot(w.pos.x - at.x, w.pos.y - at.y, w.pos.z - at.z) <= HEAR_RADIUS);
    }
    if (w.kind === "dying") return false; // who saw a death is a perception question (detection at the time), not yet tied
    return false;
  });
}

export async function packet(g: Game, ref: string, o: { world?: WorldLog; minutes?: number } = {}): Promise<Packet> {
  const id = ref.toUpperCase();
  const p = await perceive(g, id);
  const [cell, inside, hour, weather] = await Promise.all([
    evalStr(g, `GetName (${refExpr(id)}.GetParentCell)`).catch(() => null),
    evalNum(g, `${refExpr(id)}.IsInInterior`).catch(() => null),
    evalNum(g, "GameHour").catch(() => null),
    evalStr(g, "GetEditorID (GetCurrentWeather)").catch(() => null),
  ]);
  const since = Date.now() - (o.minutes ?? 30) * 60_000;
  const heard = o.world ? heardBy(o.world.entries, id, p.pos, since).map(worldLine) : [];
  const clock = hour === null ? "?" : `${String(Math.floor(hour)).padStart(2, "0")}:${String(Math.floor((hour % 1) * 60)).padStart(2, "0")}`;
  const text = [
    `Where: ${cell || "?"}${inside === 1 ? " (inside)" : inside === 0 ? " (outside)" : ""}. Time ${clock}. Weather ${weather || "?"}.`,
    describe(p),
    heard.length ? `What it said or heard lately:\n${heard.map((l) => "  " + l).join("\n")}` : "It hasn't said or heard anything lately (that Tower caught).",
  ].join("\n");
  return { ref: id, name: p.name, place: { cell: cell || null, inside: inside === null ? null : inside === 1 }, hour, weather: weather || null, perception: p, heard, text };
}

export interface Thought { model: string; thought: string; says: string | null; raw: string; ms: number }

const SYSTEM = [
  "You are a character in Fallout: New Vegas. You will be given what you perceive and remember right now, as plain lines",
  "written by the game engine's sensors. That is ALL you know: never invent people, places or events that aren't in it.",
  "If you don't detect someone, you don't know they're there. If your record places someone somewhere, that's where you",
  "believe they are, even if it is out of date. Answer in JSON only: {\"thought\": \"one or two sentences of inner",
  "thought, in your own voice\", \"says\": \"a short line you would say out loud now, or null if you'd stay quiet\"}.",
].join(" ");

/** The model's take on a packet. `key` and `model` come from tower/data/openrouter.json unless given. */
export async function think(pk: Packet, o: { configFile: string; model?: string; fetchImpl?: typeof fetch }): Promise<Thought> {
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
        { role: "user", content: `You are ${pk.name ?? "an NPC"}.\n${pk.text}` },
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
  let thought = raw, says: string | null = null;
  const m = raw.match(/\{[\s\S]*\}/);
  if (m) {
    try { const o2 = JSON.parse(m[0]); thought = String(o2.thought ?? raw); says = o2.says == null || o2.says === "null" ? null : String(o2.says); } catch { /* keep raw */ }
  }
  return { model: used, thought, says, raw, ms: Date.now() - t0 };
}
