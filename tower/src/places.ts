// Tower's own map of the Mojave (2026-12-06, host: "teleport me to places on the map through your own understanding
// of it"). tools/places/world-map.py reads FalloutNV.esm once (read only) into data/world-land.json (the ground: per
// exterior cell 33 x 33 heights on a 128-unit grid) and data/world-cells.json (per cell: relief, water, statics by size,
// trees, placed NPCs and creatures, load doors, navmesh, map markers). From those: the ground height anywhere, what is
// around a spot, and open places to stage a fight. Nothing here talks to the game.
import * as fs from "node:fs";
import * as path from "node:path";
import { nearLandmark, type Landmark } from "./describe.ts";

export interface CellInfo {
  gx: number; gy: number; land: boolean; navm: number; water: number | null; hmin: number | null; hmax: number | null;
  tall: number; small: number; trees: number; cover: number; doors: string[]; actors: string[]; creatures: string[]; markers: string[];
}
export interface SiteRead {
  x: number; y: number; ground: number; relief: number; inner: number; navmesh: boolean; dry: number;
  tall: number; trees: number; actors: number; creatures: number; doors: number; marker: { name: string; dist: number } | null; where: string | null;
}

const CELL = 4096, STEP = 128, N = 33;

export class World {
  readonly world: string;
  private land = new Map<string, string | Int16Array>();
  private unit = 4;
  readonly cells = new Map<string, CellInfo>();
  readonly markers: Landmark[];

  private constructor(land: any, cells: any, markers: Landmark[]) {
    this.world = String(cells.world);
    this.unit = Number(land.unit ?? 4);
    for (const [k, v] of Object.entries(land.cells as Record<string, string>)) this.land.set(k, v);
    for (const c of cells.cells as CellInfo[]) this.cells.set(`${c.gx},${c.gy}`, c);
    this.markers = markers.filter((m) => !m.world || m.world === this.world);
  }

  /** Read data/world-land.json, world-cells.json, map-markers.json; null if world-map.py hasn't been run. */
  static load(dataDir: string): World | null {
    const f = (n: string) => path.join(dataDir, n);
    if (!fs.existsSync(f("world-land.json")) || !fs.existsSync(f("world-cells.json"))) return null;
    const markers = fs.existsSync(f("map-markers.json")) ? JSON.parse(fs.readFileSync(f("map-markers.json"), "utf8")) : [];
    return new World(JSON.parse(fs.readFileSync(f("world-land.json"), "utf8")), JSON.parse(fs.readFileSync(f("world-cells.json"), "utf8")), markers);
  }

  private heights(gx: number, gy: number): Int16Array | null {
    const k = `${gx},${gy}`, v = this.land.get(k);
    if (v === undefined) return null;
    if (typeof v !== "string") return v;
    const b = Buffer.from(v, "base64"), a = new Int16Array(N * N);
    for (let i = 0; i < a.length; i++) a[i] = b.readInt16LE(i * 2);
    this.land.set(k, a);
    return a;
  }

  /** The ground height (the landscape, not rocks or buildings on it) at x, y; null off the map. */
  ground(x: number, y: number): number | null {
    const gx = Math.floor(x / CELL), gy = Math.floor(y / CELL), a = this.heights(gx, gy);
    if (!a) return null;
    const fx = (x - gx * CELL) / STEP, fy = (y - gy * CELL) / STEP;
    const c = Math.min(Math.floor(fx), N - 2), r = Math.min(Math.floor(fy), N - 2), tx = fx - c, ty = fy - r;
    const h = (rr: number, cc: number) => a[rr * N + cc] * this.unit;
    return h(r, c) * (1 - tx) * (1 - ty) + h(r, c + 1) * tx * (1 - ty) + h(r + 1, c) * (1 - tx) * ty + h(r + 1, c + 1) * tx * ty;
  }

  cellAt(x: number, y: number): CellInfo | null { return this.cells.get(`${Math.floor(x / CELL)},${Math.floor(y / CELL)}`) ?? null; }

  /** The cells a circle of radius r around x, y touches (missing ones as null). */
  near(x: number, y: number, r: number): (CellInfo | null)[] {
    const out: (CellInfo | null)[] = [];
    for (let a = Math.floor((x - r) / CELL); a <= Math.floor((x + r) / CELL); a++)
      for (let b = Math.floor((y - r) / CELL); b <= Math.floor((y + r) / CELL); b++) out.push(this.cells.get(`${a},${b}`) ?? null);
    return out;
  }

  /** "north-west of Brooks Tumbleweed Ranch" etc. (describe.ts). */
  where(x: number, y: number): string | null { return nearLandmark(this.markers, this.world, { x, y }); }

  /** A map marker by name: exact (any case) first, then the shortest name containing it. */
  find(name: string): Landmark | null {
    const q = name.trim().toLowerCase();
    return this.markers.find((m) => m.name.toLowerCase() === q)
      ?? this.markers.filter((m) => m.name.toLowerCase().includes(q)).sort((a, b) => a.name.length - b.name.length)[0] ?? null;
  }

  /** What a fight staged at x, y would stand on: relief within 2,000 (and 800), navmesh, height above water, what is
   *  placed within 2,500 (tall statics, trees) and 5,000 (NPCs, creatures, load doors), the nearest map marker. */
  read(x: number, y: number): SiteRead | null {
    const g0 = this.ground(x, y);
    if (g0 === null) return null;
    let lo = Infinity, hi = -Infinity, ilo = Infinity, ihi = -Infinity;
    for (let dx = -2000; dx <= 2000; dx += 250) for (let dy = -2000; dy <= 2000; dy += 250) {
      if (dx * dx + dy * dy > 2000 * 2000) continue;
      const h = this.ground(x + dx, y + dy);
      if (h === null) return null;
      lo = Math.min(lo, h); hi = Math.max(hi, h);
      if (Math.abs(dx) <= 800 && Math.abs(dy) <= 800) { ilo = Math.min(ilo, h); ihi = Math.max(ihi, h); }
    }
    const close = this.near(x, y, 1500), mid = this.near(x, y, 2500).filter(Boolean) as CellInfo[], wide = this.near(x, y, 5000).filter(Boolean) as CellInfo[];
    const water = Math.max(-1e9, ...mid.map((c) => c.water ?? -1e9));
    let low = Infinity;
    for (let dx = -2500; dx <= 2500; dx += 500) for (let dy = -2500; dy <= 2500; dy += 500) low = Math.min(low, this.ground(x + dx, y + dy) ?? Infinity);
    let marker: SiteRead["marker"] = null;
    for (const m of this.markers) { const d = Math.hypot(m.x - x, m.y - y); if (!marker || d < marker.dist) marker = { name: m.name, dist: Math.round(d) }; }
    return {
      x: Math.round(x), y: Math.round(y), ground: Math.round(g0), relief: Math.round(hi - lo), inner: Math.round(ihi - ilo),
      navmesh: close.every((c) => c && c.navm > 0), dry: Math.round(low - water),
      tall: mid.reduce((s, c) => s + c.tall, 0), trees: mid.reduce((s, c) => s + c.trees, 0),
      actors: wide.reduce((s, c) => s + c.actors.length, 0), creatures: wide.reduce((s, c) => s + c.creatures.length, 0),
      doors: wide.reduce((s, c) => s + c.doors.length, 0), marker, where: this.where(x, y),
    };
  }

  /** Open places to stage a fight, best first: gentle ground (relief <= 450 within 2,000, <= 150 within 800), navmesh
   *  under it, nothing in water, 3,000+ from any map marker, no more than 2 placed NPCs, 6 placed creatures and 1 load
   *  door within 5,000; ranked by tall statics + trees + who lives nearby + relief. Candidates: 4 per navmeshed cell. */
  sites(o: { near?: { x: number; y: number }; within?: number; limit?: number } = {}): (SiteRead & { score: number; from?: number })[] {
    const out: (SiteRead & { score: number; from?: number })[] = [];
    for (const c of this.cells.values()) {
      if (!c.navm) continue;
      for (const ox of [1024, 3072]) for (const oy of [1024, 3072]) {
        const x = c.gx * CELL + ox, y = c.gy * CELL + oy;
        const from = o.near ? Math.hypot(x - o.near.x, y - o.near.y) : undefined;
        if (from !== undefined && o.within && from > o.within) continue;
        const wide = this.near(x, y, 5000).filter(Boolean) as CellInfo[];
        if (wide.reduce((s, k) => s + k.actors.length, 0) > 2 || wide.reduce((s, k) => s + k.doors.length, 0) > 1 || wide.reduce((s, k) => s + k.creatures.length, 0) > 6) continue;
        const r = this.read(x, y);
        if (!r || !r.navmesh || r.inner > 150 || r.relief > 450 || (r.marker && r.marker.dist < 3000) || r.dry < 300) continue;
        const score = r.tall + r.trees * 0.3 + r.creatures * 3 + r.actors * 4 + r.relief / 50 + r.doors * 6;
        out.push({ ...r, score: Math.round(score * 10) / 10, ...(from !== undefined ? { from: Math.round(from) } : {}) });
      }
    }
    return out.sort((a, b) => a.score - b.score).slice(0, o.limit ?? 10);
  }
}

/** One line about a spot, for tools and logs. */
export function siteLine(r: SiteRead): string {
  return `${r.x}, ${r.y} (${r.where ?? "?"}): ground ${r.ground}, relief ${r.relief} within 2,000 (${r.inner} within 800), ` +
    `${r.navmesh ? "navmesh" : "NO navmesh"}, ${r.dry < 0 ? "UNDER WATER" : `${r.dry} above water`}; within 2,500: ${r.tall} tall statics, ${r.trees} trees; ` +
    `within 5,000: ${r.actors} placed NPCs, ${r.creatures} placed creatures, ${r.doors} load doors; nearest marker ${r.marker ? `${r.marker.name} ${r.marker.dist}` : "none"}`;
}
