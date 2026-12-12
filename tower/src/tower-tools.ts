// The tools Tower offers (served over MCP by mcp.ts; the companion site will use the member ones later).
// server.ts owns the objects and passes them in as Deps, so this file only describes and wires tools.

import * as fs from "node:fs";
import * as path from "node:path";
import { Toolbox, ToolError, type Game, type Tool, evalNum, evalStr, evalForm, refExpr, refsNear, formTypeName } from "./tools.ts";
import type { Vault } from "./vault.ts";
import { perceive, describe, scene, navNearest, procedureName } from "./perception.ts";
import { line as worldLine, type WorldLog, type WorldEntry } from "./world-events.ts";
import { brief as pairBrief, type Bench, type Run } from "./bench.ts";
import { packet, think } from "./mind.ts";
import { readInputs, readSettings, explain, detect, radius, type Settings } from "./detect.ts";
import { awareness, awarenessText } from "./awareness.ts";
import { line as memLine, type LogEntry } from "./perception-log.ts";
import { type Vision, spend } from "./vision.ts";
import type { Speech } from "./speech.ts";
import type { Lines } from "./line.ts";
import type { Settle } from "./settle.ts";
import { type World, siteLine } from "./places.ts";
import type { CharacterMemory } from "./memory-db.ts";
import { listSigns, SIGN_IDS } from "./persona.ts";
import { formatBuildSheet, listBuildPackages } from "./builds.ts";
import { executeAction, GESTURES } from "./direct.ts";
import { type FirefightManager, formatRun, PRESET_NAMES } from "./firefight.ts";

export interface Deps {
  game: Game;
  /** What NPCs said, overheard lines, deaths (VaultStage 0.5.0). Optional so tests can leave it out. */
  world?: WorldLog;
  /** The perception bench (B-01). Optional so tests can leave it out. */
  bench?: Bench;
  /** Pooled, zero-MarkForDelete choreographed firefight runner (firefight.ts). Optional so tests can leave it out. */
  firefight?: FirefightManager;
  /** tower/data/openrouter.json: {key, model}, filled in by the host (npc_mind). */
  mindConfig?: string;
  /** The perception log: what each actor noticed, saw and lost track of (perception-log.ts). Optional so tests can leave it out. */
  memory?: {
    of(ref: string | undefined, limit: number, since?: string): LogEntry[];
    watch(o: { on?: boolean; scope?: string; radius?: number; every?: number; limit?: number; resetCost?: boolean }): Record<string, unknown>;
    /** witness.ts counters (events seen, skipped, written, last error) */
    witness?(): Record<string, unknown>;
  };
  /** The newest (or a named) crash log checked against the references we made (lifecycle.ts). */
  crashCheck?(which?: string): { file: string | null; text: string };
  /** Member NPCs' vision (vision.ts) and the cached looks the packet uses. */
  vision?: Vision;
  looks?: { actor(ref: string): string | null; place(key: string): string | null };
  /** When members speak (speech.ts) and their lines above their heads (line.ts). */
  speech?: Speech;
  lines?: Lines;
  /** Persistent SQLite character memory & relationships (memory-db.ts). */
  charMem?: CharacterMemory;
  /** Has the game settled, has the host pressed the ready key (settle.ts). */
  settle?: Settle;
  /** VaultStage 0.6.2 mem.trace: heap 0 checked after every command (and each frame), to find what breaks it. */
  memTrace?(on: boolean, frames: boolean, commands: boolean): Promise<{ ok: boolean; err?: string; data?: unknown }>;
  /** Tower's own map of the Mojave (places.ts) and moving the player on it. */
  places?: { world(): World | null; goto(t: { x: number; y: number; heading?: number }): Promise<{ text: string; data: Record<string, unknown> }> };
  gameUp(): boolean;
  stage(): Record<string, unknown>;
  brief(): string;
  events(since: number, waitS: number): Promise<{ last: number; events: unknown[] }>;
  vault: Vault;
  rules(): unknown;
  cam: {
    state(): Record<string, unknown>;
    toggle(by: string): Promise<string>;
    overhead(o: { back?: number; up?: number; pitch?: number; fov?: number }): Promise<string>;
    leap(): Promise<string>;
    mark(by: string): Promise<{ mark: any; text: string }>;
    marksFile: string;
    marksDir: string;
  };
  /** Print Screen in the game (only while it's the front window) and a JPEG at `out`. */
  shot(out: string): Promise<{ ok: boolean; err?: string }>;
  snapsDir: string;
  note(text: string, by: string): unknown;
}

const NO_ARGS = { type: "object" as const, properties: {}, additionalProperties: false };
const jpeg = (file: string) => ({ mime: "image/jpeg", base64: fs.readFileSync(file).toString("base64") });

export function buildTools(d: Deps): Toolbox {
  const g = d.game;
  const world = (): World => {
    const w = d.places?.world();
    if (!w) throw new ToolError("no world map: run tools/places/world-map.py <FalloutNV.esm> tower/data");
    return w;
  };
  /** A map marker by name, or x/y, or (if allowed) the player's own spot. */
  const target = async (a: { place?: string; x?: number; y?: number }, w: World, playerOk: boolean) => {
    if (a.place) {
      const m = w.find(a.place);
      if (!m) throw new ToolError(`no map marker called "${a.place}"`);
      return { x: m.x, y: m.y, label: m.name };
    }
    if (a.x !== undefined && a.y !== undefined) return { x: Number(a.x), y: Number(a.y), label: `${Math.round(a.x)}, ${Math.round(a.y)}` };
    if (!playerOk) throw new ToolError("give place, or x and y");
    needGame();
    const [x, y] = await Promise.all(["player.GetPos X", "player.GetPos Y"].map((e) => evalNum(g, e)));
    return { x, y, label: "the player" };
  };
  let settingsCache: { at: number; s: Settings } | null = null;
  const needGame = () => { if (!d.gameUp()) throw new ToolError("the game isn't connected (start it with VaultStage, load a save)"); };
  const game = (t: Omit<Tool, "needsGame">): Tool => ({ ...t, needsGame: true, run: async (a, c) => { needGame(); return t.run(a, c); } });

  const tools: Tool[] = [
    // ---- Tower ----
    {
      name: "tower_brief", title: "Situation report", scope: "host", readOnly: true, input: NO_ARGS,
      description: "Plain-text report: the game link (connected, state, fps), chat, the Vault by tier, recent missions, OBS, recent alerts. Start here.",
      run: async () => ({ text: d.brief() }),
    },
    {
      name: "tower_events", title: "Event feed", scope: "host", readOnly: true,
      description: "Tower's event feed after a sequence number: stage events (state changes, keys, mission events), Tower actions, alerts, camera marks. Pass the returned `last` as `since` next time; `wait` long-polls up to that many seconds for something new.",
      input: { type: "object", properties: { since: { type: "integer", minimum: 0, default: 0 }, wait: { type: "integer", minimum: 0, maximum: 55, default: 0 } }, additionalProperties: false },
      run: async (a) => { const r = await d.events(a.since, a.wait); return { text: `${r.events.length} events, last ${r.last}`, data: r }; },
    },
    {
      name: "tower_note", title: "Add a note", scope: "host", readOnly: false,
      description: "Add a note to Tower's recorder (attached to the current mission, if any).",
      input: { type: "object", properties: { text: { type: "string" } }, required: ["text"], additionalProperties: false },
      run: async (a, c) => ({ text: "noted", data: { note: d.note(String(a.text).slice(0, 2000), c.by) as any } }),
    },

    // ---- game ----
    {
      name: "game_status", title: "Game link status", scope: "host", readOnly: true, input: NO_ARGS,
      description: "Whether the game is connected through VaultStage: installed, alive, state (BOOT, LOADING, VAULT, ...), the last heartbeat (fps, boot id) and the handshake (versions, loaded plugins).",
      run: async () => { const s = d.stage(); return { text: `stage ${s.alive ? "connected" : "not connected"}, state ${s.state}`, data: s }; },
    },
    game({
      name: "game_eval", title: "Evaluate a script expression", scope: "host", readOnly: false,
      input: { type: "object", properties: { expr: { type: "string", description: "One xNVSE expression, e.g. player.GetPos X, GetName (player.GetParentCell), (BuildRef 0 1234).GetDisabled" } }, required: ["expr"], additionalProperties: false },
      description: "Evaluate one script expression in the running game (xNVSE compiler; vanilla, JIP LN, JohnnyGuitar, ShowOff and lStewieAl's commands are loaded). Returns number, form (hex id + form type), string, array (no elements; index it, e.g. (expr)[0]) or 'does not compile'. Runtime refs must be named (BuildRef mod index) in expressions, not as FF001234. Functions with side effects do run.",
      run: async (a) => {
        const r = await g.eval(String(a.expr));
        if (!r.ok) throw new ToolError(`${a.expr}: ${r.err}`);
        const v = r.data!;
        const text = v.type === "number" ? String(v.num) : v.type === "string" ? JSON.stringify(v.str ?? "") : v.type === "form" ? `form ${v.form_id} (${formTypeName(v.form_type)})` : v.type;
        return { text, data: v as any };
      },
    }),
    game({
      name: "game_run", title: "Run a console line", scope: "host", readOnly: false,
      input: { type: "object", properties: { line: { type: "string", description: "A console/script line, e.g. player.moveto SunnyRef, tfc, setgs fJumpFallHeightMin 600" }, check: { type: "boolean", default: false, description: "Also evaluate it as an expression first so an unknown command fails. Careful: evaluating RUNS the line, so with check it runs twice (toggles like tdetect or tfc cancel out)" } }, required: ["line"], additionalProperties: false },
      description: "Run one console line in the game (main thread), once. The game acks even an unknown command, so a misspelled line does nothing without an error; check what it changed. Console lines accept runtime ref ids directly (FF001234.Disable). Don't save the game.",
      run: async (a) => {
        const line = String(a.line);
        if (/^\s*(save|qqq|quitgame)\b/i.test(line)) throw new ToolError("refused: saving or quitting the game goes through the host");
        if (a.check) {
          const c = await g.eval(line);
          if (!c.ok && c.err === "does not compile") throw new ToolError(`the game doesn't know: ${line} (send check: false to run it anyway)`);
        }
        const r = await g.run(line);
        if (!r.ok) throw new ToolError(`${line}: ${r.err}`);
        return { text: `ran: ${line}` };
      },
    }),
    game({
      name: "game_player", title: "Where the player is", scope: "host", readOnly: true, input: NO_ARGS,
      description: "The player: position, heading, health, the cell (name and editor ID), inside or out, and the ceiling height above the feet (a ray straight up; null outside or with nothing above).",
      run: async () => {
        const [x, y, z, heading, inside, health] = await Promise.all(["player.GetPos X", "player.GetPos Y", "player.GetPos Z", "player.GetAngle Z", "player.IsInInterior", "player.GetAV Health"].map((e) => evalNum(g, e)));
        const [cell, cellId] = await Promise.all([evalStr(g, "GetName (player.GetParentCell)"), evalStr(g, "GetEditorID (player.GetParentCell)")]);
        const top = z + 5000;
        // nothing hit comes back as ~0.001, not 0 (outside in Goodsprings, 2026-11-27)
        const hit = await evalNum(g, `GetP2PRayCastRange ${x.toFixed(1)} ${y.toFixed(1)} ${(z + 10).toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)} ${top.toFixed(1)}`).catch(() => 0);
        const r1 = (v: number) => Math.round(v * 10) / 10;
        const data = { pos: { x: r1(x), y: r1(y), z: r1(z) }, heading: r1(heading), health: r1(health), cell, cellId, inside: inside === 1, ceilingAboveFeet: hit >= 1 ? Math.round(top - hit - z) : null };
        return { text: `${cell || cellId || "?"} (${data.inside ? "inside" : "outside"}) at ${data.pos.x}, ${data.pos.y}, ${data.pos.z}`, data };
      },
    }),
    game({
      name: "game_refs_near", title: "What's around the player", scope: "host", readOnly: true,
      input: {
        type: "object",
        properties: {
          radius: { type: "number", minimum: 1, maximum: 20000, default: 1000, description: "Game units from the player (about 70 to a metre; a room is a few hundred)" },
          limit: { type: "integer", minimum: 1, maximum: 200, default: 40, description: "Closest N" },
          depth: { type: "integer", minimum: 0, maximum: 2, default: 0, description: "Outside: also scan this many cells around the player's cell" },
        },
        additionalProperties: false,
      },
      description: "References (placed objects and actors) near the player, closest first: what kind of thing (static, furniture, door, npc, ...), base object id, editor ID and name when the game kept them, position, distance, disabled (disabled refs are listed too). Each has an `expr` to use in game_eval or game_ref. This is engine data, not meaning: a fence is a static with a position, and statics usually have no name.",
      run: async (a) => {
        const r = await refsNear(g, { radius: a.radius, limit: a.limit, depth: a.depth });
        const kinds: Record<string, number> = {};
        for (const x of r.refs) kinds[x.kind] = (kinds[x.kind] ?? 0) + 1;
        return { text: `${r.total} refs within ${a.radius}; closest ${r.refs.length}: ${Object.entries(kinds).map(([k, n]) => `${n} ${k}`).join(", ")}`, data: r };
      },
    }),
    game({
      name: "game_ref", title: "One reference in detail", scope: "host", readOnly: true,
      input: { type: "object", properties: { ref: { type: "string", description: "Runtime form id in hex, e.g. 0010A2B3 or FF00131C" } }, required: ["ref"], additionalProperties: false },
      description: "One reference: kind, base object, name, editor ID, position, distance, disabled; for actors also health, dead, in combat, combat target, current AI package (editor ID) and procedure (by name), and whether the player and the actor have line of sight to each other. Fields the game won't answer come back null.",
      run: async (a) => {
        const e = refExpr(String(a.ref));
        const num = (x: string) => evalNum(g, x).catch(() => null);
        const base = await evalForm(g, `${e}.GetBaseObject`);
        if (!base) throw new ToolError(`no such ref: ${a.ref}`);
        const kind = formTypeName(base.type);
        const out: Record<string, unknown> = {
          ref: String(a.ref).toUpperCase(), expr: e, kind, base: base.id,
          name: (await evalStr(g, `GetName ${e}`)) || null, editorId: (await evalStr(g, `GetEditorID (${e}.GetBaseObject)`)) || null,
          pos: { x: await num(`${e}.GetPos X`), y: await num(`${e}.GetPos Y`), z: await num(`${e}.GetPos Z`) },
          angle: await num(`${e}.GetAngle Z`), dist: await num(`${e}.GetDistance player`), disabled: (await num(`${e}.GetDisabled`)) === 1,
        };
        if (base.type === 0x2a || base.type === 0x2b) {
          const tgt = await evalForm(g, `${e}.GetCombatTarget`);
          Object.assign(out, {
            health: await num(`${e}.GetAV Health`), dead: await num(`${e}.GetDead`), inCombat: await num(`${e}.IsInCombat`), combatTarget: tgt && !/^0+$/.test(tgt.id) ? tgt.id : null,
            // the package by editor ID: GetCurrentAIPackage's number doesn't follow the engine's package enum (36 for
            // sandbox packages, 2026-11-28); procedures are named from JIP's eProcedure (perception.ts)
            package: (await evalStr(g, `GetEditorID (${e}.GetCurrentPackage)`)) || null, procedure: procedureName(await num(`${e}.GetCurrentAIProcedure`)),
            playerSeesIt: await num(`player.GetLOS ${e}`), itSeesPlayer: await num(`${e}.GetLOS player`),
          });
        }
        return { text: `${out.name || out.editorId || kind} (${out.ref}), ${out.dist ?? "?"} from the player`, data: out };
      },
    }),
    game({
      name: "game_screenshot", title: "Screenshot of the game", scope: "host", readOnly: true,
      input: { type: "object", properties: { label: { type: "string", description: "Short tag for the file name" } }, additionalProperties: false },
      description: "What the game shows right now, as a 1920-wide JPEG copied from the game window (only while the game is the front window: it does not render in the background). Kept in tower/data/snaps/.",
      run: async (a) => {
        fs.mkdirSync(d.snapsDir, { recursive: true });
        const tag = String(a.label ?? "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
        const file = path.join(d.snapsDir, `game-${new Date().toISOString().slice(0, 19).replace(/[-:]/g, "")}${tag ? "-" + tag : ""}.jpg`);
        const r = await d.shot(file);
        if (!r.ok) throw new ToolError(`no screenshot: ${r.err}`);
        return { text: `screenshot ${path.basename(file)}`, data: { file }, images: [jpeg(file)] };
      },
    }),

    // ---- perception (perception.ts; wiki/perception.md) ----
    game({
      name: "npc_perception", title: "What one NPC perceives", scope: "host", readOnly: true,
      input: { type: "object", properties: { ref: { type: "string", description: "The actor's runtime form id in hex (from npc_scene or game_refs_near)" }, max: { type: "integer", minimum: 1, maximum: 40, default: 12, description: "At most this many actors per list" } }, required: ["ref"], additionalProperties: false },
      description: "One actor's senses right now, from the engine: whether the game is running its senses (only fully processed actors detect anything), what it's doing (package editor ID, AI procedure by name, combat, fleeing, sneaking), whether it detects the player (the engine's detection value, line of sight both ways, how far it would turn to face them), who it detects and who detects it, its combat targets and allies, the light on it, and whether it stands on navmesh. Detection changes second to second: a snapshot. Not available: hearing, where it believes a target is, cover.",
      run: async (a) => { const p = await perceive(g, String(a.ref), { max: a.max }); return { text: describe(p), data: p as any }; },
    }),
    game({
      name: "npc_why", title: "Why an NPC does or doesn't detect someone", scope: "host", readOnly: true,
      input: { type: "object", properties: {
        observer: { type: "string", description: "Runtime form id (hex) of the one perceiving" },
        target: { type: "string", description: "Runtime form id (hex) of the one perceived; 00000014 = the player" },
      }, required: ["observer", "target"], additionalProperties: false },
      description: "The engine's detection formula (read from fnv_decomp, confirmed in game: wiki/detection-formula.md) applied to two actors right now: predicted value next to the engine's own, the state (seen above 0, noticed above -20, else unaware), why (line of sight, view cone, light, Perception, sneaking, in combat, invisible), each term's share, and how far 'noticed' and 'seen' reach with everything else held. Moving/running and armor penalty aren't read (assumed still, 0). Use it to explain or predict who will notice whom.",
      run: async (a) => {
        if (!settingsCache || Date.now() - settingsCache.at > 300_000) settingsCache = { at: Date.now(), s: await readSettings(g) };
        const live = await readInputs(g, String(a.observer).toUpperCase(), String(a.target).toUpperCase());
        const r = detect(live.inputs, settingsCache.s);
        return { text: explain(live, settingsCache.s), data: { ...live, formula: r.value, state: r.state, parts: r.parts,
          noticedOutTo: radius(live.inputs, "noticed", settingsCache.s), seenOutTo: radius({ ...live.inputs, los: true, inCone: true }, "seen", settingsCache.s) } as any };
      },
    }),
    game({
      name: "npc_awareness", title: "Who sees, notices or is unaware of whom", scope: "host", readOnly: true,
      input: { type: "object", properties: {
        refs: { type: "array", items: { type: "string" }, description: "Runtime form ids (hex) to compare; default: the fully processed actors near the player" },
        radius: { type: "number", minimum: 100, maximum: 8000, default: 4000 }, limit: { type: "integer", minimum: 2, maximum: 12, default: 8 },
      }, additionalProperties: false },
      description: "For a group of actors at once: who each one sees (value above 0), notices (above -20) or is unaware of, from the engine's detection formula (detect.ts) checked against the engine's own value per pair; each actor's Perception, how far it notices anyone (any direction) and sees a standing target in daylight (in its view cone), whether it is in combat or sneaking. Disagreements are listed. Use npc_why for one pair in depth.",
      run: async (a) => {
        if (!settingsCache || Date.now() - settingsCache.at > 300_000) settingsCache = { at: Date.now(), s: await readSettings(g) };
        const w = await awareness(g, { refs: a.refs, radius: a.radius, limit: a.limit, settings: settingsCache.s });
        return { text: awarenessText(w), data: w as any };
      },
    }),
    {
      name: "crash_check", title: "Did a crash touch something we made?", scope: "host", readOnly: true,
      input: { type: "object", properties: { which: { type: "string", description: "Part of a crash log's file name (e.g. 2026-12-05-11-33); default the newest" } }, additionalProperties: false },
      description: "Reads the newest CrashLogger log in the game folder and checks every register and stack value against the addresses of the references the bench made, disabled or deleted (tower/data/ref-lifecycle.jsonl, VaultStage 0.6.1+). Says which of ours a pointer falls inside, with its history, and which runtime refs (FF...) the log names. Works without the game.",
      run: async (a) => {
        if (!d.crashCheck) throw new ToolError("crash check isn't wired in");
        const r = d.crashCheck(a.which);
        return { text: r.text, data: r as any };
      },
    },
    {
      name: "member", title: "Give an NPC the member kit", scope: "host", readOnly: false,
      input: { type: "object", properties: { ref: { type: "string" }, on: { type: "boolean", default: true } }, required: ["ref"], additionalProperties: false },
      description: "Marks an NPC as a member's: while the perception watcher runs, each person it sees for the first time (or who changed: gear, injuries, death) is described from the stream camera by the vision model, and its packet shows those looks for people it sees now. Returns the members.",
      run: async (a) => {
        if (!d.vision) throw new ToolError("vision isn't wired in");
        const id = String(a.ref).toUpperCase();
        if (a.on === false) d.vision.members.delete(id); else d.vision.members.add(id);
        return { text: `members: ${[...d.vision.members].join(", ") || "none"}`, data: { members: [...d.vision.members] } as any };
      },
    },
    {
      name: "game_settled", title: "Has the game settled (and is the host ready)?", scope: "host", readOnly: true,
      input: { type: "object", properties: { readySince: { type: "number", description: "Epoch ms: count the host's ready key only if pressed after this (a job passes its own start)" }, claim: { type: "boolean", description: "Take the press: ready is true for the first job that claims a given press, false for any other" } }, additionalProperties: false },
      description: "One read of the game's state: a save loaded and running, no menu or pop-up open (MenuMode), not crossing a load door, controls not locked, and the frame rate steady at full speed for the last 5 reads in a row (reads close together). Also whether the host pressed the ready key (F8) in the game. A waiting job polls this every couple of seconds: F8 starts its test at once (the host has judged the game settled); a test Tower starts on its own waits for settled instead. Reads nothing from the game while it's loading.",
      run: async (a) => {
        if (!d.settle) throw new ToolError("settle isn't wired in");
        const v = await d.settle.read(), since = Number(a.readySince ?? 0), ra = d.settle.readyAt;
        let ready = ra !== null && ra >= since;
        if (ready && a.claim) { if (d.settle.claimedAt === ra) ready = false; else d.settle.claimedAt = ra; }
        return { text: `settled: ${v.settled ? "yes" : "no"}${v.why.length ? ` (${v.why.join("; ")})` : ""}; ready key: ${ready ? `pressed at ${new Date(ra!).toISOString().slice(11, 19)}` : "not pressed yet"}`,
          data: { settled: v.settled, ready, readyAt: ra, streak: v.streak, why: v.why, sample: v.sample } as any };
      },
    },
    game({
      name: "scene_snapshot", title: "Bulk high-process actor snapshot", scope: "host", readOnly: true,
      input: { type: "object", properties: { detect: { type: "boolean", default: true, description: "Include each actor's detection records (default true)" } }, additionalProperties: false },
      description: "VaultStage 0.7.0: one main-thread C++ read of every high-process actor (position, heading, hp, limbs, combat target, weapon drawn, sit/sleep, sneaking, package id, dead_seen corpses, and detection records) in < 2 ms.",
      run: async (a) => {
        if (!d.game.snapshot) throw new ToolError("scene.snapshot isn't wired in");
        const r = await d.game.snapshot(a.detect !== false);
        if (!r.ok || !r.data) throw new ToolError(`scene.snapshot: ${r.err ?? "failed"}`);
        const lines = r.data.actors.map((x) => {
          const fl = [x.dead ? "DEAD" : `hp ${Math.round(x.hp ?? 0)}/${Math.round(x.hp_max ?? 0)}`, x.in_combat ? `fighting ${x.combat_target ?? "?"}` : null,
            x.weapon_drawn ? "weapon-out" : null, x.sneaking ? "sneak" : null, x.dead_seen.length ? `bodies:${x.dead_seen.length}` : null,
            `det:${x.detected.length}`].filter(Boolean).join(", ");
          return `${x.form_id} (${x.form_type === 60 ? "creature" : "npc"}, base ${x.base_id ?? "?"}): ${fl}`;
        });
        return { text: `${r.data.count} high-process actors in ${r.data.us} us\n${lines.join("\n")}`, data: r.data as any };
      },
    }),
    game({
      name: "nav_cover", title: "Live engine NavMesh cover flags & nearest cover spots", scope: "host", readOnly: true,
      input: {
        type: "object",
        properties: {
          actor: { type: "string", description: "Hex FormID of a high-process actor (reads its position & cell)" },
          x: { type: "number" }, y: { type: "number" }, z: { type: "number" },
          radius: { type: "number", default: 800, minimum: 64, maximum: 4000 },
          max: { type: "integer", default: 8, minimum: 1, maximum: 24 },
          threat_x: { type: "number" }, threat_y: { type: "number" },
        },
        additionalProperties: false,
      },
      description: "VaultStage 0.8.0: reads live loaded NavMeshTriangle cover bits (0x0FBE0000) around an actor or coordinate, reporting whether the current triangle has cover/water/preferred flags and the nearest tactical cover spots (prioritizing edges facing threat_x/threat_y when given).",
      run: async (a) => {
        if (!d.game.navCover) throw new ToolError("nav.cover isn't wired in");
        const r = await d.game.navCover(a as any);
        if (!r.ok || !r.data) throw new ToolError(`nav.cover: ${r.err ?? "failed"}`);
        const x = r.data;
        const head = `${x.on_navmesh ? `on navmesh tri ${x.tri} (cover=${x.has_cover ? x.cover_bits : "none"}${x.water ? ", water" : ""}${x.preferred ? ", preferred" : ""})` : "off navmesh"}; ${x.spots.length} cover spots across ${x.navmeshes} navmeshes in ${x.us} us`;
        const lines = x.spots.map((s, i) => `  ${i + 1}. (${Math.round(s.pos[0] ?? 0)}, ${Math.round(s.pos[1] ?? 0)}, ${Math.round(s.pos[2] ?? 0)}) dist=${Math.round(s.dist ?? 0)} bits=${s.cover_bits}${s.faces_threat ? " [faces threat]" : ""}`);
        return { text: [head, ...lines].join("\n"), data: x as any };
      },
    }),
    game({
      name: "nav_path", title: "Side-effect-free reachability & shortest NavMesh path", scope: "host", readOnly: true,
      input: {
        type: "object",
        properties: {
          from: { type: "array", items: { type: "number" }, description: "[x, y, z] start point" },
          to: { type: "array", items: { type: "number" }, description: "[x, y, z] goal point" },
          max_nodes: { type: "integer", default: 4096, minimum: 64, maximum: 16384 },
        },
        required: ["from", "to"],
        additionalProperties: false,
      },
      description: "VaultStage 0.8.0: runs A* over live loaded NavMesh triangles (including cross-cell boundary portals) without moving any actor or invoking AI task threads. Answers reachability, path length, triangle hops, water crossings, and waypoints in < 1 ms.",
      run: async (a) => {
        if (!d.game.navPath) throw new ToolError("nav.path isn't wired in");
        const r = await d.game.navPath(a as any);
        if (!r.ok || !r.data) throw new ToolError(`nav.path: ${r.err ?? "failed"}`);
        const x = r.data;
        const text = x.reachable
          ? `reachable in ${Math.round(x.dist ?? 0)} units (${x.hops} hops, ${x.waypoints.length} waypoints${x.water_crossed ? ", crosses water" : ""}, ${x.navmeshes} navmeshes, ${x.us} us)`
          : `unreachable (${x.reason}, ${x.navmeshes} navmeshes, ${x.us} us)`;
        return { text, data: x as any };
      },
    }),
    game({
      name: "combat_cover", title: "Live CombatCoverMap reservations & actor cover state", scope: "host", readOnly: true,
      input: NO_ARGS,
      description: "VaultStage 0.8.0: reads CombatManager::pCoverMap reservation count and every combating actor's active CombatProcedure (and CombatProcedureBeInCover state, cover position, and firing position).",
      run: async () => {
        if (!d.game.combatCover) throw new ToolError("combat.cover isn't wired in");
        const r = await d.game.combatCover();
        if (!r.ok || !r.data) throw new ToolError(`combat.cover: ${r.err ?? "failed"}`);
        const x = r.data;
        const lines = x.actors.map((a) => `  ${a.form_id}: ${a.procedure}${a.cover_state ? ` (${a.cover_state})` : ""}${a.cover_pos ? ` cover=(${Math.round(a.cover_pos[0] ?? 0)},${Math.round(a.cover_pos[1] ?? 0)},${Math.round(a.cover_pos[2] ?? 0)})` : ""}`);
        return { text: [`CombatCoverMap: ${x.reserved_count} reserved, ${x.actors.length} fighting actors in ${x.us} us`, ...lines].join("\n"), data: x as any };
      },
    }),
    game({
      name: "mem_trace", title: "Trace the game's main heap", scope: "host", readOnly: false,
      input: { type: "object", properties: { on: { type: "boolean" }, frames: { type: "boolean", description: "Check at the start of every frame (default true)" }, commands: { type: "boolean", description: "Check after every command (default true; false = once a frame only, near normal speed)" } }, required: ["on"], additionalProperties: false },
      description: "VaultStage 0.6.2: while on, heap 0 (the game's default heap) is checked after every command Tower sends and, with frames, at the start of every frame (~5 ms a check: slow, for diagnostic runs). The first failure is logged in VaultStage.log with the checks that passed just before it, and every check is a mem.heap event (with `after`). Off by default; a game restart turns it off.",
      run: async (a) => {
        if (!d.memTrace) throw new ToolError("mem.trace isn't wired in");
        const r = await d.memTrace(!!a.on, a.frames !== false, a.commands !== false);
        if (!r.ok) throw new ToolError(`mem.trace: ${r.err}`);
        return { text: `mem.trace ${a.on ? "on" : "off"}${a.on ? `, frames ${a.frames !== false ? "on" : "off"}, commands ${a.commands !== false ? "on" : "off"}` : ""}`, data: r.data as any };
      },
    }),
    {
      name: "map_place", title: "What is at a place on the map", scope: "host", readOnly: true,
      input: { type: "object", properties: { place: { type: "string", description: "A map marker's name (Goodsprings, Brooks Tumbleweed Ranch...)" }, x: { type: "number" }, y: { type: "number" } }, additionalProperties: false },
      description: "Tower's own map of the Mojave, read from FalloutNV.esm (tools/places/world-map.py): for a map marker by name, a point x/y, or (neither) where the player stands: where it is in words, the ground height, how uneven the ground is within 2,000 and 800, navmesh, height above water, tall statics and trees within 2,500, NPCs, creatures and load doors placed within 5,000, the nearest marker. Reads nothing from the game unless it needs the player's position.",
      run: async (a) => {
        const w = world();
        const p = await target(a, w, true);
        const r = w.read(p.x, p.y);
        if (!r) throw new ToolError(`${Math.round(p.x)}, ${Math.round(p.y)} is off the map`);
        const c = w.cellAt(p.x, p.y);
        return { text: `${p.label}: ${siteLine(r)}` + (c ? `\ncell ${c.gx},${c.gy}: markers ${c.markers.join(", ") || "none"}; NPCs ${c.actors.join(", ") || "none"}; creatures ${c.creatures.join(", ") || "none"}; load doors ${c.doors.join(", ") || "none"}` : ""), data: { ...r, cell: c } as any };
      },
    },
    {
      name: "map_sites", title: "Open places to stage a fight", scope: "host", readOnly: true,
      input: { type: "object", properties: { near: { type: "string", description: "A map marker's name to search around" }, x: { type: "number" }, y: { type: "number" }, within: { type: "number", description: "Only this far from near / x,y (game units)" }, limit: { type: "number" } }, additionalProperties: false },
      description: "Tower's own map: open, gentle, navmeshed ground away from towns and placed NPCs, creatures and load doors, out of the water, ranked (fewest tall statics, trees, residents and least relief first). Optionally near a marker or a point. Reads nothing from the game.",
      run: async (a) => {
        const w = world();
        const near = a.near || (a.x !== undefined && a.y !== undefined) ? await target({ place: a.near, x: a.x, y: a.y }, w, false) : null;
        const list = w.sites({ near: near ?? undefined, within: a.within, limit: Math.min(Number(a.limit ?? 8), 30) });
        return { text: list.length ? list.map((s, i) => `${i + 1}. score ${s.score}${s.from !== undefined ? `, ${s.from} away` : ""}: ${siteLine(s)}`).join("\n") : "no open place matched", data: { sites: list } as any };
      },
    },
    game({
      name: "player_goto", title: "Move the player to a place on the map", scope: "host", readOnly: false,
      input: { type: "object", properties: { place: { type: "string", description: "A map marker's name" }, x: { type: "number" }, y: { type: "number" }, heading: { type: "number", description: "Degrees, 0 = north" } }, additionalProperties: false },
      description: "Moves the player to a map marker or x/y in the Mojave, standing on the ground (Tower's map), with the engine's own move (JIP MoveToCell: a loading screen for a far move), and waits until the player is there. Normal camera only (cam_leap first). The spot becomes the camera's home (cam_overhead / cam_leap come back here).",
      run: async (a) => {
        if (!d.places) throw new ToolError("places aren't wired in");
        const w = world();
        const p = await target(a, w, false);
        const r = await d.places.goto({ x: p.x, y: p.y, heading: a.heading });
        return { text: `${p.label}: ${r.text}`, data: r.data as any };
      },
    }),
    {
      name: "npc_speech", title: "When members speak: settings and what happened", scope: "host", readOnly: false,
      input: { type: "object", properties: {
        on: { type: "boolean" }, coalesceMs: { type: "number" }, cooldownMs: { type: "number" }, showMs: { type: "number" }, staleMs: { type: "number" },
        limit: { type: "number", default: 40 } }, additionalProperties: false },
      description: "Members speak when something happens (a death they saw, being addressed, the first shot of a burst they heard, a face they see for the first time); cues within coalesceMs are answered together, a member waits cooldownMs between lines, old cues go stale. Shows the settings (and changes any given), cues waiting, and the latest cues and lines: what fired, with which cues, what was said, where it showed.",
      run: async (a) => {
        if (!d.speech) throw new ToolError("speech isn't wired in");
        for (const k of ["coalesceMs", "cooldownMs", "showMs", "staleMs"] as const) if (Number.isFinite(Number(a[k]))) d.speech.s[k] = Math.max(0, Number(a[k]));
        if (typeof a.on === "boolean") d.speech.s.on = a.on;
        const st = d.speech.status(), n = Math.min(300, Math.max(1, Number(a.limit ?? 40)));
        const rec = d.speech.recent.slice(-n).map((r) => r.event === "cue" || r.event === "stale" ? `${r.at.slice(11, 19)} ${r.ref} ${r.event} ${r.cue!.kind}: ${r.cue!.text}`
          : r.event === "fired" ? `${r.at.slice(11, 19)} ${r.ref} FIRED on ${r.cues!.map((c) => c.kind).join("+")} -> ${r.says ? `says "${r.says}" (${r.shown})` : "stays quiet"}; thinks: ${r.thought} (${r.ms} ms)`
          : `${r.at.slice(11, 19)} ${r.ref} error: ${r.err}`);
        const s = st.settings;
        return { text: [`speech ${s.on ? "on" : "off"}: coalesce ${s.coalesceMs} ms, cooldown ${s.cooldownMs} ms, shown ${s.showMs} ms, stale after ${s.staleMs} ms; waiting ${JSON.stringify(st.waiting)}`, ...rec].join("\n"), data: { ...st, recent: d.speech.recent.slice(-n) } as any };
      },
    },
    {
      name: "npc_address", title: "Speak to a member NPC", scope: "host", readOnly: false,
      input: { type: "object", properties: { ref: { type: "string" }, from: { type: "string", default: "a stranger" }, text: { type: "string" } }, required: ["ref", "text"], additionalProperties: false },
      description: "Someone (a chatter later; the host or a test now) says something to a member NPC: an 'addressed' cue, answered with the member's next line (npc_speech shows it).",
      run: async (a) => {
        if (!d.speech) throw new ToolError("speech isn't wired in");
        d.speech.address(String(a.ref), String(a.from ?? "a stranger"), String(a.text));
        return { text: `cue queued for ${String(a.ref).toUpperCase()}` };
      },
    },
    game({
      name: "npc_line", title: "Show a line above an NPC's head", scope: "host", readOnly: false,
      input: { type: "object", properties: { ref: { type: "string" }, text: { type: "string" }, secs: { type: "number", default: 5 } }, required: ["ref", "text"], additionalProperties: false },
      description: "Puts a line of text above an NPC's head in the game (60 Hz in-engine head-following on VaultStage 0.7.0+, static fallback on older plugins), for a few seconds.",
      run: async (a) => {
        if (!d.lines) throw new ToolError("lines aren't wired in");
        return { text: await d.lines.show(String(a.ref), String(a.text), Math.max(500, Number(a.secs ?? 5) * 1000)) };
      },
    }),
    game({
      name: "npc_direct", title: "Direct an NPC to perform a physical action", scope: "host", readOnly: false,
      input: { type: "object", properties: { ref: { type: "string" }, action: { type: "string", description: `Allowlisted verb: draw | holster | look <id> [head] | stop_look | gesture <${Object.keys(GESTURES).join("|")}> | walk_to <id> | run_to <id> | follow <id> | sandbox [id] | combat <id> | stop_combat | flee` } }, required: ["ref", "action"], additionalProperties: false },
      description: "Executes a safe, live-proven physical NPC action (draw/holster weapon, look/turn to face, play a Loose* gesture, walk/run/follow/sandbox, combat/flee).",
      run: async (a) => {
        const res = await executeAction(d.game, String(a.ref), String(a.action));
        if (!res) throw new ToolError(`rejected action "${a.action}" for ${a.ref}`);
        return { text: res };
      },
    }),
    {
      name: "npc_character", title: "Inspect or update persistent SQLite character memory & Wasteland Sign", scope: "host", readOnly: false,
      input: {
        type: "object",
        properties: {
          op: { type: "string", enum: ["recall", "bind", "persona", "signs", "packages", "roll", "remember", "relate", "death"], default: "recall" },
          ref: { type: "string", description: "Runtime FormID (hex)" },
          charId: { type: "string", description: "Durable character ID (survives save reloads/respawns)" },
          name: { type: "string" },
          role: { type: "string" },
          sign: { type: "string", description: `Wasteland Zodiac sign (${SIGN_IDS.join(", ")}) or 'auto'` },
          aspect: { type: "string", description: "Optional Calling/Aspect within the sign (see op='packages'); auto-rolled when omitted" },
          level: { type: "integer", minimum: 1, maximum: 20, description: "Character level (1..20, default 4) for rolled FNV skills & perks" },
          reroll: { type: "boolean", description: "Force re-rolling the saved build on op='roll'" },
          bio: { type: "string", description: "Short 1-line character background" },
          voice: { type: "string", description: "Optional custom speech cadence override" },
          mood: { type: "string", description: "Current carry-over emotional mood" },
          text: { type: "string" },
          importance: { type: "integer", minimum: 1, maximum: 3, default: 2 },
          otherId: { type: "string" },
          otherName: { type: "string" },
          delta: { type: "integer", minimum: -100, maximum: 100 },
          note: { type: "string" },
          killer: { type: "string" },
          scar: { type: "string" },
          revived: { type: "boolean" },
        },
        additionalProperties: false,
      },
      description: "Persistent two-tier character memory in SQLite (survives save reloads & FFxxxxxx respawns): bind runtime ref to durable charId, set Wasteland Zodiac sign/bio/voice/mood, list all 12 signs, record memories/relationships/nemesis scars, or recall lasting memory & journal lines.",
      run: async (a) => {
        if (!d.charMem) throw new ToolError("character memory isn't wired in");
        const op = String(a.op ?? "recall");
        if (op === "signs") {
          const signs = listSigns();
          return {
            text: signs.map((s) => `${s.id.padEnd(13)} ${s.name} (${s.title}, ${s.isotope}) — ${s.archetype}`).join("\n"),
            data: { signs } as any,
          };
        }
        if (op === "packages") {
          const pkgs = listBuildPackages(a.sign ? String(a.sign) : null);
          if (!pkgs.length) throw new ToolError(`unknown sign "${a.sign}" (valid: ${SIGN_IDS.join(", ")})`);
          const out: string[] = [];
          for (const p of pkgs) {
            const sp = Object.entries(p.baseSpecial).map(([k, v]) => `${k}${v}`).join(" ");
            out.push(`${p.sign.toUpperCase()} (base SPECIAL ${sp}):`);
            for (const asp of p.aspects) {
              out.push(`  - ${asp.id} (${asp.name}): tags [${asp.tagSkills.join(", ")}] | traits [${asp.traits.join(", ")}] | perks [${asp.perks.join(", ")}] — ${asp.flavor}`);
            }
          }
          return { text: out.join("\n"), data: { packages: pkgs } as any };
        }
        const ref = a.ref ? String(a.ref).toUpperCase() : undefined;
        const cid = a.charId ? String(a.charId) : (ref ? (d.charMem.charOf(ref) ?? ref) : "");
        if (!cid) throw new ToolError("give ref or charId");
        if (op === "roll") {
          if (a.name || a.role || a.bio || a.voice || a.mood) {
            d.charMem.setPersona(cid, {
              ...(a.name ? { name: String(a.name) } : {}),
              ...(a.role !== undefined ? { role: String(a.role) } : {}),
              ...(a.sign ? { sign: String(a.sign) } : {}),
              ...(a.bio ? { bio: String(a.bio) } : {}),
              ...(a.voice ? { voice: String(a.voice) } : {}),
              ...(a.mood ? { mood: String(a.mood) } : {}),
            });
          }
          const build = d.charMem.ensureBuild(cid, {
            sign: a.sign ? String(a.sign) : undefined,
            aspect: a.aspect ? String(a.aspect) : undefined,
            level: a.level ? Number(a.level) : undefined,
            forceReroll: !!a.reroll,
          });
          return { text: formatBuildSheet(build), data: { charId: cid, character: d.charMem.getCharacter(cid), build } as any };
        }
        if (op === "bind") {
          if (!ref) throw new ToolError("bind requires ref and charId");
          d.charMem.bind(ref, cid, a.name ? String(a.name) : undefined, a.role ? String(a.role) : null);
          if (a.sign || a.bio || a.voice || a.mood) {
            d.charMem.setPersona(cid, {
              ...(a.sign ? { sign: String(a.sign) } : {}),
              ...(a.bio ? { bio: String(a.bio) } : {}),
              ...(a.voice ? { voice: String(a.voice) } : {}),
              ...(a.mood ? { mood: String(a.mood) } : {}),
            });
          }
          return { text: `bound ${ref} -> ${cid}`, data: d.charMem.getCharacter(cid) as any };
        }
        if (op === "persona") {
          const ch = d.charMem.setPersona(cid, {
            ...(a.name ? { name: String(a.name) } : {}),
            ...(a.role !== undefined ? { role: String(a.role) } : {}),
            ...(a.sign !== undefined ? { sign: String(a.sign) } : {}),
            ...(a.bio !== undefined ? { bio: String(a.bio) } : {}),
            ...(a.voice !== undefined ? { voice: String(a.voice) } : {}),
            ...(a.mood !== undefined ? { mood: String(a.mood) } : {}),
          });
          return { text: d.charMem.personaBlock(cid).join("\n") || `updated ${cid}`, data: ch as any };
        }
        if (op === "remember") {
          if (!a.text) throw new ToolError("remember requires text");
          d.charMem.remember(cid, String(a.text), { importance: Number(a.importance ?? 2) });
          return { text: `remembered for ${cid}: ${a.text}` };
        }
        if (op === "relate") {
          if (!a.otherId) throw new ToolError("relate requires otherId");
          d.charMem.relate(cid, String(a.otherId), { otherName: a.otherName ? String(a.otherName) : undefined, delta: a.delta !== undefined ? Number(a.delta) : undefined, note: a.note !== undefined ? String(a.note) : undefined });
          return { text: `updated relationship ${cid} -> ${a.otherId}`, data: { relationships: d.charMem.relationships(cid) } as any };
        }
        if (op === "death") {
          d.charMem.recordDeath(cid, { killer: a.killer ? String(a.killer) : null, scar: a.scar ? String(a.scar) : null, revived: !!a.revived });
          return { text: `recorded death for ${cid}`, data: d.charMem.getCharacter(cid) as any };
        }
        const ch = d.charMem.getCharacter(cid);
        const persona = d.charMem.personaBlock(ref ?? cid);
        const lines = d.charMem.recallLines(ref ?? cid);
        const all = [...persona, ...(ch?.build ? [formatBuildSheet(ch.build)] : []), ...lines];
        return { text: all.length ? all.join("\n") : `no lasting memories for ${cid}`, data: { charId: cid, character: ch, persona, lines } as any };
      },
    },
    {
      name: "vision_status", title: "What the vision layer has seen and spent", scope: "host", readOnly: true, input: NO_ARGS,
      description: "Members, every cached look (who or which place, when, tokens), calls made, skips (off camera / not visible), the spend at GPT-6 Luna prices, and the last error.",
      run: async () => {
        if (!d.vision) throw new ToolError("vision isn't wired in");
        const v = d.vision, st = v.stats;
        return { text: [`members: ${[...v.members].join(", ") || "none"}`,
          `calls ${st.calls}, off camera ${st.skippedOffCamera}${st.lastSkip ? ` (last: ${st.lastSkip})` : ""}, not visible ${st.notVisible}; tokens ${st.tokensIn} in / ${st.tokensOut} out = $${spend(st.tokensIn, st.tokensOut).toFixed(4)}${st.lastErr ? `; last error ${st.lastErr}` : ""}`,
          ...v.all().map((l) => `${l.at.slice(11, 19)} ${l.key} (${l.tokensIn}+${l.tokensOut} tokens, ${l.ms} ms): ${l.text}`)].join("\n"), data: { stats: st, looks: v.all() } as any };
      },
    },
    game({
      name: "cam_pose", title: "Where the camera is and where it looks", scope: "host", readOnly: true, input: NO_ARGS,
      description: "The stream camera's position, heading (0 = north), pitch (> 0 looks down) and horizontal field of view, measured by raycasts (the same pose vision uses to find people in a frame).",
      run: async () => {
        if (!d.vision) throw new ToolError("vision isn't wired in");
        const c = await d.vision.pose();
        return { text: `camera at ${c.pos.x.toFixed(0)}, ${c.pos.y.toFixed(0)}, ${c.pos.z.toFixed(0)}, heading ${c.heading.toFixed(1)}, pitch ${c.pitch.toFixed(1)}, field ${c.fov.toFixed(1)}`, data: c as any };
      },
    }),
    game({
      name: "vision_look", title: "Describe an NPC or its place now", scope: "host", readOnly: false,
      input: { type: "object", properties: { ref: { type: "string" }, place: { type: "boolean", default: false, description: "Describe the place around it instead" } }, required: ["ref"], additionalProperties: false },
      description: "Takes a frame from the stream camera and asks the vision model how this NPC looks (it must be in the camera's view), or how the place around it looks. Caches the result (vision_status).",
      run: async (a) => {
        if (!d.vision) throw new ToolError("vision isn't wired in");
        const l = a.place ? await d.vision.describePlace(String(a.ref)) : await d.vision.describeActor(String(a.ref));
        return { text: l ? `${l.key}: ${l.text} (${l.tokensIn}+${l.tokensOut} tokens, ${l.ms} ms; box ${JSON.stringify(d.vision.lastBox)}; camera ${JSON.stringify(d.vision.lastCam)})` : `no look: ${d.vision.stats.lastSkip ?? d.vision.stats.lastErr ?? "not in the camera's view"}`, data: l as any };
      },
    }),
    {
      name: "npc_memory", title: "What an actor noticed, saw and lost", scope: "host", readOnly: true,
      input: { type: "object", properties: {
        ref: { type: "string", description: "Runtime form id (hex) of the observer; leave out for everyone" },
        limit: { type: "integer", minimum: 1, maximum: 200, default: 30 },
        since: { type: "string", description: "Only entries after this ISO time" },
      }, additionalProperties: false },
      description: "The perception log, newest last: when an actor first noticed someone, saw them (with what they carried and wore, and which way), lost sight of them (with where they were last seen) or lost track of them; and what it witnessed: heard someone fire (within 5000, halved indoors), saw someone die (line of sight, with the killer), heard a door (within 800). Written by the watcher (perception_watch); a change counts only once it holds for two reads. Works without the game.",
      run: async (a) => {
        if (!d.memory) throw new ToolError("the perception log isn't wired in");
        const es = d.memory.of(a.ref, a.limit ?? 30, a.since);
        const w = d.memory.watch({});
        const head = `watcher ${w.on ? `on (${w.scope}, every ${w.every} s, radius ${w.radius})` : "off"}${w.err ? `, last error: ${w.err}` : ""}; ${es.length} entries`;
        const ws = d.memory.witness?.();
        const wline = ws ? `witness: ${ws.events} events, ${ws.skippedOff} while off, ${ws.throttled} same burst, ${ws.noPlace} no position, ${ws.listeners} listeners checked, ${ws.written} written${ws.lastErr ? `; last error ${ws.lastErr}` : ""}` : null;
        return { text: [head, ...(wline ? [wline] : []), ...es.map((e) => memLine(e, !a.ref))].join("\n"), data: { watch: w, witness: ws ?? null, entries: es } as any };
      },
    },
    {
      name: "perception_watch", title: "Start or stop recording perception", scope: "host", readOnly: false,
      input: { type: "object", properties: {
        on: { type: "boolean" },
        scope: { type: "string", enum: ["auto", "roles", "scene"], description: "auto: the bench roles if there are two or more, else the actors near the player" },
        radius: { type: "number", minimum: 200, maximum: 8000 }, every: { type: "number", minimum: 1, maximum: 30, description: "Seconds between reads" },
        limit: { type: "number", minimum: 2, maximum: 16, description: "Most actors per read (default 8)" },
        resetCost: { type: "boolean", description: "Zero the cost counters (read time, commands, skipped reads)" },
      }, additionalProperties: false },
      description: "Turns the perception log's watcher on or off and sets what it reads. Each read runs npc_awareness and writes the changes that held for two reads to the log (npc_memory). Returns the watcher's settings.",
      run: async (a) => {
        if (!d.memory) throw new ToolError("the perception log isn't wired in");
        const w = d.memory.watch(a);
        const c = (w as any).cost;
        return { text: `watcher ${w.on ? `on (${w.scope}, every ${w.every} s, radius ${w.radius}, up to ${(w as any).limit} actors)` : "off"}` +
          (c && w.ticks ? `; ${w.ticks} reads: last ${c.lastMs} ms (${c.actors} actors, ${c.pairs} pairs, ${c.cmds} game commands), slowest ${c.maxMs} ms, mean ${Math.round(c.sumMs / Number(w.ticks))} ms, ${c.skipped} reads skipped (the one before still running)` : ""), data: w as any };
      },
    },
    game({
      name: "npc_scene", title: "Who knows about whom", scope: "host", readOnly: true,
      input: { type: "object", properties: { radius: { type: "number", minimum: 1, maximum: 50000, default: 8000, description: "Only actors this close to the player" }, limit: { type: "integer", minimum: 1, maximum: 60, default: 20 } }, additionalProperties: false },
      description: "Every actor the game is fully processing near the player (the ones whose senses run), closest first: name, distance, AI procedure, package, in combat, whether it detects or sees the player, and whom it detects. Plus the player's detection state (unnoticed / caution / detected / danger) and who detects them. Use npc_perception for one actor in depth.",
      run: async (a) => {
        const s = await scene(g, { radius: a.radius, limit: a.limit });
        const lines = s.actors.map((x) => `${x.name ?? x.editorId ?? x.ref} (${x.ref}) ${x.dist === null ? "elsewhere (another cell)" : `${x.dist} away`}: ${x.dead ? "dead" : x.procedure ?? "?"}${x.inCombat ? ", in combat" : ""}${(x.detectsPlayer ?? 0) > 0 ? ", detects the player" : x.seesPlayer ? ", has line of sight to the player but doesn't detect them" : ""}${x.detects.some((o) => o.ref !== "00000014") ? `; detects ${x.detects.filter((o) => o.ref !== "00000014").map((o) => `${o.name} (${o.ref})`).join(", ")}` : ""}`);
        return { text: [`${s.processed} actors fully processed; player ${s.player.state === "unnoticed" ? "unnoticed (no one detects them)" : s.player.state ?? "?"}${s.player.sneaking ? " (sneaking)" : ""}.`, ...lines].join("\n"), data: s as any };
      },
    }),
    game({
      name: "nav_nearest", title: "Nearest walkable point", scope: "host", readOnly: true,
      input: { type: "object", properties: { x: { type: "number" }, y: { type: "number" }, z: { type: "number" }, max: { type: "number", minimum: 1, maximum: 5000, default: 256, description: "Search this far" } }, required: ["x", "y", "z"], additionalProperties: false },
      description: "The nearest point on the navmesh (where NPCs can walk) to a position, and how far it is; none if nothing within `max`. Loaded cells only. Within a few units means NPCs can stand there; inside a rock in Goodsprings the nearest navmesh was 143 away.",
      run: async (a) => {
        const r = await navNearest(g, { x: a.x, y: a.y, z: a.z }, a.max);
        return { text: r ? `navmesh ${r.dist} away at ${r.point.x}, ${r.point.y}, ${r.point.z}` : `no navmesh within ${a.max}`, data: { found: !!r, ...(r ?? {}) } as any };
      },
    }),
    ...benchTools(d),
    ...firefightTools(d),
    game({
      name: "npc_packet", title: "What one NPC knows", scope: "host", readOnly: true,
      input: { type: "object", properties: { ref: { type: "string", description: "The NPC's ref id (hex)" }, minutes: { type: "integer", minimum: 1, maximum: 600, default: 30, description: "How far back its heard lines go" } }, required: ["ref"], additionalProperties: false },
      description: "Everything one NPC could know right now, and nothing else, in plain words: itself (gear, health, fight), the place (cell, hour, weather, light, named things around it), who it sees and senses (the engine's detection values), its memories (npc_memory), the lines it said or heard. Everyone is labelled Name [id]. As plain lines (what npc_mind gives a model) plus the data.",
      run: async (a) => {
        const ref = String(a.ref);
        const p = await packet(g, ref, {
          world: d.world,
          minutes: a.minutes,
          memory: d.memory ? (r) => d.memory!.of(r, 200) : undefined,
          looks: d.looks,
          longTerm: d.charMem?.recallLines(ref),
          persona: d.charMem?.personaBlock(ref),
        });
        return { text: p.text, data: p as any };
      },
    }),
    game({
      name: "npc_mind", title: "Ask a model what the NPC thinks", scope: "host", readOnly: true,
      input: { type: "object", properties: { ref: { type: "string" }, model: { type: "string", description: "An OpenRouter model id; default: the one in tower/data/openrouter.json, else openrouter/auto" } }, required: ["ref"], additionalProperties: false },
      description: "Builds the NPC's packet (npc_packet) and sends it to a model through OpenRouter, which answers in character with an inner thought and a line it would say, using only the packet. A check on perception: does it sound aware? Needs the host's key in tower/data/openrouter.json.",
      run: async (a) => {
        if (!d.mindConfig) throw new ToolError("this Tower has no model config");
        const ref = String(a.ref);
        const p = await packet(g, ref, {
          world: d.world,
          memory: d.memory ? (r) => d.memory!.of(r, 200) : undefined,
          looks: d.looks,
          longTerm: d.charMem?.recallLines(ref),
          persona: d.charMem?.personaBlock(ref),
        });
        const r = await think(p, { configFile: d.mindConfig, model: a.model });
        return { text: [`${p.name ?? p.ref} (${r.model}, ${r.ms} ms)`, `thinks: ${r.thought}`, `says: ${r.says ?? "(nothing)"}`].join("\n"), data: { thought: r, packet: p.text } as any };
      },
    }),
    {
      name: "world_events", title: "What was said and what happened", scope: "host", readOnly: true,
      input: {
        type: "object",
        properties: {
          limit: { type: "integer", minimum: 1, maximum: 200, default: 30 },
          kinds: { type: "array", items: { type: "string", enum: ["said", "subtitle", "dying", "process", "fire", "hit", "open", "close", "combat", "death", "noise"] }, description: "Default: said, subtitle, dying" },
        },
        additionalProperties: false,
      },
      description: "Recent world events, oldest first, since Tower started: dialogue lines NPCs said (text, emotion, the speaker), subtitled lines overheard nearby (with the nearest actor to where they came from), deaths, and actors entering or leaving full processing. Needs VaultStage 0.5.0 (JohnnyGuitar's plugin messages); an older plugin sends none. VaultStage 0.6.0 adds game events (ask for them in kinds): fire (who fired, the weapon), hit (victim, attacker), open/close (door or container, who), combat (who started, the target), death (who, the killer), each with where.",
      run: async (a) => {
        if (!d.world) throw new ToolError("this Tower has no world log");
        const kinds = (Array.isArray(a.kinds) && a.kinds.length ? a.kinds : ["said", "subtitle", "dying"]) as WorldEntry["kind"][];
        const list = d.world.recent(a.limit ?? 30, kinds);
        const text = list.length ? list.map(worldLine).join("\n") : "nothing yet (VaultStage 0.5.0 sends these; talk to someone)";
        return { text, data: { events: list } as any };
      },
    },

    // ---- camera ----
    {
      name: "cam_status", title: "Camera state", scope: "host", readOnly: true, input: NO_ARGS,
      description: "The camera as Tower knows it: mode (normal or overhead), where the player stood, fov, the hotkeys (F10 toggle, F11 mark), the last marks.",
      run: async () => { const s = d.cam.state(); return { text: `camera ${s.mode}`, data: s }; },
    },
    game({
      name: "cam_toggle", title: "Iso overhead <-> first person", scope: "host", readOnly: false, input: NO_ARGS,
      description: "Same as F10: to the iso overhead view (inside: over the roof, the ceiling ray sets the height) or back to first person. Needs the game in front to see the result.",
      run: async (_a, c) => ({ text: await d.cam.toggle(c.by), data: d.cam.state() }),
    }),
    game({
      name: "cam_overhead", title: "Overhead with chosen numbers", scope: "host", readOnly: false,
      input: { type: "object", properties: { back: { type: "number" }, up: { type: "number" }, pitch: { type: "number", minimum: 0, maximum: 89 }, fov: { type: "number", minimum: 10, maximum: 120 } }, additionalProperties: false },
      description: "The overhead view with any of back / up (game units from the player) / pitch (degrees down) / fov overridden. From first person only (cam_leap first).",
      run: async (a) => ({ text: await d.cam.overhead(a), data: d.cam.state() }),
    }),
    game({
      name: "cam_leap", title: "Back to first person", scope: "host", readOnly: false, input: NO_ARGS,
      description: "Free camera off, player back where it stood, HUD and default fov restored.",
      run: async () => ({ text: await d.cam.leap(), data: d.cam.state() }),
    }),
    game({
      name: "cam_mark", title: "Mark this view", scope: "host", readOnly: false, input: NO_ARGS,
      description: "Same as F11: measure the current camera (position, pitch, heading, fov, the cell, the ceiling) and screenshot it; kept in raw/camera-marks/. Returns the numbers and the picture.",
      run: async (_a, c) => {
        const { mark, text } = await d.cam.mark(c.by);
        const f = mark.shot ? path.join(d.cam.marksDir, mark.shot) : null;
        return { text, data: mark, images: f && fs.existsSync(f) ? [jpeg(f)] : [] };
      },
    }),
    {
      name: "cam_marks", title: "Camera marks so far", scope: "host", readOnly: true,
      input: { type: "object", properties: { cell: { type: "string", description: "Only this cell (editor ID or name, any case)" }, limit: { type: "integer", minimum: 1, maximum: 100, default: 20 }, image: { type: "boolean", default: false, description: "Attach the newest match's screenshot" } }, additionalProperties: false },
      description: "Every view the host marked (raw/camera-marks/marks.jsonl), newest first: the cell, camera height above the feet and the ceiling, distance back, pitch, heading, fov, the screenshot file. Views that work are summed up in wiki/camera.md.",
      run: async (a) => {
        let all: any[] = [];
        try { all = fs.readFileSync(d.cam.marksFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)); } catch { /* none yet */ }
        const want = a.cell ? String(a.cell).toLowerCase() : null;
        const hits = all.filter((m) => !want || String(m.cellId).toLowerCase() === want || String(m.cell).toLowerCase() === want).reverse().slice(0, a.limit);
        const f = a.image && hits[0]?.shot ? path.join(d.cam.marksDir, hits[0].shot) : null;
        return { text: `${hits.length} of ${all.length} marks`, data: { marks: hits }, images: f && fs.existsSync(f) ? [jpeg(f)] : [] };
      },
    },

    // ---- the Vault ----
    {
      name: "vault_summary", title: "The Vault", scope: "host", readOnly: true, input: NO_ARGS,
      description: "Campaign, caps, dwellers by tier (present and waiting), jobs, and which tier gets drafted next and why.",
      run: async () => { const s = d.vault.summary(Date.now()); return { text: `campaign ${s.campaign}, ${s.dwellers} dwellers, caps ${s.caps}`, data: s }; },
    },
    {
      name: "vault_dwellers", title: "Active dwellers", scope: "host", readOnly: true,
      input: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 500, default: 100 } }, additionalProperties: false },
      description: "Every active dweller (one per viewer): handle, name, candidate or citizen, stat, job, SPECIAL, VR, tier, missions, on a mission or not. `user` is the viewer id for dweller_get.",
      run: async (a) => { const ds = d.vault.active().slice(0, a.limit); return { text: `${ds.length} active dwellers`, data: { dwellers: ds } }; },
    },
    {
      name: "vault_missions", title: "Missions", scope: "host", readOnly: true,
      input: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 100, default: 10 } }, additionalProperties: false },
      description: "Missions, newest first: tier, template, squad (dwellers and day labor), status, result.",
      run: async (a) => { const ms = d.vault.missions(a.limit); return { text: `${ms.length} missions`, data: { missions: ms } }; },
    },
    {
      name: "vault_rules", title: "Vault rules", scope: "host", readOnly: true, input: NO_ARGS,
      description: "The current numbers: VR awards, tiers, presence and draft rules, packages per tier, jobs.",
      run: async () => ({ text: "rules", data: d.rules() as any }),
    },
    // member scope: what a viewer may see about themselves. The companion site will call these with ctx.user bound.
    {
      name: "dweller_get", title: "A viewer's dweller", scope: "member", readOnly: true,
      input: { type: "object", properties: { user: { type: "string", description: "Viewer id, tw:<id> or yt:<channel> (from vault_dwellers)" } }, required: ["user"], additionalProperties: false },
      description: "One viewer's dweller: the card line chat sees, the full record (SPECIAL, VR, tier, job, missions, bobbleheads), whether they're present now, and their VR ledger (every award and why).",
      run: async (a) => {
        const dw = d.vault.dweller(a.user);
        const ledger = d.vault.ledger(a.user);
        if (!dw) return { text: `no active dweller for ${a.user}`, data: { dweller: null, ledger } as any };
        return { text: d.vault.card(dw), data: { dweller: dw, card: d.vault.card(dw), present: d.vault.present(a.user, Date.now()), ledger } as any };
      },
    },
  ];
  return new Toolbox().add(...tools);
}

/** One run in a few lines: status, checks, the last samples, the step log's failures. */
function runText(r: Run): string {
  const lines = [`${r.name} (${r.id}): ${r.status}${r.error ? ` - ${r.error}` : ""}; checks ${r.checks.pass} pass, ${r.checks.fail} fail; ${r.samples.length} samples, ${r.snaps.length} snapshots`];
  for (const row of r.log.filter((x) => !x.ok || x.step.startsWith("expect")).slice(-12)) lines.push(`  ${row.ok ? "ok  " : "FAIL"} ${row.t}s ${row.step}${row.note ? " -> " + row.note : ""}`);
  for (const s of r.samples.slice(-5)) lines.push(`  ${s.t}s ${s.label ?? ""} ${pairBrief(s.pair)}`);
  return lines.join("\n");
}

function benchTools(d: Deps): Tool[] {
  const need = () => { if (!d.bench) throw new ToolError("this Tower has no bench"); return d.bench; };
  return [
    {
      name: "bench_status", title: "Perception bench: roles, recipes, runs", scope: "host", readOnly: true, input: NO_ARGS,
      description: "The perception bench (B-01): the roles it owns (subject, stimulus: ref, base, marks), the recipes in tower/bench, the step kinds a recipe can use, the run going now and recent runs.",
      run: async () => { const s = need().status(); return { text: `${s.roles.length} roles (${s.roles.map((r) => `${r.role} ${r.ref}`).join(", ") || "none"}); ${s.recipes.length} recipes (${s.recipes.map((r) => r.name).join(", ")}); running: ${s.running ? s.running.name : "nothing"}; plugin ${s.plugin ?? "?"}`, data: s as any }; },
    },
    {
      name: "bench_roster", title: "The bench's actors as the game sees them", scope: "host", readOnly: true, input: NO_ARGS,
      description: "Every role now: where it stands, dead, disabled, health, in combat, held, how far off its marks. Change the scene with bench_run steps (spawn, place, remove, clear, kill, revive, reset).",
      run: async () => {
        const rs = await need().roster();
        const text = rs.length ? rs.map((r) => `${r.role} ${r.ref} (${r.name || r.base}): ${[r.dead ? "dead" : `hp ${r.health ?? "?"}`, r.disabled ? "disabled" : null, r.combat ? "in combat" : null, r.held ? "held" : null, r.offMark != null ? `${r.offMark} off mark` : "no marks"].filter(Boolean).join(", ")}`).join("\n") : "no roles";
        return { text, data: { roles: rs } as any };
      },
    },
    {
      name: "bench_run", title: "Run a bench recipe", scope: "host", readOnly: false,
      input: {
        type: "object",
        properties: {
          recipe: { type: "string", description: "A recipe name from bench_status" },
          name: { type: "string", description: "Name for ad-hoc steps" },
          steps: { type: "array", items: { type: "object" }, description: "Ad-hoc steps instead of a recipe: [{do: 'sample'}, ...] (step kinds in bench_status)" },
          wait: { type: "integer", minimum: 0, maximum: 600, default: 60, description: "Wait up to this many seconds for it to finish" },
        },
        additionalProperties: false,
      },
      description: "Start a bench recipe or ad-hoc steps; returns the run when it finishes or after `wait` (then use bench_result). One run at a time. Snapshots need the game in front.",
      run: async (a) => { const r = await need().run({ recipe: a.recipe, name: a.name, steps: a.steps, wait: a.wait ?? 60 }); return { text: runText(r), data: { id: r.id, status: r.status, checks: r.checks } as any }; },
    },
    {
      name: "bench_result", title: "One bench run", scope: "host", readOnly: true,
      input: { type: "object", properties: { id: { type: "string" }, samples: { type: "boolean", default: false, description: "Include every sample" } }, required: ["id"], additionalProperties: false },
      description: "A bench run by id: status, checks, step log, the last samples (all of them with samples: true), snapshots, world events during it.",
      run: async (a) => {
        const r = need().getRun(String(a.id));
        if (!r) throw new ToolError(`no run ${a.id}`);
        return { text: runText(r), data: (a.samples ? r : { ...r, samples: r.samples.slice(-10) }) as any };
      },
    },
    {
      name: "bench_reset", title: "Stop and reset the bench", scope: "host", readOnly: false, input: NO_ARGS,
      description: "Stop the run going now, then put every role back on its marks, full health, out of combat.",
      run: async () => { const r = await need().reset(); return { text: runText(r) }; },
    },
  ];
}

function firefightTools(d: Deps): Tool[] {
  const need = () => { if (!d.firefight) throw new ToolError("this Tower has no firefight runner"); return d.firefight; };
  const needGame = () => { if (!d.gameUp()) throw new ToolError("the game isn't connected (start it with VaultStage, load a save)"); };
  return [
    {
      name: "firefight_status", title: "Firefight runner: arenas, presets, pool & recent runs", scope: "host", readOnly: true, input: NO_ARGS,
      description: "Pooled, zero-MarkForDelete choreographed firefight runner: built-in single-cell arenas (arena_a), scenario presets (hold, high_ground, east_flank, mixed_roles), loadouts, active actor/marker pool, and recent runs.",
      run: async () => {
        const s = need().status();
        const poolNote = s.pool ? `pool ${s.pool.arena}: ${s.pool.actors.length} actors, ${s.pool.markers} markers` : "pool empty";
        return { text: `presets: ${s.presets.join(", ")}; ${poolNote}; running: ${s.running ? s.running.name : "nothing"}; ${s.recent.length} recent runs`, data: s as any };
      },
    },
    {
      name: "firefight_run", title: "Run a pooled choreographed firefight", scope: "host", readOnly: false, needsGame: true,
      input: {
        type: "object",
        properties: {
          preset: { type: "string", enum: [...PRESET_NAMES], description: "Built-in firefight preset (hold, high_ground, east_flank, mixed_roles, canonical_4v4, caravan_ambush)" },
          durationSec: { type: "integer", minimum: 5, maximum: 120, default: 30, description: "Combat duration in seconds (default 30)" },
          parkAfter: { type: "boolean", default: true, description: "Park pool off-camera and disable after finishing (default true; false keeps actors ready for back-to-back runs)" },
          experience: { type: "boolean", default: true, description: "Enable Wasteland Zodiac mid-battle thoughts/shouts & post-battle survivor journals in SQLite memory (default true; false for pure mechanical A/B benchmarks)" },
          scenario: { type: "object", description: "Optional custom FirefightScenario object (overrides preset)" },
        },
        additionalProperties: false,
      },
      description: "Runs a pooled, zero-MarkForDelete choreographed firefight with off-camera entry, real-damage/live-rounds tabulation, exact world.hit counts, live CombatCoverMap telemetry, and Wasteland Zodiac experienced-battle thoughts/shouts & survivor journals saved to SQLite memory.",
      run: async (a) => {
        needGame();
        const r = await need().run({
          preset: a.preset ? String(a.preset) : undefined,
          scenario: a.scenario as any,
          durationSec: a.durationSec ? Number(a.durationSec) : 30,
          parkAfter: a.parkAfter !== false,
          experience: a.experience !== false,
        });
        return { text: formatRun(r), data: r as any };
      },
    },
    {
      name: "firefight_result", title: "One firefight run scoreboard & data", scope: "host", readOnly: true,
      input: { type: "object", properties: { id: { type: "string", default: "latest", description: "Run id or 'latest'" } }, additionalProperties: false },
      description: "Returns a completed or active firefight run's tabulated damage, hits, ratio, CombatCoverMap stats, and phase log.",
      run: async (a) => {
        const r = need().getRun(String(a.id ?? "latest"));
        if (!r) throw new ToolError(`no firefight run "${a.id ?? "latest"}"`);
        return { text: formatRun(r), data: r as any };
      },
    },
    {
      name: "firefight_park", title: "Park active firefight pool off-camera", scope: "host", readOnly: false, needsGame: true, input: NO_ARGS,
      description: "Calms combat, unlinks packages, moves all pooled firefight actors off-camera, and disables actors & markers (ZERO MarkForDelete).",
      run: async () => {
        needGame();
        const res = await need().park();
        return { text: `parked ${res.parkedActors} actors and ${res.parkedMarkers} markers off-camera (zero MarkForDelete)`, data: res };
      },
    },
  ];
}
