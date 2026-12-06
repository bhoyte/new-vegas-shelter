// The perception bench (B-01, wiki/spikes/B-01-perception-bench.md): one NPC at a time, put through recipes.
//
// Ported from cp2077-live's bench (tower/src/bench.ts there): recipes are JSON files (tower/bench/*.json), a recipe is
// a list of steps, each run is saved with its step log, samples, world events, snapshots and pass/fail checks. The
// difference: FNV has no in-game Lua lab, so the "lab" lives here and drives the game through script.run/script.eval
// (ADR-004 rung 2) and VaultStage's npc.detection (rung 3).
//
// Roles: actors the bench owns, by name ("subject", "stimulus", ...). The subject perceives; the stimulus is what it
// perceives. Keeping both NPCs means the work is about NPCs perceiving each other, not the player (host, 2026-12-01).
// The player only carries the camera.
//
// Lab rules (cp2077's, adapted): roles stand on their marks, Reset puts everyone back on them with full health and
// out of combat. The scene is ours to build and tear down: spawn, remove (Disable + MarkForDelete), clear, kill,
// revive.

import * as fs from "node:fs";
import * as path from "node:path";
import { type Game, evalNum, evalStr, evalForm, refExpr, ToolError } from "./tools.ts";
import type { Lifecycle } from "./lifecycle.ts";
import { navNearest } from "./perception.ts";
import type { WorldLog, WorldEntry } from "./world-events.ts";
import { readInputs, readSettings, detect, type Settings } from "./detect.ts";

export type Step = Record<string, any> & { do: string };
export interface Recipe { name: string; about?: string; needs?: string; steps: Step[] }
export interface Pose { x: number; y: number; z: number; heading: number }
export interface Role { role: string; ref: string; base: string; baseId?: string; name: string | null; marks: Pose | null }

/** One reading of the subject's view of the stimulus. Every number is from the game; null = the game didn't answer. */
export interface PairRead {
  subject: string; stimulus: string;
  dist: number | null;
  value: number | null;      // subject's detection of the stimulus (JIP GetDetectionValue; > 0 detected, -100 no data)
  valueBack: number | null;  // the stimulus's detection of the subject
  los: boolean | null;       // GetLOS subject -> stimulus
  losBack: boolean | null;
  facing: number | null;     // GetHeadingAngle: degrees the subject would turn to face the stimulus
  light: number | null;      // GetActorLightAmount on the stimulus
  process: number | null;    // the subject's process level (0 = senses running)
  sneaking: boolean | null;  // the stimulus
  combat: boolean | null;    // the subject
  record: { level: number; value: number; los: boolean; at: { x: number; y: number; z: number } | null; off: number | null; time: number | null } | null; // npc.detection: at = where the subject believes the stimulus is
  subjectPos: Pose | null; stimulusPos: Pose | null;
}
export interface Sample { t: number; label?: string; pair: PairRead }
export interface LogRow { t: number; step: string; ok: boolean; note?: string; data?: unknown }
export interface Run {
  id: string; name: string; about?: string; startedAt: string; endedAt?: string;
  status: "running" | "done" | "failed" | "stopped"; error?: string; plugin: string | null;
  log: LogRow[]; samples: Sample[]; events: WorldEntry[]; snaps: string[];
  checks: { pass: number; fail: number }; roles: Role[];
}

export interface CamPose { x: number; y: number; z: number; heading: number; pitch: number; fov: number }
export interface BenchDeps {
  game: Game;
  world?: WorldLog;
  stageAlive(): boolean;
  pluginVersion(): string | null;
  shot(out: string): Promise<{ ok: boolean; err?: string }>;
  /** The free camera at an absolute pose (eye position) / back to first person (server.ts camPose / camLeap). */
  cam?: { pose(p: CamPose): Promise<string>; leap(): Promise<string> };
  dataDir: string;
  recipeDir: string;
  notify?(run: Run): void;
  /** The game session id (stage heartbeat boot), so remembered toggles reset when the game restarts. */
  boot?(): string | null;
  /** npc_mind for one ref (mind.ts): a model's thought and line from the NPC's packet. */
  think?(ref: string, model?: string): Promise<{ model: string; thought: string; says: string | null; ms: number }>;
  /** Every reference the bench makes or removes, with its address (lifecycle.ts), for crash logs. */
  lifecycle?: Lifecycle;
}

export const EYE = 118; // first-person eye height above the feet (measured, engine-facts.md); used for NPC eyes too
const PLAYER = "00000014";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const r1 = (v: number) => Math.round(v * 10) / 10;
const rad = (deg: number) => (deg * Math.PI) / 180;
/** FNV headings: degrees clockwise from north (+Y); 90 = east (+X). Forward = (sin h, cos h). */
export const forward = (heading: number) => ({ x: Math.sin(rad(heading)), y: Math.cos(rad(heading)) });
export const headingTo = (from: { x: number; y: number }, to: { x: number; y: number }) => {
  const h = (Math.atan2(to.x - from.x, to.y - from.y) * 180) / Math.PI;
  return r1((h + 360) % 360);
};
const semver = (v: string | null) => (v ?? "0").split(".").map((n) => Number(n) || 0);
export const atLeast = (have: string | null, need: string) => {
  const a = semver(have), b = semver(need);
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0);
  return true;
};

export const STEP_HELP: Record<string, string> = {
  spawn: "{role, base, dist?=400, dir?=0 (0 front,1 back,2 left,3 right), near?: role, at?: {x, y, z?, heading?}, reuse?} PlaceAtMe (at: on the navmesh nearest that point, from the bench's own marker, so the actor calls that spot home; far dist from PlaceAtMe was unreliable, 2026-12-05) a copy of a base NPC (editor ID or form id) by the player, or by another role; an actor already in the role is removed first (reuse: true keeps it and brings it back instead)",
  remove: "{role, how?: 'delete'|'disable'} take an actor out of the scene: Disable + MarkForDelete (default), or only Disable",
  adopt: "{role, ref} take an actor already in the world (runtime or editor ref id, hex) into a role, so the bench can move, read and remove it like one it spawned (e.g. leftovers from an earlier test)",
  clear: "{how?, prefix?} remove every role (or those whose name starts with prefix)",
  kill: "{role} Kill",
  revive: "{role} Resurrect, back on its marks",
  place: "{role, x?,y?,z?, heading?} or {role, from: role, dist, angle?=0 (0 = in front of `from`), face?: true} move an actor; face turns it toward `from`",
  face: "{role, toward: role | heading} turn an actor",
  marks: "{role?} remember where the roles stand now (Reset puts them back)",
  reset: "{role?} back on the marks, full health, out of combat, packages re-evaluated",
  hold: "{role, on} SetRestrained: the actor stays put (still perceives)",
  sneak: "{role, on: 0|1} SetForceSneak",
  outfit: "{role, item} AddItem + EquipItem (armor/clothing editor ID)",
  idle: "{role, anim} PlayIdle",
  package: "{role, pkg} AddScriptPackage + EvaluatePackage",
  time: "{hour} set GameHour",
  weather: "{id?} ForceWeather <id>; no id releases the override",
  console: "{line} one console line, run once",
  why: "{subject?, stimulus?, tol?: 1, state?, sneaking?} the detection formula (detect.ts) against the engine's value right now: a check that passes when they agree within tol (and the state matches, if given)",
  ai: "{role, on} switch one actor's AI on or off: <role>.SetActorsAI 1|0 (Script::SetActorsAIFunction 0x005d6a60)",
  noise: "{role, level, sound?, by?} a noise (detection event) at role's spot as if `by` (default: role) made it: <role>.CreateDetectionEvent <by> <level>; level is the engine sound level (0 loud, 1 normal, 2 silent, 3 very loud: being confirmed), \"none\" = no noise (control). Only hostile listeners weigh noises; events expire after fDetectionEventExpireTime (10 s)",
  player: "{detect?: false|true, alpha?: 0..1} keep the player (camera carrier) out of NPC perception: player.SetAV Invisibility 1 (detect false) or 0. Not tdetect: that switches off ALL AI detection (proven in game 2026-12-02).",
  eval: "{expr} evaluate and log one expression",
  sample: "{label?} one reading of the subject's view of the stimulus (detection both ways, LOS, facing, light, the detection record)",
  watch: "{secs, every?=1, label?} sample repeatedly",
  expect: "{field (e.g. value, record.off, los), lt|gt|eq|ne|between:[a,b]|exists, note?, of?: 'last'|'any'|'all'} pass/fail on the samples of this run",
  snap: "{label?} screenshot (the game must be the front window)",
  cam: "{shot: pov|closeup|two|overhead|leap, role?, a?, b?, dist?, height?, fov?, pitch?} free camera relative to the roles",
  mind: "{role?=subject, model?} ask a model (OpenRouter) what the NPC thinks and would say, from its packet only (needs tower/data/openrouter.json)",
  wait: "{secs}",
  note: "{text}",
  each: "{in: [...], var?='x', steps} repeat steps; $x (or $x.field) is replaced in them",
};

export function createBench(d: BenchDeps) {
  const g = d.game;
  fs.mkdirSync(d.dataDir, { recursive: true });
  const rolesFile = path.join(d.dataDir, "roles.json");
  let roles: Role[] = [];
  try { roles = JSON.parse(fs.readFileSync(rolesFile, "utf8")); } catch { /* none yet */ }
  const saveRoles = () => fs.writeFileSync(rolesFile, JSON.stringify(roles, null, 1));
  // Toggles the game can't report, remembered here (reset by hand with {do: "player", ...} if the game restarted).
  const stateFile = path.join(d.dataDir, "state.json");
  let state: { playerDetect: boolean; boot: string | null } = { playerDetect: true, boot: null };
  try { state = { ...state, ...JSON.parse(fs.readFileSync(stateFile, "utf8")) }; } catch { /* defaults */ }
  const saveState = () => fs.writeFileSync(stateFile, JSON.stringify({ ...state, boot: d.boot?.() ?? null }));
  // a new game session starts with detection on, whatever we remembered
  // A new game session: nothing we spawned exists any more (we never save), and its ids get reused by new spawns
  // (2026-12-05: old role "armed" FF001321 = new role "w1" FF001321). Forget the old roles.
  const freshState = () => {
    const b = d.boot?.() ?? null;
    if (b && state.boot && b !== state.boot) { state = { playerDetect: true, boot: b }; roles = []; saveRoles(); saveState(); }
  };
  const role = (name: string) => {
    const r = roles.find((x) => x.role === name);
    if (!r) throw new ToolError(`no role "${name}" (spawn it first)`);
    return r;
  };
  let current: Run | null = null;
  let stopFlag = false;
  let benchSettings: Settings | null = null; // the game settings the formula uses, read once per Tower run

  const recipes = (): Recipe[] => {
    if (!fs.existsSync(d.recipeDir)) return [];
    return fs.readdirSync(d.recipeDir).filter((f) => f.endsWith(".json")).sort().map((f) => {
      const name = f.replace(/\.json$/, "");
      try { return { ...JSON.parse(fs.readFileSync(path.join(d.recipeDir, f), "utf8")), name } as Recipe; }
      catch (e) { return { name, about: "UNREADABLE: " + (e as Error).message, steps: [] }; }
    });
  };
  const runFile = (id: string) => path.join(d.dataDir, path.basename(id) + ".json");
  const history = () => fs.readdirSync(d.dataDir).filter((f) => f.endsWith(".json") && f !== "roles.json" && f !== "state.json").sort().reverse().slice(0, 30).map((f) => {
    try { const r = JSON.parse(fs.readFileSync(path.join(d.dataDir, f), "utf8")) as Run; return { id: r.id, name: r.name, startedAt: r.startedAt, status: r.status, checks: r.checks, samples: r.samples.length, snaps: r.snaps.length, error: r.error }; }
    catch { return null; }
  }).filter(Boolean);
  const getRun = (id: string): Run | null => (current?.id === id ? current : fs.existsSync(runFile(id)) ? JSON.parse(fs.readFileSync(runFile(id), "utf8")) : null);

  // ---- game helpers (main thread through VaultStage). Each line runs once, through the console path, which takes
  // hex refs (FF001234.Disable). No pre-check: script.eval runs what it compiles, so a "check" ran every line twice
  // (B-01, 2026-12-01). A misspelled command does nothing without an error; the roster and readings show it.
  async function line(l: string) {
    const r = await g.run(l);
    if (!r.ok) throw new ToolError(`${l}: ${r.err}`);
  }
  const num = (e: string) => evalNum(g, e).catch(() => null);
  const yes = (v: number | null) => (v === null ? null : v === 1);
  async function poseOf(ref: string): Promise<Pose | null> {
    const e = ref === PLAYER ? "player" : refExpr(ref);
    const [x, y, z, h] = await Promise.all(["GetPos X", "GetPos Y", "GetPos Z", "GetAngle Z"].map((c) => num(`${e}.${c}`)));
    return x === null || y === null || z === null || h === null ? null : { x: r1(x), y: r1(y), z: r1(z), heading: r1(h) };
  }
  async function setPose(ref: string, p: Partial<Pose>) {
    for (const k of ["x", "y", "z"] as const) if (typeof p[k] === "number") await line(`${ref}.SetPos ${k.toUpperCase()} ${p[k]!.toFixed(1)}`);
    if (typeof p.heading === "number") await line(`${ref}.SetAngle Z ${p.heading.toFixed(1)}`);
  }

  /** Is r.ref still the actor this role spawned? After a game reload the saved ids are stale, and the game hands a
   *  freed runtime id to the next PlaceAtMe, so a stale role can point at another role's new actor (2026-12-02: the
   *  subject's fresh actor got the old stimulus id, then "replacing the stimulus" deleted the subject). */
  async function stillOurs(r: Role): Promise<boolean> {
    if (roles.some((x) => x !== r && x.ref === r.ref)) return false;
    // r.baseId: the actual base the spawn produced (a leveled list like VarNCRTrooper spawns some NPC base, never the list)
    const [cur, want] = await Promise.all([g.eval(`${refExpr(r.ref)}.GetBaseObject`), r.baseId ? Promise.resolve(null) : g.eval(String(r.base))]);
    if (!(cur.ok && cur.data?.type === "form")) return false;
    if (r.baseId) return cur.data.form_id === r.baseId;
    return !!(want && want.ok && want.data?.type === "form" && cur.data.form_id === want.data.form_id);
  }

  /** A marker for one `spawn at`: placed, used once, deleted right after the spawn (logged both ways). */
  async function spawnMarker(): Promise<string> {
    const f = await evalForm(g, "player.PlaceAtMe XMarkerHeading 1");
    if (!f) throw new ToolError("couldn't place a spawn marker");
    d.lifecycle?.add({ op: "marker", ref: f.id, addr: f.addr ?? null, base: "XMarkerHeading", by: "bench" });
    return f.id;
  }
  async function dropMarker(id: string) {
    const addr = (await evalForm(g, refExpr(id)).catch(() => null))?.addr ?? null;
    d.lifecycle?.add({ op: "delete", ref: id, addr, base: "XMarkerHeading", by: "bench" });
    await line(`${id}.Disable`);
    await line(`${id}.MarkForDelete`);
  }

  /** Which roles are linked (SetLinkedReference) to which: role ref -> the ref it is linked to (upper-case hex). */
  async function linksOf(list: Role[]): Promise<Map<string, string>> {
    const to = await Promise.all(list.map((x) => evalForm(g, `${refExpr(x.ref)}.GetLinkedRef`).catch(() => null)));
    return new Map(list.flatMap((x, i) => (to[i] ? [[x.ref.toUpperCase(), to[i]!.id]] : [])));
  }

  async function removeRole(r: Role, how?: string) {
    if (how !== "disable") {
      // Nothing may stay linked to a ref we delete: an actor's package (follow / guard / travel to the linked ref) keeps
      // pointing at it, and the AI thread crashed on such an actor 3 s after its hold marker was deleted
      // (engine-facts.md 2026-12-06 14:54). Reset the link (SetLinkedReference with no ref = back to the original,
      // none for our spawns) and let the package re-evaluate before the delete.
      const links = await linksOf(roles.filter((x) => x !== r)).catch(() => new Map<string, string>());
      for (const x of roles) if (x !== r && links.get(x.ref.toUpperCase()) === r.ref.toUpperCase()) {
        await line(`${x.ref}.SetLinkedReference`);
        await line(`${x.ref}.EvaluatePackage`);
        d.lifecycle?.add({ op: "unlink", ref: x.ref, addr: null, base: x.base, name: x.name, role: x.role, by: "bench" });
      }
    }
    if (await stillOurs(r).catch(() => false)) {
      // Empty the inventory before deleting. An actor with no script of its own that carries a scripted item is put on
      // its cell's scripted-reference list (TESObjectREFR::AddReferenceItem 0x00574b30), but TESObjectCELL::RemoveReference
      // (0x0054ca90) only takes it off that list if the actor itself has a script. Deleted, it stays on the list and
      // TESObjectCELL::RunScripts (0x0054c740) reads freed memory: three crashes (S-02, 2026-12-02, 2026-12-03 arm A).
      // RemoveItem takes the actor off the list (TESObjectREFR::RemoveItem calls RemoveScriptedRef).
      const addr = (await evalForm(g, refExpr(r.ref)).catch(() => null))?.addr ?? null;
      d.lifecycle?.add({ op: how === "disable" ? "disable" : "delete", ref: r.ref, addr, base: r.base, name: r.name, role: r.role, by: "bench" });
      if (how !== "disable") await line(`${r.ref}.RemoveAllItems`);
      await line(`${r.ref}.Disable`);
      if (how !== "disable") await line(`${r.ref}.MarkForDelete`);
    }
    roles = roles.filter((x) => x !== r);
    saveRoles();
  }

  /** Every role as the game sees it now: where, alive, enabled, in combat, held, how far off its marks. */
  async function roster() {
    return Promise.all(roles.map(async (r) => {
      const e = refExpr(r.ref);
      const [disabled, dead, health, combat, held] = await Promise.all([`${e}.GetDisabled`, `${e}.GetDead`, `${e}.GetAV Health`, `${e}.IsInCombat`, `${e}.GetRestrained`].map(num));
      const pos = await poseOf(r.ref);
      const offMark = pos && r.marks ? Math.round(Math.hypot(pos.x - r.marks.x, pos.y - r.marks.y)) : null;
      return { ...r, pos, disabled: yes(disabled), dead: yes(dead), health, combat: yes(combat), held: yes(held), offMark };
    }));
  }

  /** The subject's view of the stimulus, now. */
  async function pair(subject = "subject", stimulus = "stimulus"): Promise<PairRead> {
    const S = role(subject), T = role(stimulus);
    const s = refExpr(S.ref), t = refExpr(T.ref);
    const [dist, value, valueBack, los, losBack, facing, light, process, sneaking, combat] = await Promise.all([
      `${s}.GetDistance ${t}`, `${s}.GetDetectionValue ${t}`, `${t}.GetDetectionValue ${s}`, `${s}.GetLOS ${t}`, `${t}.GetLOS ${s}`,
      `${s}.GetHeadingAngle ${t}`, `${t}.GetActorLightAmount`, `${s}.GetActorProcessingLevel`, `${t}.IsSneaking`, `${s}.IsInCombat`,
    ].map(num));
    const [sp, tp] = await Promise.all([poseOf(S.ref), poseOf(T.ref)]);
    let record: PairRead["record"] = null;
    if (g.detection) {
      const r = await g.detection(s).catch(() => null);
      const rec = r?.ok ? r.data?.detected.find((x) => x.form_id.toUpperCase() === T.ref) : undefined;
      if (rec) {
        const placed = rec.pos.length === 3 && rec.pos.every((v) => typeof v === "number") && rec.pos.some((v) => v !== 0);
        const off = placed && tp ? Math.round(Math.hypot(rec.pos[0]! - tp.x, rec.pos[1]! - tp.y, rec.pos[2]! - tp.z)) : null;
        record = { level: rec.level, value: rec.value, los: rec.los, at: placed ? { x: r1(rec.pos[0]!), y: r1(rec.pos[1]!), z: r1(rec.pos[2]!) } : null, off, time: placed ? rec.time : null };
      }
    }
    return {
      subject: S.ref, stimulus: T.ref, dist: dist === null || dist > 1e30 ? null : Math.round(dist), value, valueBack,
      los: yes(los), losBack: yes(losBack), facing: facing === null ? null : Math.round(facing), light, process,
      sneaking: yes(sneaking), combat: yes(combat), record, subjectPos: sp, stimulusPos: tp,
    };
  }

  // ---- steps ----
  const subst = (v: any, vars: Record<string, any>): any => {
    if (typeof v === "string") {
      const whole = v.match(/^\$([A-Za-z_]\w*)(?:\.(\w+))?$/);
      if (whole && whole[1]! in vars) { const x = vars[whole[1]!]; return whole[2] ? x?.[whole[2]] : x; }
      return v.replace(/\$([A-Za-z_]\w*)(?:\.(\w+))?/g, (m, k, f) => (k in vars ? String(f ? vars[k]?.[f] : vars[k]) : m));
    }
    if (Array.isArray(v)) return v.map((x) => subst(x, vars));
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === "steps" ? x : subst(x, vars)]));
    return v;
  };
  const field = (o: any, p: string) => p.split(".").reduce((a, k) => (a == null ? a : a[k]), o);

  async function camShot(a: Record<string, any>): Promise<string> {
    if (!d.cam) throw new ToolError("this Tower has no camera control");
    const shot = String(a.shot ?? "");
    if (shot === "leap") return d.cam.leap();
    const one = async (name: string) => { const p = await poseOf(role(name).ref); if (!p) throw new ToolError(`can't read where ${name} is`); return p; };
    let p: CamPose;
    if (shot === "pov") { // the NPC's-eye view: at its eyes, looking where it looks (a little forward, out of its own head)
      const s = await one(a.role ?? "subject"), f = forward(s.heading), ahead = Number(a.dist ?? 25);
      p = { x: s.x + f.x * ahead, y: s.y + f.y * ahead, z: s.z + Number(a.height ?? EYE), heading: s.heading, pitch: Number(a.pitch ?? 0), fov: Number(a.fov ?? 75) };
    } else if (shot === "closeup") { // in front of the actor, facing it
      const s = await one(a.role ?? "subject"), f = forward(s.heading), dist = Number(a.dist ?? 160);
      p = { x: s.x + f.x * dist, y: s.y + f.y * dist, z: s.z + Number(a.height ?? 105), heading: (s.heading + 180) % 360, pitch: Number(a.pitch ?? 5), fov: Number(a.fov ?? 50) };
    } else if (shot === "two") { // side-on to the line between two actors
      const A = await one(a.a ?? "subject"), B = await one(a.b ?? "stimulus");
      const mid = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 }, span = Math.hypot(B.x - A.x, B.y - A.y);
      const side = headingTo(A, B) + 90 * (a.side === "left" ? -1 : 1), back = Number(a.dist ?? Math.max(350, span * 0.9));
      const f = forward(side);
      const at = { x: mid.x + f.x * back, y: mid.y + f.y * back };
      p = { x: at.x, y: at.y, z: Math.max(A.z, B.z) + Number(a.height ?? 160), heading: headingTo(at, mid), pitch: Number(a.pitch ?? 12), fov: Number(a.fov ?? 60) };
    } else if (shot === "overhead") { // above and behind the actor, looking down at it
      const s = await one(a.role ?? "subject"), up = Number(a.height ?? 900), pitch = Number(a.pitch ?? 55);
      const back = up / Math.tan(rad(pitch)), f = forward(s.heading);
      p = { x: s.x - f.x * back, y: s.y - f.y * back, z: s.z + up, heading: s.heading, pitch, fov: Number(a.fov ?? 55) };
    } else throw new ToolError(`unknown shot "${shot}" (pov, closeup, two, overhead, leap)`);
    return d.cam.pose({ x: r1(p.x), y: r1(p.y), z: r1(p.z), heading: r1(p.heading), pitch: p.pitch, fov: p.fov });
  }

  async function runStep(run: Run, raw: Step, vars: Record<string, any>, t0: number): Promise<void> {
    if (stopFlag) throw new Error("stopped");
    if (!d.stageAlive()) throw new Error("the game stopped answering");
    const s = subst(raw, vars) as Step;
    const { do: kind, ...a } = s;
    const t = () => Math.round((Date.now() - t0) / 100) / 10;
    const row = (ok: boolean, note?: string, data?: unknown) => { run.log.push({ t: t(), step: `${kind} ${JSON.stringify(a).slice(0, 160)}`, ok, note, data }); d.notify?.(run); };
    switch (kind) {
      case "spawn": {
        const name = String(a.role), base = String(a.base);
        const old = roles.find((x) => x.role === name);
        if (old && a.reuse) { // bring the same actor back, like a fresh spawn would
          await line(`${old.ref}.Enable`);
          await line(`${old.ref}.MoveTo ${a.near ? role(String(a.near)).ref : "player"}`);
          row(true, `reused ${old.ref}`);
          return;
        }
        if (old) await removeRole(old, "delete");
        let by = a.near ? refExpr(role(String(a.near)).ref) : "player", dist = Number(a.dist ?? 400), dir = Number(a.dir ?? 0);
        let usedMarker: string | null = null;
        if (a.at && typeof a.at === "object") {
          const want = { x: Number(a.at.x), y: Number(a.at.y), z: Number(a.at.z ?? (await evalNum(g, "player.GetPos Z"))) };
          const p = (await navNearest(g, want, 600).catch(() => null))?.point ?? want;
          const m = await spawnMarker(); usedMarker = m;
          for (const k of ["x", "y", "z"] as const) await line(`${m}.SetPos ${k.toUpperCase()} ${p[k].toFixed(1)}`);
          if (a.at.heading !== undefined) await line(`${m}.SetAngle Z ${Number(a.at.heading).toFixed(1)}`);
          by = refExpr(m); dist = 0; dir = 0;
        }
        const r = await g.eval(`${by}.PlaceAtMe ${base} 1 ${dist} ${dir}`);
        if (usedMarker) await dropMarker(usedMarker);
        const id = r.ok && r.data?.type === "form" ? String(r.data.form_id).toUpperCase() : null;
        if (!id) throw new ToolError(`PlaceAtMe ${base}: ${r.err ?? "no ref came back"}`);
        const nm = await evalStr(g, `GetName ${refExpr(id)}`).catch(() => null);
        const b = await g.eval(`${refExpr(id)}.GetBaseObject`).catch(() => null);
        const baseId = b?.ok && b.data?.type === "form" ? b.data.form_id : undefined;
        d.lifecycle?.add({ op: "spawn", ref: id, addr: r.data?.addr ?? null, base, name: nm || null, role: name, by: "bench" });
        if (a.at && typeof a.at === "object" && a.at.heading !== undefined) await line(`${id}.SetAngle Z ${Number(a.at.heading).toFixed(1)}`);
        roles = roles.filter((x) => x.role !== name).concat({ role: name, ref: id, base, baseId, name: nm || null, marks: null });
        saveRoles();
        row(true, `${name} = ${id} (${nm || base})`, { ref: id });
        return;
      }
      case "adopt": {
        const name = String(a.role), id = String(a.ref ?? "").toUpperCase();
        if (!/^[0-9A-F]{8}$/.test(id)) throw new ToolError("adopt needs ref: an 8-digit hex form id");
        if (roles.some((x) => x.ref === id)) throw new ToolError(`${id} is already the role ${roles.find((x) => x.ref === id)!.role}`);
        const f = await evalForm(g, refExpr(id));
        if (!f) throw new ToolError(`${id} isn't in the game`);
        const b = await g.eval(`${refExpr(id)}.GetBaseObject`).catch(() => null);
        const baseId = b?.ok && b.data?.type === "form" ? b.data.form_id : undefined;
        const nm = await evalStr(g, `GetName ${refExpr(id)}`).catch(() => null);
        const old = roles.find((x) => x.role === name);
        if (old) await removeRole(old, "delete");
        roles = roles.filter((x) => x.role !== name).concat({ role: name, ref: id, base: baseId ?? "?", baseId, name: nm || null, marks: null });
        saveRoles();
        d.lifecycle?.add({ op: "adopt", ref: id, addr: f.addr ?? null, base: baseId, name: nm || null, role: name, by: "bench" });
        row(true, `${name} = ${id} (${nm || baseId}), adopted`);
        return;
      }
      case "remove": { const r = role(String(a.role)); await removeRole(r, a.how); row(true, `${r.role} (${r.ref}) ${a.how === "disable" ? "disabled" : "deleted"}`); return; }
      case "clear": {
        const picked = roles.filter((x) => !a.prefix || x.role.startsWith(String(a.prefix)));
        // Whatever others are linked to (the hold marker) goes last, after the actors whose packages point at it.
        const targets = new Set((await linksOf(picked).catch(() => new Map<string, string>())).values());
        const gone = [...picked.filter((x) => !targets.has(x.ref.toUpperCase())), ...picked.filter((x) => targets.has(x.ref.toUpperCase()))];
        for (const r of gone) await removeRole(r, a.how);
        row(true, gone.length ? gone.map((r) => `${r.role} ${r.ref}`).join(", ") : "nothing to clear");
        return;
      }
      case "kill": await line(`${role(String(a.role)).ref}.Kill`); row(true); return;
      case "revive": {
        const r = role(String(a.role));
        await line(`${r.ref}.Resurrect 0`);
        if (r.marks) await setPose(r.ref, r.marks);
        row(true);
        return;
      }
      case "place": {
        const r = role(String(a.role));
        if (a.from !== undefined) {
          const o = await poseOf(role(String(a.from)).ref);
          if (!o) throw new ToolError(`can't read where ${a.from} is`);
          const f = forward(o.heading + Number(a.angle ?? 0)), dist = Number(a.dist ?? 500);
          const at = { x: o.x + f.x * dist, y: o.y + f.y * dist, z: o.z + 10 };
          await setPose(r.ref, { ...at, heading: a.face === false ? undefined : headingTo(at, o) });
          row(true, `${a.role} ${dist} from ${a.from} at ${Number(a.angle ?? 0)} deg`, at);
        } else {
          await setPose(r.ref, { x: a.x, y: a.y, z: a.z, heading: a.heading });
          row(true);
        }
        return;
      }
      case "face": {
        const r = role(String(a.role));
        let h: number;
        if (typeof a.toward === "number") h = a.toward;
        else {
          const [me, it] = await Promise.all([poseOf(r.ref), poseOf(role(String(a.toward)).ref)]);
          if (!me || !it) throw new ToolError("can't read positions");
          h = headingTo(me, it);
        }
        await setPose(r.ref, { heading: h });
        row(true, `heading ${h}`);
        return;
      }
      case "marks": {
        for (const r of roles.filter((x) => !a.role || x.role === a.role)) r.marks = await poseOf(r.ref);
        saveRoles();
        row(true, roles.map((r) => `${r.role} ${r.marks ? `${r.marks.x},${r.marks.y}` : "?"}`).join("; "));
        return;
      }
      case "reset": {
        for (const r of roles.filter((x) => !a.role || x.role === a.role)) {
          await line(`${r.ref}.StopCombat`);
          if (r.marks) await setPose(r.ref, r.marks);
          await line(`${r.ref}.ResetHealth`);
          await line(`${r.ref}.EvaluatePackage`);
        }
        row(true);
        return;
      }
      case "sneak": await line(`${role(String(a.role)).ref}.SetForceSneak ${Number(a.on) ? 1 : 0}`); row(true); return;
      case "hold": await line(`${role(String(a.role)).ref}.SetRestrained ${a.on === false ? 0 : 1}`); row(true); return;
      case "outfit": { const r = role(String(a.role)); await line(`${r.ref}.AddItem ${a.item} 1`); await line(`${r.ref}.EquipItem ${a.item}`); row(true); return; }
      case "idle": await line(`${role(String(a.role)).ref}.PlayIdle ${a.anim}`); row(true); return;
      case "package": { const r = role(String(a.role)); await line(`${r.ref}.AddScriptPackage ${a.pkg}`); await line(`${r.ref}.EvaluatePackage`); row(true); return; }
      case "time": await line(`set GameHour to ${Number(a.hour)}`); row(true); return;
      case "weather": await line(a.id ? `ForceWeather ${a.id}` : "ReleaseWeatherOverride"); row(true); return;
      case "console": await line(String(a.line)); row(true); return;
      case "ai": { const r = role(String(a.role)); await line(`${r.ref}.SetActorsAI ${a.on === false || Number(a.on) === 0 ? 0 : 1}`); row(true, `${r.role} AI ${a.on === false || Number(a.on) === 0 ? "off" : "on"}`); return; }
      case "noise": {
        if (a.level === "none") { row(true, "no noise (control arm)"); return; }
        const r = role(String(a.role)), by = a.by ? role(String(a.by)) : r;
        await line(`${r.ref}.CreateDetectionEvent ${by.ref} ${Number(a.level)}${a.sound !== undefined ? ` ${Number(a.sound)}` : ""}`); // 3rd arg defaults to 3 in the engine (Cmd_CreateDetectionEvent 0x005dac80)
        row(true, `noise ${Number(a.level)}${a.sound !== undefined ? `/${Number(a.sound)}` : ""} at ${r.role}${a.by ? ` (made by ${by.role})` : ""}`);
        return;
      }
      case "player": {
        freshState();
        // Keep the player (the camera carrier) out of NPCs' perception. Invisibility > 0 zeroes the visual term of the
        // detection formula (fnv_decomp Actor::GetDetectionLevelAgainstActor 0x008a0d10), and a still player's other
        // terms stay below zero: in game 114 -> -12 at 400 in plain view, NPC-to-NPC detection untouched. tdetect is NOT
        // a player-only switch: it turns off every actor's detection (2026-12-02).
        if (typeof a.detect === "boolean") { await line(`player.SetAV Invisibility ${a.detect ? 0 : 1}`); state.playerDetect = a.detect; saveState(); }
        if (typeof a.alpha === "number") await line(`player.SetActorAlpha ${a.alpha}`);
        row(true, `player detectable: ${state.playerDetect}`);
        return;
      }
      case "eval": { const r = await g.eval(String(a.expr)); row(r.ok, r.err, r.data); return; }
      case "sample": { const p = await pair(a.subject, a.stimulus); run.samples.push({ t: t(), label: a.label, pair: p }); row(true, brief(p)); return; }
      case "watch": {
        const secs = Math.min(300, Math.max(0, Number(a.secs ?? 5))), every = Math.max(0.25, Number(a.every ?? 1));
        const end = Date.now() + secs * 1000;
        let n = 0;
        while (Date.now() < end) {
          if (stopFlag) throw new Error("stopped");
          const at = Date.now();
          const p = await pair(a.subject, a.stimulus);
          run.samples.push({ t: t(), label: a.label, pair: p });
          n++;
          d.notify?.(run);
          const wait = every * 1000 - (Date.now() - at);
          if (wait > 0) await sleep(Math.min(wait, end - Date.now()));
        }
        const last = run.samples[run.samples.length - 1];
        row(true, `${n} samples${last ? `; last: ${brief(last.pair)}` : ""}`);
        return;
      }
      case "why": {
        const S = role(String(a.subject ?? "subject")), T = role(String(a.stimulus ?? "stimulus"));
        if (!benchSettings) benchSettings = await readSettings(g);
        const live = await readInputs(g, S.ref, T.ref), r = detect(live.inputs, benchSettings), tol = Number(a.tol ?? 1);
        const sneakOk = a.sneaking === undefined || live.inputs.targetSneaking === Boolean(a.sneaking); // a "sneak" arm whose target stands up tests nothing
        const ok = live.engine !== null && Math.abs(live.engine - r.value) <= tol && (!a.state || a.state === r.state) && sneakOk;
        run.checks[ok ? "pass" : "fail"]++;
        row(ok, `formula ${r.value} (${r.state}) vs engine ${live.engine ?? "?"} at ${Math.round(live.inputs.dist)}${a.state ? `; expected ${a.state}` : ""}${sneakOk ? "" : `; target sneaking ${live.inputs.targetSneaking}, expected ${Boolean(a.sneaking)}`}`, { formula: r.value, engine: live.engine, state: r.state, parts: r.parts, inputs: live.inputs });
        return;
      }
      case "expect": {
        const pick = a.label ? run.samples.filter((x) => x.label === a.label) : run.samples;
        const of = String(a.of ?? "last");
        const vals = (of === "last" ? pick.slice(-1) : pick).map((x) => field(x.pair, String(a.field)));
        const test = (v: any) => {
          if ("exists" in a) return a.exists ? v != null : v == null;
          if (typeof v !== "number" && ("lt" in a || "gt" in a || "between" in a)) return false;
          if ("lt" in a && !(v < Number(a.lt))) return false;
          if ("gt" in a && !(v > Number(a.gt))) return false;
          if ("between" in a && !(v >= Number(a.between[0]) && v <= Number(a.between[1]))) return false;
          if ("eq" in a && v !== a.eq) return false;
          if ("ne" in a && v === a.ne) return false;
          return true;
        };
        const ok = vals.length > 0 && (of === "any" ? vals.some(test) : vals.every(test));
        run.checks[ok ? "pass" : "fail"]++;
        row(ok, `${a.note ?? a.field}: ${vals.length ? JSON.stringify(of === "last" ? vals[0] : vals.slice(-6)) : "no samples"}`);
        return;
      }
      case "snap": {
        const file = path.join(d.dataDir, "snaps", `${run.id}-${String(run.snaps.length + 1).padStart(2, "0")}${a.label ? "-" + String(a.label).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 30) : ""}.jpg`);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const r = await d.shot(file);
        if (r.ok) run.snaps.push(path.basename(file));
        row(r.ok, r.ok ? path.basename(file) : r.err);
        return;
      }
      case "cam": row(true, await camShot(a)); return;
      case "mind": {
        if (!d.think) throw new ToolError("this Tower has no model config");
        const m = await d.think(role(String(a.role ?? "subject")).ref, a.model);
        row(true, `${m.model} (${m.ms} ms): thinks "${m.thought}"; says ${m.says ? `"${m.says}"` : "nothing"}`, m);
        return;
      }
      case "wait": await sleep(Math.min(300, Math.max(0, Number(a.secs ?? 1))) * 1000); row(true); return;
      case "note": row(true, String(a.text ?? "")); return;
      case "each": {
        const items = Array.isArray(a.in) ? a.in : [];
        const v = String(a.var ?? "x");
        for (const it of items) for (const st of (raw.steps as Step[]) ?? []) await runStep(run, st, { ...vars, [v]: subst(it, vars) }, t0);
        return;
      }
      default: throw new ToolError(`unknown step "${kind}" (${Object.keys(STEP_HELP).join(", ")})`);
    }
  }

  async function execute(run: Run, steps: Step[]) {
    const t0 = Date.now();
    try {
      for (const st of steps) await runStep(run, st, {}, t0);
      run.status = "done";
    } catch (e) {
      const msg = (e as Error).message;
      run.status = msg === "stopped" ? "stopped" : "failed";
      run.error = msg;
      run.log.push({ t: Math.round((Date.now() - t0) / 100) / 10, step: "(stopped)", ok: false, note: msg });
    } finally {
      run.endedAt = new Date().toISOString();
      run.roles = JSON.parse(JSON.stringify(roles));
      const since = Date.parse(run.startedAt);
      run.events = d.world ? d.world.entries.filter((w) => w.at >= since) : [];
      fs.writeFileSync(runFile(run.id), JSON.stringify(run, null, 1));
      current = null;
      d.notify?.(run);
    }
  }

  /** Start a recipe (by name) or ad-hoc steps. Resolves when it finishes or after `waitS`, whichever is first. */
  async function run(o: { recipe?: string; name?: string; steps?: Step[]; wait?: number }): Promise<Run> {
    freshState(); // roles from an earlier game session are gone (and their ids reused)
    if (current) throw new ToolError(`a run is going: ${current.name} (${current.id}); bench_reset stops it`);
    if (!d.stageAlive()) throw new ToolError("the game isn't connected");
    let rec: Recipe;
    if (o.recipe) {
      const r = recipes().find((x) => x.name === o.recipe);
      if (!r) throw new ToolError(`no recipe "${o.recipe}" (have: ${recipes().map((x) => x.name).join(", ") || "none"})`);
      rec = r;
    } else if (Array.isArray(o.steps)) rec = { name: o.name ?? "adhoc", steps: o.steps };
    else throw new ToolError("give recipe or steps");
    const plugin = d.pluginVersion();
    if (rec.needs && !atLeast(plugin, rec.needs)) throw new ToolError(`${rec.name} needs VaultStage ${rec.needs}; the game runs ${plugin ?? "an unknown version"}`);
    const now = new Date();
    const id = `${now.toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-")}-${rec.name.replace(/[^A-Za-z0-9_-]/g, "")}`;
    const r: Run = { id, name: rec.name, about: rec.about, startedAt: now.toISOString(), status: "running", plugin, log: [], samples: [], events: [], snaps: [], checks: { pass: 0, fail: 0 }, roles: [] };
    current = r;
    stopFlag = false;
    const done = execute(r, rec.steps);
    const waitS = Math.min(600, Math.max(0, Number(o.wait ?? 0)));
    await Promise.race([done, sleep(waitS * 1000)]);
    return r;
  }

  async function stop() { stopFlag = true; for (let i = 0; i < 40 && current; i++) await sleep(250); return { stopped: !current }; }

  return {
    recipes, history, getRun, pair, roster, roles: () => roles, current: () => current, run, stop,
    reset: async () => { await stop(); return run({ name: "reset", steps: [{ do: "reset" }], wait: 30 }); },
    status: () => ({ running: current ? { id: current.id, name: current.name, steps: current.log.length, samples: current.samples.length } : null, roles, recipes: recipes().map((r) => ({ name: r.name, about: r.about, needs: r.needs, steps: r.steps.length })), steps: STEP_HELP, history: history(), plugin: d.pluginVersion() }),
  };
}
export type Bench = ReturnType<typeof createBench>;

/** One line for a reading. */
export function brief(p: PairRead): string {
  const rec = p.record ? `record ${p.record.value}${p.record.off !== null ? `, ${p.record.off} off` : ", never placed"}` : "no record";
  return `dist ${p.dist ?? "?"}, value ${p.value ?? "?"}, los ${p.los ?? "?"}, facing ${p.facing ?? "?"}, ${rec}`;
}
