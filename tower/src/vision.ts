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
export interface Look { key: string; ref?: string; kind: "actor" | "place"; sig: string; text: string; at: string; model: string; tokensIn: number; tokensOut: number; ms: number;
  /** Retaken: the look before, and what the vision model said changed ("Changed: ..."), or the engine's words. */
  prev?: { text: string; sig: string; at: string }; changed?: string | null }

/** What the engine says changed between two signatures (describe.ts signature: dead|weapon|outfit|hat|hurt). Pure. */
export function whatChanged(was: string, now: string): string {
  const [d0, w0, o0, h0, x0] = was.split("|"), [d1, w1, o1, h1, x1] = now.split("|");
  const out: string[] = [];
  if (d0 !== d1) out.push(d1 === "dead" ? "they died" : "they're alive again");
  if (w0 !== w1) out.push(w1 === "-" ? `they put away the ${w0}` : w0 === "-" ? `they took out a ${w1}` : `they swapped the ${w0} for a ${w1}`);
  if (o0 !== o1) out.push(o1 === "-" ? "they took off their outfit" : `they changed into ${o1}`);
  if (h0 !== h1) out.push(h1 === "-" ? `they took off the ${h0}` : `they put on a ${h1}`);
  if (x0 !== x1 && d1 !== "dead") out.push(x1 === "healthy" ? "they look recovered" : `they look ${x1}`);
  return out.join("; ") || "they look different";
}
export interface VisionSettings { fovDeg: number; maxDist: number; minGapS: number }
export const DEFAULT_VISION: VisionSettings = { fovDeg: 60, maxDist: 4000, minGapS: 5 };

/** Is `to` inside a camera at `cam` looking along `heading` (degrees, 0 = north) with horizontal field `fov`? Pure. */
export function inView(cam: Pos, heading: number, to: Pos, fov: number, maxDist: number): { yes: boolean; off: number; dist: number } {
  const dist = Math.hypot(to.x - cam.x, to.y - cam.y, to.z - cam.z);
  const a = ((Math.atan2(to.x - cam.x, to.y - cam.y) * 180) / Math.PI + 360) % 360;
  const off = ((((a - heading) % 360) + 540) % 360) - 180;
  return { yes: Math.abs(off) <= fov / 2 && dist <= maxDist, off: Math.round(off), dist: Math.round(dist) };
}
export interface CamPose { pos: Pos; heading: number; pitch: number; fov: number }
/** Where a world point lands in the frame: sx, sy in 0..1 (left/top = 0), or null behind the camera. FNV headings:
 *  0 = north (+y), clockwise; pitch > 0 looks down (server.ts measureCamera); fov is horizontal. Pure. */
export function project(c: CamPose, p: Pos, aspect = 16 / 9): { sx: number; sy: number; depth: number } | null {
  const h = (c.heading * Math.PI) / 180, t = (c.pitch * Math.PI) / 180;
  const f = { x: Math.sin(h) * Math.cos(t), y: Math.cos(h) * Math.cos(t), z: -Math.sin(t) };
  const r = { x: Math.cos(h), y: -Math.sin(h), z: 0 };
  const u = { x: Math.sin(h) * Math.sin(t), y: Math.cos(h) * Math.sin(t), z: Math.cos(t) };
  const d = { x: p.x - c.pos.x, y: p.y - c.pos.y, z: p.z - c.pos.z };
  const dot = (a: Pos, b: Pos) => a.x * b.x + a.y * b.y + a.z * b.z;
  const zc = dot(d, f);
  if (zc <= 1) return null;
  const th = Math.tan(((c.fov / 2) * Math.PI) / 180), tv = th / aspect;
  return { sx: 0.5 + dot(d, r) / (zc * 2 * th), sy: 0.5 - dot(d, u) / (zc * 2 * tv), depth: zc };
}
/** The box around a standing actor (feet at `p`, about 128 tall) in frame fractions, with room around it; null when
 *  it isn't in the frame. Pure. */
export function actorBox(c: CamPose, p: Pos, aspect = 16 / 9, lying = false): { x: number; y: number; w: number; h: number } | null {
  const feet = project(c, p, aspect), head = project(c, { ...p, z: p.z + (lying ? 30 : 128) }, aspect);
  if (!feet || !head) return null;
  const mx = (feet.sx + head.sx) / 2, my = (feet.sy + head.sy) / 2;
  if (mx < 0 || mx > 1 || my < 0 || my > 1) return null;
  const hh = Math.max(0.25, Math.min(1, Math.abs(feet.sy - head.sy) * (lying ? 4 : 2))); // at least a quarter of the frame's height
  const ww = Math.min(1, hh / aspect);                                       // square in pixels
  const x = Math.max(0, Math.min(1 - ww, mx - ww / 2)), y = Math.max(0, Math.min(1 - hh, my - hh / 2));
  return { x, y, w: ww, h: hh };
}
const side = (off: number) => (Math.abs(off) < 8 ? "near the middle of the frame" : off < 0 ? "left of the middle" : "right of the middle");

/** Exterior places are keyed by the 4096-unit grid cell; interiors by name. Pure. */
export const placeKey = (cell: string | null, inside: boolean | null, p: Pos | null, hour: number | null = null) =>
  (inside || !p ? `place:${cell ?? "?"}` : `place:${cell ?? "?"}@${Math.floor(p.x / 4096)},${Math.floor(p.y / 4096)}`) + (inside ? "" : `:${dayPart(hour)}`);
/** Outside, a place looks different by night: a look is kept per part of the day (a night look was shown at 08:53). */
export const dayPart = (h: number | null) => (h === null ? "day" : h < 5 || h >= 20 ? "night" : h < 8 ? "dawn" : h < 18 ? "day" : "dusk");

export class Vision {
  s: VisionSettings = { ...DEFAULT_VISION };
  members = new Set<string>();
  private looks = new Map<string, Look>();
  private file: string;
  private busy = false;
  lastBox: { x: number; y: number; w: number; h: number } | null = null;
  lastCam: CamPose | null = null;
  lastCamPeek: CamPose | null = null;
  private midCam: CamPose | null = null;
  /** The camera's pose now (server.ts measureCamera, 16:9 field of view). */
  pose(): Promise<CamPose> { return this.camPose(); }
  private last = 0;
  stats = { calls: 0, skippedOffCamera: 0, notVisible: 0, tokensIn: 0, tokensOut: 0, lastErr: null as string | null, lastSkip: null as string | null };
  private g: Game;
  private shot: (out: string) => Promise<{ ok: boolean; err?: string }>;
  private cfgFile: string;
  private shotsDir: string;
  private cameraIsPlayer: () => boolean;
  private camPose: () => Promise<CamPose>;
  private crop: (inp: string, out: string, box: { x: number; y: number; w: number; h: number }) => Promise<{ ok: boolean; err?: string }>;
  constructor(o: { game: Game; dataDir: string; configFile: string; shot: (out: string) => Promise<{ ok: boolean; err?: string }>; cameraIsPlayer: () => boolean;
    camPose: () => Promise<CamPose>; crop: (inp: string, out: string, box: { x: number; y: number; w: number; h: number }) => Promise<{ ok: boolean; err?: string }> }) {
    this.g = o.game; this.shot = o.shot; this.cfgFile = o.configFile; this.cameraIsPlayer = o.cameraIsPlayer; this.camPose = o.camPose; this.crop = o.crop;
    this.file = path.join(o.dataDir, "vision-looks.jsonl");
    this.shotsDir = path.join(o.dataDir, "vision-shots");
    if (fs.existsSync(this.file)) for (const l of fs.readFileSync(this.file, "utf8").split("\n").filter(Boolean)) { try { const k: Look = JSON.parse(l); this.looks.set(k.key, k); } catch { /* torn line */ } }
  }

  lookOf(ref: string): Look | null { return this.looks.get(`actor:${ref.toUpperCase()}`) ?? null; }
  /** The look as a packet line for someone the engine describes as `sigNow`: up to date, or marked as an earlier
   *  picture with what has changed since (off camera when they changed, so it couldn't be retaken yet). */
  lookLine(ref: string, sigNow?: string): string | null {
    const l = this.lookOf(ref);
    if (!l) return null;
    if (sigNow && l.sig !== sigNow) return `(earlier, at ${l.at.slice(11, 16)}, before ${whatChanged(l.sig, sigNow)}) ${l.text}`;
    return l.text;
  }
  placeLook(key: string): Look | null { return this.looks.get(key) ?? null; }
  all(): Look[] { return [...this.looks.values()]; }
  /** Forget every look (ids are reused after a delete: a new actor must not wear an old one's description). */
  forget(ref: string) { this.looks.delete(`actor:${ref.toUpperCase()}`); }

  /** A member saw someone (perception log "saw"): describe them if we have no look or the engine says they changed.
   *  `urgent` bypasses `minGapS` (e.g. a death just happened). Reuses an archetype look for identical healthy mobs. */
  async onSaw(observer: string, target: string, urgent = false): Promise<Look | "cached" | "skipped" | null> {
    if (!this.members.has(observer.toUpperCase())) return "skipped";
    const id = target.toUpperCase();
    const f = await actorFacts(this.g, id);
    const sigNow = signature(f);
    const have = this.lookOf(id);
    if (have && have.sig === sigNow) return "cached";
    // Reuse a cached base-outfit archetype look for identical healthy spawned mobs (saves N-1 vision calls on squads/hordes)
    if (!have && !f.dead && f.baseId && id.startsWith("FF")) {
      const arch = this.looks.get(`arch:${f.baseId}|${sigNow}`);
      if (arch) {
        const cloned: Look = { ...arch, key: `actor:${id}`, ref: id, at: new Date().toISOString(), tokensIn: 0, tokensOut: 0, ms: 0 };
        this.looks.set(cloned.key, cloned);
        return "cached";
      }
    }
    return this.describeActor(id, urgent);
  }

  /** Describe one actor from the stream camera, if it is in view now: the frame is cut down to the box where the
   *  camera's real pose puts them (first run, 2026-12-05: from the whole frame the model described the wrong person). */
  async describeActor(ref: string, urgent = false): Promise<Look | null> {
    const id = ref.toUpperCase();
    if (!this.cameraIsPlayer()) { this.stats.skippedOffCamera++; return null; }
    const f = await actorFacts(this.g, id);
    if (!f.pos) return null;
    const posture = f.dead ? "lying dead on the ground" : f.sitSleep ? f.sitSleep : f.sneaking ? "crouched" : "standing";
    const prompt: string[] = [
      "This is part of a frame from the game Fallout: New Vegas, cut around one person or creature.",
      `The game engine says it is: ${actorLine(f)} (engine posture: ${posture}).`,
      "The target is centered in this crop. If several people appear, describe ONLY the one at the center matching the engine's posture and gear.",
      "In one or two sentences, describe how they look: build, clothes and their condition, posture, what they carry.",
      "Only what you can see; don't restate the engine's facts. If there's nobody matching near the center, answer exactly NOT VISIBLE.",
    ];
    // Retaken because they changed: give the earlier look so the new one says what's different (host 2026-12-06:
    // "observers should notice differences from previous encounters").
    const before = this.lookOf(id), sigNow = signature(f);
    const prev = before && before.sig !== sigNow ? { text: before.text, sig: before.sig, at: before.at } : undefined;
    if (prev) prompt.push(`Earlier they looked like this: "${prev.text}" The engine says since then: ${whatChanged(prev.sig, sigNow)}.`,
      "After the description, add one line starting \"Changed:\" saying what looks different now, in a few words.");
    const look = await this.ask(`actor:${id}`, "actor", sigNow, prompt.join(" "), id, async () => {
      const c = this.midCam;
      if (!c) { this.stats.lastSkip = `${id}: couldn't measure the camera`; return null; }
      const b = actorBox(c, f.pos!, 16 / 9, f.dead);
      this.lastCam = c;
      if (!b) this.stats.lastSkip = `${id}: outside the frame (camera at ${c.pos.x.toFixed(0)},${c.pos.y.toFixed(0)},${c.pos.z.toFixed(0)} heading ${c.heading.toFixed(0)} pitch ${c.pitch.toFixed(0)}; actor at ${f.pos!.x.toFixed(0)},${f.pos!.y.toFixed(0)},${f.pos!.z.toFixed(0)})`;
      else this.lastBox = b;
      return b;
    }, urgent);
    if (look && !f.dead && f.baseId && id.startsWith("FF")) {
      this.looks.set(`arch:${f.baseId}|${sigNow}`, look);
    }
    return look;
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
      "Only the place itself: leave out people, animals and creatures, and anything else just passing through (the description is kept for hours).",
      "Only what you can see; don't restate the engine's facts.",
    ].join(" ");
    return this.ask(placeKey(p.cell, p.inside, f.pos, p.hour), "place", `${p.cell}|${p.inside}`, prompt);
  }

  private async camera(): Promise<{ pos: Pos; heading: number } | null> {
    const [x, y, z, h] = await Promise.all(["player.GetPos X", "player.GetPos Y", "player.GetPos Z", "player.GetAngle Z"].map((e) => evalNum(this.g, e).catch(() => NaN)));
    return [x, y, z, h].every(Number.isFinite) ? { pos: { x, y, z: z + 118 }, heading: h } : null; // eye 118 above the feet
  }

  private async ask(key: string, kind: Look["kind"], sig: string, prompt: string, ref?: string, box?: () => Promise<{ x: number; y: number; w: number; h: number } | null>, urgent = false): Promise<Look | null> {
    if (this.busy) { this.stats.lastSkip = "another look was being taken"; return null; }
    if (!urgent && Date.now() - this.last < this.s.minGapS * 1000) { this.stats.lastSkip = `less than ${this.s.minGapS} s since the last look`; return null; }
    this.busy = true; this.last = Date.now();
    try {
      let cfg: { key?: string; model?: string } = {};
      try { cfg = JSON.parse(fs.readFileSync(this.cfgFile, "utf8")); } catch { /* checked below */ }
      if (!cfg.key) throw new ToolError(`no OpenRouter key in ${this.cfgFile}`);
      fs.mkdirSync(this.shotsDir, { recursive: true });
      const out = path.join(this.shotsDir, `${new Date().toISOString().replace(/[-:.]/g, "").slice(0, 15)}-${key.replace(/[^A-Za-z0-9]/g, "_")}.jpg`);
      const before = box ? await this.camPose().catch(() => null) : null;
      const s = await this.shot(out);
      if (!s.ok || !fs.existsSync(out)) throw new ToolError(`screenshot: ${s.err ?? "no file"} (the game must be the front window)`);
      let file = out;
      if (box) {
        // The camera may be moving while the frame is taken: the idle third-person camera orbits the player (~14 deg/s
        // measured 2026-12-05), and the host may steer it. The pose is measured before and after the shot and the frame
        // is placed at the midpoint; a move too big to place it is skipped.
        const after = this.lastCamPeek = await this.camPose().catch(() => null);
        const turn = before && after ? ((after.heading - before.heading + 540) % 360) - 180 : 999;
        if (!before || !after || Math.abs(turn) > 15 || Math.abs(after.pitch - before.pitch) > 8 ||
            Math.hypot(after.pos.x - before.pos.x, after.pos.y - before.pos.y, after.pos.z - before.pos.z) > 150) {
          this.stats.lastSkip = "the camera moved too much while the frame was taken"; this.stats.skippedOffCamera++; return null;
        }
        this.midCam = { pos: { x: (before.pos.x + after.pos.x) / 2, y: (before.pos.y + after.pos.y) / 2, z: (before.pos.z + after.pos.z) / 2 },
          heading: (before.heading + turn / 2 + 360) % 360, pitch: (before.pitch + after.pitch) / 2, fov: after.fov };
        const b = await box();
        if (!b) { this.stats.skippedOffCamera++; return null; }
        const cut = out.replace(/\.jpg$/, "-crop.jpg");
        const c = await this.crop(out, cut, b);
        if (!c.ok) throw new ToolError(`crop: ${c.err ?? "failed"}`);
        file = cut;
      }
      const img = fs.readFileSync(file).toString("base64");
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
      const old = kind === "actor" ? this.looks.get(key) : undefined;
      const prev = old && old.sig !== sig ? { text: old.text, sig: old.sig, at: old.at } : undefined;
      const m = prev ? text.match(/\n?\s*Changed:\s*([\s\S]*)$/i) : null;
      const body = m ? text.slice(0, m.index).trim() : text;
      const look: Look = { key, ref, kind, sig, text: body, at: new Date().toISOString(), model: String(j?.model ?? model), tokensIn, tokensOut, ms: Date.now() - t0,
        ...(prev ? { prev, changed: (m?.[1] ?? "").trim() || whatChanged(prev.sig, sig) } : {}) };
      this.looks.set(key, look);
      fs.appendFileSync(this.file, JSON.stringify(look) + "\n");
      return look;
    } catch (e) { this.stats.lastErr = `${new Date().toISOString()} ${(e as Error).message}`; return null; }
    finally { this.busy = false; }
  }
}

/** Spend so far at a model's per-million prices (GPT-6 Luna: $0.10 in, $0.50 out). Pure. */
export const spend = (tokensIn: number, tokensOut: number, inPerM = 0.1, outPerM = 0.5) => (tokensIn * inPerM + tokensOut * outPerM) / 1e6;
