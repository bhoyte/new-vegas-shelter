// Vision for member NPCs (host 2026-12-05): the SkyrimNet OmniSight idea on a show where the only render is the
// broadcast. The engine says who and what (describe.ts); a vision model adds how they *look*, once per person or place,
// and again only when the engine says something changed (signature()). Frames come from the stream camera: a person is
// described when a member NPC sees them *and* they are in the camera's view. The member's packet shows a look only for
// people it sees right now (the honesty filter lives in mind.ts: looks are attached to "You see" lines only).
//
// Model: the one in tower/data/openrouter.json (GPT-6 Luna takes images). Cost per call is read from the reply's
// usage and kept with the description, so the spend is always known.
import * as fs from "node:fs";
import * as path from "node:path";
import { type Game, evalNum, refExpr, ToolError } from "./tools.ts";
import { actorFacts, actorLine, placeFacts, placeLine, signature } from "./describe.ts";

type Pos = { x: number; y: number; z: number };
export interface Look { key: string; ref?: string; kind: "actor" | "place"; sig: string; text: string; at: string; model: string; tokensIn: number; tokensOut: number; ms: number }
export interface VisionSettings { fovDeg: number; maxDist: number; minGapS: number }
export const DEFAULT_VISION: VisionSettings = { fovDeg: 60, maxDist: 4000, minGapS: 5 };

/** Is `to` inside a camera at `cam` looking along `heading` (degrees, 0 = north) with horizontal field `fov`? Pure. */
export function inView(cam: Pos, heading: number, to: Pos, fov: number, maxDist: number): { yes: boolean; off: number; dist: number } {
  const dist = Math.hypot(to.x - cam.x, to.y - cam.y, to.z - cam.z);
  const a = ((Math.atan2(to.x - cam.x, to.y - cam.y) * 180) / Math.PI + 360) % 360;
  const off = ((((a - heading) % 360) + 540) % 360) - 180;
  return { yes: Math.abs(off) <= fov / 2 && dist <= maxDist, off: Math.round(off), dist: Math.round(dist) };
}
const side = (off: number) => (Math.abs(off) < 8 ? "near the middle of the frame" : off < 0 ? "left of the middle" : "right of the middle");

/** Exterior places are keyed by the 4096-unit grid cell; interiors by name. Pure. */
export const placeKey = (cell: string | null, inside: boolean | null, p: Pos | null) =>
  inside || !p ? `place:${cell ?? "?"}` : `place:${cell ?? "?"}@${Math.floor(p.x / 4096)},${Math.floor(p.y / 4096)}`;

export class Vision {
  s: VisionSettings = { ...DEFAULT_VISION };
  members = new Set<string>();
  private looks = new Map<string, Look>();
  private file: string;
  private busy = false;
  private last = 0;
  stats = { calls: 0, skippedOffCamera: 0, notVisible: 0, tokensIn: 0, tokensOut: 0, lastErr: null as string | null };
  private g: Game;
  private shot: (out: string) => Promise<{ ok: boolean; err?: string }>;
  private cfgFile: string;
  private shotsDir: string;
  private cameraIsPlayer: () => boolean;
  constructor(o: { game: Game; dataDir: string; configFile: string; shot: (out: string) => Promise<{ ok: boolean; err?: string }>; cameraIsPlayer: () => boolean }) {
    this.g = o.game; this.shot = o.shot; this.cfgFile = o.configFile; this.cameraIsPlayer = o.cameraIsPlayer;
    this.file = path.join(o.dataDir, "vision-looks.jsonl");
    this.shotsDir = path.join(o.dataDir, "vision-shots");
    if (fs.existsSync(this.file)) for (const l of fs.readFileSync(this.file, "utf8").split("\n").filter(Boolean)) { try { const k: Look = JSON.parse(l); this.looks.set(k.key, k); } catch { /* torn line */ } }
  }

  lookOf(ref: string): Look | null { return this.looks.get(`actor:${ref.toUpperCase()}`) ?? null; }
  placeLook(key: string): Look | null { return this.looks.get(key) ?? null; }
  all(): Look[] { return [...this.looks.values()]; }
  /** Forget every look (ids are reused after a delete: a new actor must not wear an old one's description). */
  forget(ref: string) { this.looks.delete(`actor:${ref.toUpperCase()}`); }

  /** A member saw someone (perception log "saw"): describe them if we have no look or the engine says they changed. */
  async onSaw(observer: string, target: string): Promise<Look | "cached" | "skipped" | null> {
    if (!this.members.has(observer.toUpperCase())) return "skipped";
    const f = await actorFacts(this.g, target);
    const have = this.lookOf(target);
    if (have && have.sig === signature(f)) return "cached";
    return this.describeActor(target);
  }

  /** Describe one actor from the stream camera, if it is in view now. */
  async describeActor(ref: string): Promise<Look | null> {
    const id = ref.toUpperCase();
    if (!this.cameraIsPlayer()) { this.stats.skippedOffCamera++; return null; }
    const f = await actorFacts(this.g, id);
    const cam = await this.camera();
    if (!cam || !f.pos) return null;
    const v = inView(cam.pos, cam.heading, f.pos, this.s.fovDeg, this.s.maxDist);
    const los = await evalNum(this.g, `player.GetLOS ${refExpr(id)}`).catch(() => 1);
    if (!v.yes || los !== 1) { this.stats.skippedOffCamera++; return null; }
    const prompt = [
      "This is a frame from the game Fallout: New Vegas (the HUD may show).",
      `The game engine says this person or creature is in it: ${actorLine(f)}. They are about ${v.dist} units from the camera, ${side(v.off)}.`,
      "In one or two sentences, describe how they look: build, clothes and their condition, posture, what they carry.",
      "Only what you can see in the frame; don't restate the engine's facts. If you can't find them, answer exactly NOT VISIBLE.",
    ].join(" ");
    return this.ask(`actor:${id}`, "actor", signature(f), prompt, id);
  }

  /** Describe the place around an actor from the stream camera (the camera must be near it). */
  async describePlace(ref: string): Promise<Look | null> {
    const id = ref.toUpperCase();
    if (!this.cameraIsPlayer()) { this.stats.skippedOffCamera++; return null; }
    const [p, f, cam] = await Promise.all([placeFacts(this.g, id), actorFacts(this.g, id), this.camera()]);
    if (!cam || !f.pos || Math.hypot(cam.pos.x - f.pos.x, cam.pos.y - f.pos.y) > this.s.maxDist) { this.stats.skippedOffCamera++; return null; }
    const prompt = [
      "This is a frame from the game Fallout: New Vegas (the HUD may show).",
      `The game engine says the place is: ${placeLine(p)}.`,
      "In two sentences, describe this place as someone standing there would: buildings, ground, cover, light, mood.",
      "Only what you can see; don't restate the engine's facts.",
    ].join(" ");
    return this.ask(placeKey(p.cell, p.inside, f.pos), "place", `${p.cell}|${p.inside}`, prompt);
  }

  private async camera(): Promise<{ pos: Pos; heading: number } | null> {
    const [x, y, z, h] = await Promise.all(["player.GetPos X", "player.GetPos Y", "player.GetPos Z", "player.GetAngle Z"].map((e) => evalNum(this.g, e).catch(() => NaN)));
    return [x, y, z, h].every(Number.isFinite) ? { pos: { x, y, z: z + 118 }, heading: h } : null; // eye 118 above the feet
  }

  private async ask(key: string, kind: Look["kind"], sig: string, prompt: string, ref?: string): Promise<Look | null> {
    if (this.busy || Date.now() - this.last < this.s.minGapS * 1000) return null;
    this.busy = true; this.last = Date.now();
    try {
      let cfg: { key?: string; model?: string } = {};
      try { cfg = JSON.parse(fs.readFileSync(this.cfgFile, "utf8")); } catch { /* checked below */ }
      if (!cfg.key) throw new ToolError(`no OpenRouter key in ${this.cfgFile}`);
      fs.mkdirSync(this.shotsDir, { recursive: true });
      const out = path.join(this.shotsDir, `${new Date().toISOString().replace(/[-:.]/g, "").slice(0, 15)}-${key.replace(/[^A-Za-z0-9]/g, "_")}.jpg`);
      const s = await this.shot(out);
      if (!s.ok || !fs.existsSync(out)) throw new ToolError(`screenshot: ${s.err ?? "no file"} (the game must be the front window)`);
      const img = fs.readFileSync(out).toString("base64");
      const t0 = Date.now(), model = cfg.model || "openai/gpt-6-luna";
      const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: { authorization: `Bearer ${cfg.key}`, "content-type": "application/json", "x-title": "NV Tower vision" },
        body: JSON.stringify({ model, max_tokens: 1200, reasoning: { effort: "low" },
          messages: [{ role: "user", content: [{ type: "text", text: prompt }, { type: "image_url", image_url: { url: `data:image/jpeg;base64,${img}` } }] }] }),
      });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok) throw new ToolError(`OpenRouter ${r.status}: ${String(j?.error?.message ?? "no reply").slice(0, 200)}`);
      const text = String(j?.choices?.[0]?.message?.content ?? "").trim();
      const tokensIn = Number(j?.usage?.prompt_tokens ?? 0), tokensOut = Number(j?.usage?.completion_tokens ?? 0);
      this.stats.calls++; this.stats.tokensIn += tokensIn; this.stats.tokensOut += tokensOut;
      if (!text || /^NOT VISIBLE/i.test(text)) { this.stats.notVisible++; return null; }
      const look: Look = { key, ref, kind, sig, text, at: new Date().toISOString(), model: String(j?.model ?? model), tokensIn, tokensOut, ms: Date.now() - t0 };
      this.looks.set(key, look);
      fs.appendFileSync(this.file, JSON.stringify(look) + "\n");
      return look;
    } catch (e) { this.stats.lastErr = `${new Date().toISOString()} ${(e as Error).message}`; return null; }
    finally { this.busy = false; }
  }
}

/** Spend so far at a model's per-million prices (GPT-6 Luna: $0.10 in, $0.50 out). Pure. */
export const spend = (tokensIn: number, tokensOut: number, inPerM = 0.1, outPerM = 0.5) => (tokensIn * inPerM + tokensOut * outPerM) / 1e6;
