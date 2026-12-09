// A member's spoken line, shown above its head in the game (host 2026-12-05: "subtitles above the NPC's head";
// placed once where the speaker stands, no following). Spike: wiki/spikes/S-03-head-subtitles.md.
//
// One HUD text tile per speaker, injected at run time with JIP's InjectUIComponent (memory only, no files). The tile is
// placed from the measured camera pose (vision.ts project) at the head (feet + HEAD), shows for a few seconds, then
// hides. It lives in HUDMainMenu, so the overhead camera hides only the vanilla HUD (JohnnyGuitar's override), not menus.
import { type Game, evalNum, refExpr } from "./tools.ts";
import { project, type CamPose } from "./vision.ts";

const HEAD = 140;      // above the feet: just over a standing person's head (spike: lands right above the trooper)
const WRAP = 420;      // UI units (the screen is 960 tall)
const GAP = 8;

/** Where the tile's centre-top goes in UI units, or null when the head is behind the camera or off screen. Pure. */
export function place(c: CamPose, feet: { x: number; y: number; z: number }, ui: { w: number; h: number }, tileH: number): { x: number; y: number } | null {
  const s = project(c, { ...feet, z: feet.z + HEAD });
  if (!s || s.sx < 0 || s.sx > 1 || s.sy < 0 || s.sy > 1) return null;
  const x = Math.min(ui.w - WRAP / 2, Math.max(WRAP / 2, s.sx * ui.w));
  const y = Math.max(0, s.sy * ui.h - tileH - GAP);
  return { x, y };
}

/** The HUD font draws one byte per letter: typographic quotes came out as "Iâm" (2026-12-05). Fold them to ASCII,
 *  drop anything else outside it, and keep the console line intact (no double quotes, no format percent). Pure. */
export function asciiLine(t: string): string {
  return t.replace(/[\u2018\u2019\u02bc\u2032]/g, "'").replace(/[\u201c\u201d"]/g, "'").replace(/[\u2013\u2014]/g, "-").replace(/\u2026/g, "...")
    .replace(/%/g, " percent").replace(/[^\x20-\x7e]/g, "").replace(/\s+/g, " ").trim();
}

export class Lines {
  private ui: { w: number; h: number } | null = null;
  private boot: string | null = null;
  private tiles = new Set<string>();
  private up = new Map<string, { until: number; timer: NodeJS.Timeout }>();
  private hiddenForShot = false;
  private g: Game; private camPose: () => Promise<CamPose>; private bootId: () => string | null;
  constructor(g: Game, camPose: () => Promise<CamPose>, bootId: () => string | null) { this.g = g; this.camPose = camPose; this.bootId = bootId; }

  private tile(ref: string) { return `VSLine${ref.toUpperCase()}`; }
  private async run(line: string) { const a = await this.g.run(line); if (!a.ok) throw new Error(`${line.slice(0, 60)}: ${a.err}`); }
  private esc(t: string) { return asciiLine(t); }

  /** Inject the speaker's tile once per game session; the first one also reads the screen's size in UI units. */
  private async ensure(ref: string) {
    const b = this.bootId();
    if (b !== this.boot) { this.boot = b; this.tiles.clear(); this.ui = null; }
    const name = this.tile(ref);
    if (this.tiles.has(name)) return;
    const path = `HUDMainMenu/${name}`;
    const have = await evalNum(this.g, `GetUIFloat "${path}/wrapwidth"`).catch(() => -999); // a missing tile reads -999
    if (have <= 0) {
      const xml = `<text name=%q${name}%q><visible>0</visible><depth>40</depth><font>1</font><justify>2</justify><wrapwidth>${WRAP}</wrapwidth>` +
        `<x><copy src=%qscreen()%q trait=%qwidth%q/></x><y><copy src=%qscreen()%q trait=%qheight%q/></y><string> </string></text>`;
      await this.run(`InjectUIComponent "HUDMainMenu" "${xml}"`);
      const w = await evalNum(this.g, `GetUIFloat "${path}/x"`), h = await evalNum(this.g, `GetUIFloat "${path}/y"`);
      if (!(w > 0 && h > 0)) throw new Error(`the line tile ${name} wasn't added to the HUD (it reads ${w}, ${h})`);
      if (!this.ui) this.ui = { w, h };
    }
    if (!this.ui) this.ui = { w: 1706.667, h: 960 }; // a tile from before a Tower restart: 16:9 (spike)
    this.tiles.add(name);
  }

  /** Put a line above an actor's head for `ms`. Uses VaultStage 0.7.0's 60 Hz in-engine `line.follow` when present
   *  (falls back cleanly to static Tower projection on older plugins). Returns where it went, or why it didn't show. */
  async show(ref: string, text: string, ms: number): Promise<string> {
    const id = ref.toUpperCase(), name = this.tile(id), path = `HUDMainMenu/${name}`;
    await this.ensure(id);
    await this.run(`SetUIString "${path}/string" "${this.esc(text)}"`);
    const h0 = await evalNum(this.g, `GetUIFloat "${path}/height"`).catch(() => 36), h = h0 > 0 ? h0 : 36;
    const old = this.up.get(id); if (old) clearTimeout(old.timer);
    if (this.g.lineFollow) {
      const f = await this.g.lineFollow({ tile: name, actor: id, head_z: HEAD, ui_w: this.ui!.w, ui_h: this.ui!.h, wrap_w: WRAP, tile_h: h, gap: GAP, ms }).catch(() => null);
      if (f?.ok && f.data) {
        const timer = setTimeout(() => { this.up.delete(id); this.g.lineClear?.({ tile: name }).catch(() => {}); }, ms + 250);
        this.up.set(id, { until: Date.now() + ms, timer });
        return f.data.on_screen
          ? `following 60Hz at ${(f.data.x ?? 0).toFixed(0)},${(f.data.y ?? 0).toFixed(0)} of ${this.ui!.w.toFixed(0)}x${this.ui!.h.toFixed(0)}`
          : `following 60Hz (${f.data.why ?? "off_screen"})`;
      }
    }
    const r = refExpr(id);
    const [x, y, z] = await Promise.all(["X", "Y", "Z"].map((a) => evalNum(this.g, `${r}.GetPos ${a}`)));
    const c = await this.camPose();
    const p = place(c, { x: x!, y: y!, z: z! }, this.ui!, h);
    if (!p) return "off screen (logged, not shown)";
    await this.run(`SetUIFloat "${path}/x" ${p.x.toFixed(1)}`);
    await this.run(`SetUIFloat "${path}/y" ${p.y.toFixed(1)}`);
    if (!this.hiddenForShot) await this.run(`SetUIFloat "${path}/visible" 1`);
    const timer = setTimeout(() => { this.up.delete(id); this.run(`SetUIFloat "${path}/visible" 0`).catch(() => {}); }, ms);
    this.up.set(id, { until: Date.now() + ms, timer });
    return `at ${p.x.toFixed(0)},${p.y.toFixed(0)} of ${this.ui!.w.toFixed(0)}x${this.ui!.h.toFixed(0)}`;
  }

  /** A notice from Tower at the top middle of the screen for `ms` (the ready key's confirmation: the game's own corner
   *  message didn't show for the host, 2026-12-06). The same kind of HUD tile as the spoken lines. */
  async notice(text: string, ms = 4000): Promise<void> {
    const id = "NOTICE";
    await this.ensure(id);
    const path = `HUDMainMenu/${this.tile(id)}`;
    await this.run(`SetUIString "${path}/string" "${this.esc(text)}"`);
    await this.run(`SetUIFloat "${path}/x" ${(this.ui!.w / 2).toFixed(1)}`);
    await this.run(`SetUIFloat "${path}/y" ${(this.ui!.h * 0.12).toFixed(1)}`);
    await this.run(`SetUIFloat "${path}/visible" 1`);
    const old = this.up.get(id); if (old) clearTimeout(old.timer);
    const timer = setTimeout(() => { this.up.delete(id); this.run(`SetUIFloat "${path}/visible" 0`).catch(() => {}); }, ms);
    this.up.set(id, { until: Date.now() + ms, timer });
  }

  /** Lines off while vision takes a frame (the model mustn't read them), back on after if they're still due. */
  async whileHidden<T>(fn: () => Promise<T>): Promise<T> {
    const showing = [...this.up.keys()];
    this.hiddenForShot = true;
    await this.g.lineClear?.({ hidden: true }).catch(() => {});
    for (const id of showing) await this.run(`SetUIFloat "HUDMainMenu/${this.tile(id)}/visible" 0`).catch(() => {});
    try { return await fn(); } finally {
      this.hiddenForShot = false;
      await this.g.lineClear?.({ hidden: false }).catch(() => {});
      for (const id of showing) if (this.up.has(id)) await this.run(`SetUIFloat "HUDMainMenu/${this.tile(id)}/visible" 1`).catch(() => {});
    }
  }
}
