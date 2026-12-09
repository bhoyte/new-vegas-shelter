// Tower's tools: one registry of named, described, schema-checked functions. The MCP endpoint (mcp.ts) serves them
// to AI agents today; the same registry is meant to back the companion site later (host, 2026-11-27: subscribers get
// their dweller there: voice, appearance, diary). So a tool is transport-free: plain args in, a result out.
//
// Scope says who may call a tool:
//   host   - the host's agents on this PC: game control, raw script, the camera, the whole Vault.
//   member - safe for a signed-in viewer: only their own dweller. When a caller is bound to a viewer (ctx.user),
//            the registry forces args.user to that viewer, whatever was sent. Host callers can pass any user.
//
// Game helpers at the bottom talk to VaultStage through a small Game interface (script.eval / script.run), so they
// can be tested without the game.

export type Scope = "host" | "member";
export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };

export interface Schema {
  type: "object";
  properties: Record<string, { type: "string" | "number" | "integer" | "boolean" | "object" | "array"; description?: string; enum?: (string | number)[]; minimum?: number; maximum?: number; default?: unknown; items?: unknown }>;
  required?: string[];
  additionalProperties?: boolean;
}
export interface ToolCtx {
  by: string; // who is calling, for the feed (e.g. "mcp:claude-code")
  user?: string; // set when the caller is a signed-in viewer (the site, later)
  scopes: Scope[]; // what this caller may use
}
export interface ToolResult {
  text: string; // a short plain answer, always present
  data?: unknown; // the full structured result
  images?: { mime: string; base64: string }[];
}
export interface Tool {
  name: string;
  title: string;
  description: string;
  input: Schema;
  scope: Scope;
  readOnly: boolean;
  /** Talks to the running game (fails while it isn't up). */
  needsGame?: boolean;
  run(args: Record<string, any>, ctx: ToolCtx): Promise<ToolResult>;
}

export class ToolError extends Error {}

export class Toolbox {
  private tools = new Map<string, Tool>();
  add(...ts: Tool[]) {
    for (const t of ts) {
      if (!/^[a-z][a-z0-9_]{1,63}$/.test(t.name)) throw new Error(`bad tool name: ${t.name}`);
      if (this.tools.has(t.name)) throw new Error(`duplicate tool: ${t.name}`);
      this.tools.set(t.name, t);
    }
    return this;
  }
  get(name: string) {
    return this.tools.get(name);
  }
  list(scopes: Scope[]): Tool[] {
    return [...this.tools.values()].filter((t) => scopes.includes(t.scope));
  }
  async call(name: string, args: unknown, ctx: ToolCtx): Promise<ToolResult> {
    const t = this.tools.get(name);
    if (!t || !ctx.scopes.includes(t.scope)) throw new ToolError(`no such tool: ${name}`);
    const a = checkArgs(t.input, args ?? {});
    if (t.scope === "member" && ctx.user) a.user = ctx.user; // a viewer only ever sees their own dweller
    return t.run(a, ctx);
  }
}

/** Minimal JSON Schema check for the subset tools use; fills defaults. Throws ToolError with a plain message. */
export function checkArgs(s: Schema, args: unknown): Record<string, any> {
  if (typeof args !== "object" || args === null || Array.isArray(args)) throw new ToolError("arguments must be an object");
  const a: Record<string, any> = { ...(args as Record<string, any>) };
  for (const k of s.required ?? []) if (a[k] === undefined || a[k] === null) throw new ToolError(`missing argument: ${k}`);
  for (const [k, v] of Object.entries(a)) {
    const p = s.properties[k];
    if (!p) {
      if (s.additionalProperties === false) throw new ToolError(`unknown argument: ${k}`);
      continue;
    }
    if (v === undefined) continue;
    const ok =
      p.type === "integer" ? Number.isInteger(v) :
      p.type === "number" ? typeof v === "number" && Number.isFinite(v) :
      p.type === "array" ? Array.isArray(v) :
      p.type === "object" ? typeof v === "object" && v !== null && !Array.isArray(v) :
      typeof v === p.type;
    if (!ok) throw new ToolError(`${k} must be ${p.type === "integer" ? "an integer" : `a ${p.type}`}`);
    if (p.enum && !p.enum.includes(v)) throw new ToolError(`${k} must be one of: ${p.enum.join(", ")}`);
    if (p.minimum !== undefined && v < p.minimum) throw new ToolError(`${k} must be at least ${p.minimum}`);
    if (p.maximum !== undefined && v > p.maximum) throw new ToolError(`${k} must be at most ${p.maximum}`);
  }
  for (const [k, p] of Object.entries(s.properties)) if (a[k] === undefined && p.default !== undefined) a[k] = p.default;
  return a;
}

// ---- game helpers -------------------------------------------------------------------------------------------
// script.eval ack data (stage-protocol.md): {type: number/form/string/array/invalid, num?, form_id? (hex), form_type?, str?}
export interface EvalData { type: string; num?: number; form_id?: string; form_type?: number; str?: string; /** VaultStage 0.6.1: the form's address in game memory */ addr?: string }
/** npc.detection ack data (VaultStage 0.4.0, stage-protocol.md): an actor's raw detection records. */
export interface DetectionRecord { form_id: string; level: number; value: number; pos: (number | null)[]; time: number | null; los: boolean }
export interface DetectionData { us: number; process: number; detected: DetectionRecord[]; detecting: DetectionRecord[] }
/** scene.snapshot ack data (VaultStage 0.7.0): one main-thread C++ pass over every high-process actor. */
export interface SnapshotActor {
  form_id: string; form_type: number; base_id: string | null; cell_id: string | null;
  pos: (number | null)[]; heading: number | null; life_state: number; dead: boolean;
  in_combat: boolean; combat_target: string | null; killer: string | null;
  weapon_drawn: boolean; sit_sleep: number; package_id: string | null; sneaking: boolean;
  hp: number | null; hp_max: number | null; perception: number | null; sneak: number | null;
  limbs: (number | null)[]; dead_seen: string[]; detected: DetectionRecord[];
}
export interface SnapshotData { us: number; count: number; actors: SnapshotActor[] }
/** line.follow ack data (VaultStage 0.7.0): 60 Hz in-engine head-following HUD tile projection. */
export interface LineFollowArgs { tile: string; actor: string; head_z?: number; ui_w?: number; ui_h?: number; wrap_w?: number; tile_h?: number; gap?: number; ms?: number }
export interface LineFollowData { following: boolean; on_screen: boolean; why?: string; x: number | null; y: number | null; sx: number | null; sy: number | null; sz: number | null }
/** nav.cover ack data (VaultStage 0.8.0): live NavMeshTriangle cover flags + nearest cover spots. */
export interface NavCoverArgs { actor?: string; x?: number; y?: number; z?: number; radius?: number; max?: number; threat_x?: number; threat_y?: number }
export interface NavCoverSpot { pos: (number | null)[]; dist: number | null; flags: string; cover_bits: string; edge_dir: (number | null)[]; faces_threat: boolean }
export interface NavCoverData { us: number; on_navmesh: boolean; tri: number; flags: string; cover_bits: string; has_cover: boolean; water: boolean; preferred: boolean; no_large: boolean; navmeshes: number; spots: NavCoverSpot[] }
/** nav.path ack data (VaultStage 0.8.0): side-effect-free A* pathing over live loaded NavMesh triangles. */
export interface NavPathArgs { from: [number, number, number]; to: [number, number, number]; max_nodes?: number }
export interface NavPathData { us: number; reachable: boolean; reason: string; dist: number | null; hops: number; water_crossed: boolean; navmeshes: number; waypoints: (number | null)[][] }
/** combat.cover ack data (VaultStage 0.8.0): live CombatCoverMap reservations + active CombatProcedureBeInCover state. */
export interface CombatCoverActor { form_id: string; proc_type: number; procedure: string; cover_state?: string; cover_pos?: (number | null)[]; fire_pos?: (number | null)[] }
export interface CombatCoverData { us: number; reserved_count: number; actors: CombatCoverActor[] }
export interface Game {
  eval(expr: string): Promise<{ ok: boolean; err?: string; data?: EvalData }>;
  run(line: string): Promise<{ ok: boolean; err?: string }>;
  /** VaultStage 0.4.0+; an older plugin answers unknown_command. */
  detection?(expr: string): Promise<{ ok: boolean; err?: string; data?: DetectionData }>;
  /** VaultStage 0.7.0+; bulk read of all high-process actors in < 2 ms. */
  snapshot?(detect?: boolean): Promise<{ ok: boolean; err?: string; data?: SnapshotData }>;
  /** VaultStage 0.7.0+; 60 Hz head-following HUD subtitle tile in OnMainGameLoop. */
  lineFollow?(args: LineFollowArgs): Promise<{ ok: boolean; err?: string; data?: LineFollowData }>;
  lineClear?(args?: { tile?: string; hidden?: boolean }): Promise<{ ok: boolean; err?: string }>;
  /** VaultStage 0.8.0+; live NavMesh cover, side-effect-free A* pathing, and CombatCoverMap reader. */
  navCover?(args: NavCoverArgs): Promise<{ ok: boolean; err?: string; data?: NavCoverData }>;
  navPath?(args: NavPathArgs): Promise<{ ok: boolean; err?: string; data?: NavPathData }>;
  combatCover?(): Promise<{ ok: boolean; err?: string; data?: CombatCoverData }>;
}

/** Form type codes, xNVSE GameForms.h `enum FormType` (FalloutNV 1.4.0.525). Only the ones a ref's base can be. */
export const FORM_TYPES: Record<number, string> = {
  0x0d: "sound", 0x15: "activator", 0x16: "talking activator", 0x17: "terminal", 0x18: "armor", 0x19: "book", 0x1a: "clothing",
  0x1b: "container", 0x1c: "door", 0x1d: "ingredient", 0x1e: "light", 0x1f: "misc item", 0x20: "static",
  0x21: "static collection", 0x22: "movable static", 0x23: "placeable water", 0x24: "grass", 0x25: "tree", 0x26: "flora",
  0x27: "furniture", 0x28: "weapon", 0x29: "ammo", 0x2a: "npc", 0x2b: "creature", 0x2c: "leveled creature",
  0x2d: "leveled npc", 0x2e: "key", 0x2f: "aid item", 0x30: "idle marker", 0x31: "note", 0x33: "projectile",
  0x34: "leveled item", 0x3a: "ref", 0x3b: "actor ref", 0x3c: "creature ref", 0x3d: "projectile", 0x3e: "projectile",
  0x3f: "projectile", 0x40: "projectile", 0x55: "form list", 0x67: "weapon mod", 0x6c: "casino chips",
  0x73: "caravan card", 0x74: "caravan money",
};
export const formTypeName = (t: number | undefined) => (t === undefined ? "?" : FORM_TYPES[t] ?? `type 0x${t.toString(16)}`);

/** An expression that names a runtime ref: scripts can't use FF00131C literally, BuildRef works (S-02, 2026-11-26). */
export function refExpr(formIdHex: string): string {
  const id = parseInt(formIdHex, 16);
  if (!Number.isFinite(id)) throw new ToolError(`not a form id: ${formIdHex}`);
  return `(BuildRef ${id >>> 24} ${id & 0xffffff})`;
}

export async function evalNum(g: Game, expr: string): Promise<number> {
  const a = await g.eval(expr);
  const n = Number(a.data?.num);
  if (!a.ok || !Number.isFinite(n)) throw new ToolError(`${expr}: ${a.err ?? "no number"}`);
  return n;
}
export async function evalStr(g: Game, expr: string): Promise<string | null> {
  const a = await g.eval(expr);
  if (!a.ok || a.data?.type !== "string") return null;
  const v = String(a.data.str ?? "");
  return v === "<no name>" ? "" : v; // GetName's answer for things without a name (statics, markers), seen 2026-11-27
}
export async function evalForm(g: Game, expr: string): Promise<{ id: string; type: number; addr?: string } | null> {
  const a = await g.eval(expr);
  return a.ok && a.data?.type === "form" && a.data.form_id ? { id: a.data.form_id.toUpperCase(), type: Number(a.data.form_type), addr: a.data.addr } : null;
}
/** Run async jobs a few at a time (each eval is a file round trip of ~30 ms; acks come back per frame). */
export async function inBatches<T, R>(items: T[], size: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(f))));
  return out;
}

export interface RefInfo {
  ref: string; // runtime form id, hex
  expr: string; // use this in game_eval, e.g. "(BuildRef 0 1234).GetDisabled"
  kind: string; // the base object's type in words
  base: string | null; // base object form id
  editorId: string | null; // the base's editor ID, when the game kept it
  name: string | null; // display name, when it has one (statics usually don't)
  pos: { x: number; y: number; z: number } | null;
  dist: number | null; // from the player
  disabled: boolean | null; // disabled refs are listed too (a Goodsprings settler, 2026-11-27)
}

/**
 * Refs in the player's cell within `radius` of the player (xNVSE GetRefs: form type 0 = any, depth 0 = this cell;
 * Commands_MiscRef.cpp GetRefs_Execute measures max distance from the calling ref). Closest first.
 * Unproven in game until the first call (2026-11-27): which fields come back for statics is the question.
 */
export async function refsNear(g: Game, o: { radius: number; limit: number; depth: number }): Promise<{ total: number; refs: RefInfo[] }> {
  const list = `(player.GetRefs 0 ${o.depth} 0 ${o.radius})`;
  const total = await evalNum(g, `ar_Size ${list}`);
  const idx = [...Array(Math.max(0, Math.min(total, 400))).keys()];
  const ids = (await inBatches(idx, 24, (i) => evalForm(g, `${list}[${i}]`))).filter((x): x is { id: string; type: number } => !!x);
  const unique = [...new Map(ids.map((r) => [r.id, r])).values()];
  const withDist = await inBatches(unique, 24, async (r) => ({ ...r, dist: await evalNum(g, `${refExpr(r.id)}.GetDistance player`).catch(() => NaN) }));
  withDist.sort((a, b) => (Number.isFinite(a.dist) ? a.dist : 1e9) - (Number.isFinite(b.dist) ? b.dist : 1e9));
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const refs = await inBatches(withDist.slice(0, o.limit), 12, async (r): Promise<RefInfo> => {
    const e = refExpr(r.id);
    const [base, name, editorId, x, y, z, off] = await Promise.all([
      evalForm(g, `${e}.GetBaseObject`),
      evalStr(g, `GetName ${e}`),
      evalStr(g, `GetEditorID (${e}.GetBaseObject)`), // the form as an argument, like GetEditorID (player.GetParentCell)
      evalNum(g, `${e}.GetPos X`).catch(() => NaN),
      evalNum(g, `${e}.GetPos Y`).catch(() => NaN),
      evalNum(g, `${e}.GetPos Z`).catch(() => NaN),
      evalNum(g, `${e}.GetDisabled`).catch(() => NaN),
    ]);
    return {
      ref: r.id, expr: e, kind: formTypeName(base?.type ?? r.type), base: base?.id ?? null, editorId: editorId || null, name: name || null,
      pos: [x, y, z].every(Number.isFinite) ? { x: r1(x), y: r1(y), z: r1(z) } : null,
      dist: Number.isFinite(r.dist) ? Math.round(r.dist) : null,
      disabled: Number.isFinite(off) ? off === 1 : null,
    };
  });
  return { total, refs };
}
