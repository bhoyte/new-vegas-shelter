// Tower (new-vegas-shelter): the show's control plane (ADR-003). Owns the database (vault.ts),
// chat (chathub.ts + desk.ts), OBS, the job runner and the stage link; serves the control window
// (public/index.html), the stream overlay (public/overlay.html) and an agent-friendly HTTP API.
//
//   node src/server.ts [--port 7078] [--stage-dir <path>] [--data <dir>] [--open] [--lan]
//
// Started from cp2077-live/tower/src/server.ts (2026-11-22): kept args, feed, SSE, brief, chat /
// OBS / ops routes, supervisor restart and self-update; dropped the CP2077 rounds, catalog,
// program, camera and bench. Port 7078 so both Towers can run at once.

import * as http from "node:http";
import * as fs from "node:fs";
import * as path from "node:path";
import { randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { StageLink, DEFAULT_MOD_DIR, type StageEvent } from "./stage-link.ts";
import { Recorder } from "./recorder.ts";
import { Ops } from "./ops.ts";
import { ObsLink } from "./obs.ts";
import { ChatHub, type ChatMode } from "./chathub.ts";
import { Vault, RULES, PACKAGES, JOBS, type MissionEnd, type Special } from "./vault.ts";
import { Desk, HOW_TO } from "./desk.ts";
import { buildTools } from "./tower-tools.ts";
import { WorldLog, isWorldEvent } from "./world-events.ts";
import { createBench } from "./bench.ts";
import { packet, think } from "./mind.ts";
import type { Game } from "./tools.ts";
import { handleMcp } from "./mcp.ts";
import { awareness, forgetName } from "./awareness.ts";
import { setLandmarks } from "./describe.ts";
import { Witness } from "./witness.ts";
import { Lifecycle, crashCheck } from "./lifecycle.ts";
import { Vision } from "./vision.ts";
import { Lines } from "./line.ts";
import { Speech } from "./speech.ts";
import { Settle } from "./settle.ts";
import { World, siteLine } from "./places.ts";
import { PerceptionLog, diff as plogDiff, diffCorpses, enrich as plogEnrich, line as plogLine } from "./perception-log.ts";
import { CharacterMemory } from "./memory-db.ts";
import { executeAction } from "./direct.ts";
import { FirefightManager } from "./firefight.ts";
import { readSettings, type Settings } from "./detect.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const REPO = path.resolve(ROOT, "..");

// ---- args -------------------------------------------------------------------------------------
const argv = process.argv.slice(2);
const opt = (k: string, d: string) => {
  const i = argv.indexOf("--" + k);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : d;
};
const has = (k: string) => argv.includes("--" + k);
const PORT = Number(opt("port", "7078"));
const STAGE_DIR = opt("stage-dir", process.env.VAULTSTAGE_DIR ?? DEFAULT_MOD_DIR);
const DATA_DIR = path.resolve(opt("data", path.join(ROOT, "data")));
const LAN = has("lan");
const TOKEN = LAN ? randomBytes(9).toString("base64url") : null;
const SUPERVISED = process.env.TOWER_SUPERVISED === "1";
const RESTART_CODE = 75;
const TOWER_STARTED = new Date().toISOString();
fs.mkdirSync(DATA_DIR, { recursive: true });

// ---- feed, alerts, SSE --------------------------------------------------------------------------
const FEED_MAX = 800;
let feedSeq = 0;
const feed: { seq: number; at: number; e: StageEvent | Record<string, unknown> }[] = [];
const alerts: { at: number; level: "info" | "warn" | "error"; text: string }[] = [];
const clients = new Set<http.ServerResponse>();
function broadcast(type: string, data: unknown) {
  const msg = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of clients) c.write(msg);
}
function pushFeed(e: StageEvent | Record<string, unknown>) {
  feed.push({ seq: ++feedSeq, at: Date.now(), e });
  if (feed.length > FEED_MAX) feed.shift();
  if (e.ev !== "hb") broadcast("event", e);
}
function alert(level: "info" | "warn" | "error", text: string) {
  alerts.push({ at: Date.now(), level, text });
  if (alerts.length > 50) alerts.shift();
  pushFeed({ ev: "tower.alert", level, text });
  broadcast("alert", { level, text });
  console.log(`[${level}] ${text}`);
}

// ---- core objects -------------------------------------------------------------------------------
const link = new StageLink(STAGE_DIR);
const rec = new Recorder(DATA_DIR);
const ops = new Ops(REPO);
ops.onChange = () => broadcast("ops", opsSummary());
const obs = new ObsLink(DATA_DIR, (lvl, t) => alert(lvl, t));
const vault = new Vault(path.join(DATA_DIR, "vault.db"));
const charMem = new CharacterMemory(path.join(DATA_DIR, "character-memory.db"));
const vaultFeed = (e: Record<string, unknown>) => { pushFeed(e); rec.onEvent(e); };
// chat is assigned right below; the desk only speaks after a chat line or a mission, by which time it exists
// eslint-disable-next-line prefer-const
let chat: ChatHub;
const desk = new Desk({ vault, say: (p, g, x, k, u) => chat.sayTo(p, g, x, k, u), feed: vaultFeed });
chat = new ChatHub({ dataDir: DATA_DIR, port: PORT, onLine: (m) => desk.onChat(m, Date.now()), alert, feed: pushFeed });

// ---- persisted prefs and autostart ----------------------------------------------------------------
const PREFS = { openOnStage: true, squadSize: 8, camHotkey: "F10", camMarkKey: "F11", readyKey: "F8" };
const SETTINGS_FILE = path.join(DATA_DIR, "settings.json");
try { Object.assign(PREFS, JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8")).prefs ?? {}); } catch { /* first run */ }
function saveSettings() {
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify({ prefs: PREFS }, null, 1));
}
const STARTUP_FILE = process.env.APPDATA
  ? path.join(process.env.APPDATA, "Microsoft", "Windows", "Start Menu", "Programs", "Startup", "nv-shelter-tower.cmd")
  : null;
const autostartEnabled = () => !!STARTUP_FILE && fs.existsSync(STARTUP_FILE);
function setAutostart(on: boolean) {
  if (!STARTUP_FILE) throw new Error("autostart is only available on Windows");
  if (on) {
    const launcher = path.join(REPO, "START-TOWER.cmd");
    fs.writeFileSync(STARTUP_FILE, `@echo off\r\nrem Starts Tower at login (new-vegas-shelter). Remove this file or untick it in Tower > Ops to stop.\r\nstart "NV Tower" /min "${launcher}" /autostart\r\n`);
  } else if (fs.existsSync(STARTUP_FILE)) fs.unlinkSync(STARTUP_FILE);
}
function opsSummary() {
  const jobs = ops.list(40);
  return { mode: ops.mode, supervised: SUPERVISED, autostart: autostartEnabled(), openOnStage: PREFS.openOnStage, running: jobs.filter((j) => j.status === "running").length, jobs };
}

// ---- camera (S-02e): overhead telephoto view and "leap back to the player" --------------------------------
// Vanilla console only (script.run): tfc and fov. tfc is a toggle and nothing reports whether the free camera is on,
// so Tower remembers what it set (data/cam.json) and only toggles what it turned on itself.
interface CamState { mode: "normal" | "overhead"; returnTo: { x: number; y: number; z: number; heading: number } | null; fov: number; hudHidden?: boolean; hudPrev?: number; fallMin?: number; boot?: string; shotFov?: number }
const CAM_FILE = path.join(DATA_DIR, "cam.json");
const cam: CamState = { mode: "normal", returnTo: null, fov: 75 };
try { Object.assign(cam, JSON.parse(fs.readFileSync(CAM_FILE, "utf8"))); } catch { /* first run */ }
const saveCam = () => fs.writeFileSync(CAM_FILE, JSON.stringify(cam, null, 1));
async function runLine(line: string) {
  const a = await link.send("script.run", { line }, { timeoutMs: 5000 });
  if (!a.ok) throw new Error(`${line}: ${a.err}`);
}
/** script.run can't report an unknown command; compile it as an expression first so a typo shows up as an error. */
async function checkCompiles(line: string) {
  const a = await link.send("script.eval", { expr: line }, { timeoutMs: 5000 });
  if (!a.ok && a.err === "does not compile") throw new Error(`the game doesn't know: ${line}`);
}
async function evalNum(expr: string): Promise<number> {
  const a = await link.send("script.eval", { expr }, { timeoutMs: 5000 });
  const n = Number((a.data as any)?.num);
  if (!a.ok || !Number.isFinite(n)) throw new Error(`${expr}: ${a.err ?? "no number"}`);
  return n;
}
/**
 * Lift the view behind and above the player, tilted down, telephoto, frozen with the free camera; then put the
 * player straight back on the ground (the frozen view stays), so nothing falls. HUD hidden.
 * Defaults from the 2026-11-26 shots: 1700 up / 40 deg looked over a roof that hid a third of the frame.
 */
// Two shots. Outside: high and telephoto (clears rooftops); inside the 2200-up shot ended inches from a rug
// (2026-11-27, cause unknown). Inside: the host's hand-flown saloon view (2026-11-27): the camera 356 above the
// ceiling (the ceiling and far walls aren't drawn from above, so the room reads as a cutaway), 42 deg down, fov 70,
// back 0.81 x its height above the feet. The ceiling comes from a ray straight up (JIP GetP2PRayCastRange,
// engine-facts.md); with no ceiling found it uses the saloon's 611 above the feet.
// EYE = first-person camera height above the feet, measured 118 in the saloon with the two-point reticle method.
const SHOTS = { exterior: { up: 2200, pitch: 55, fov: 30 }, interior: { aboveCeiling: 356, camNoCeiling: 611, backRatio: 0.81, pitch: 42, fov: 70 } };
const EYE = 118, RAY_UP = 5000;
/** Ceiling height above the feet at (x, y), or null when the ray hits nothing within RAY_UP. */
async function ceilingAbove(x: number, y: number, z: number): Promise<number | null> {
  const top = z + RAY_UP;
  const d = await evalNum(`GetP2PRayCastRange ${x.toFixed(1)} ${y.toFixed(1)} ${(z + 10).toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)} ${top.toFixed(1)}`);
  return d >= 1 ? top - d - z : null; // the distance from the hit to the far point; nothing hit gives ~0.001 (2026-11-27)
}
// The vanilla HUD (health, AP, compass, crosshair) is hidden with JohnnyGuitar's visibility override, not `tm`: `tm`
// hides every menu, the members' spoken lines included (spike S-03). 131071 = all 17 elements on, the game's normal value.
async function hideHud() {
  if (cam.hudHidden) return;
  cam.hudPrev = await evalNum("GetHUDVisibilityOverride").catch(() => 131071);
  await runLine("SetHUDVisibilityOverride 0");
  cam.hudHidden = true; saveCam();
}
async function showHud() {
  if (!cam.hudHidden) return;
  await runLine(`SetHUDVisibilityOverride ${cam.hudPrev || 131071}`);
  cam.hudHidden = false; saveCam();
}
async function camOverhead(o: { back?: number; up?: number; pitch?: number; fov?: number } = {}) {
  if (cam.mode === "overhead") return "already overhead";
  const inside = (await evalNum("player.IsInInterior")) === 1;
  const shot = inside ? SHOTS.interior : SHOTS.exterior;
  const pitch = o.pitch ?? shot.pitch, fov = o.fov ?? shot.fov;
  const x = await evalNum("player.GetPos X"), y = await evalNum("player.GetPos Y"), z = await evalNum("player.GetPos Z"), heading = await evalNum("player.GetAngle Z");
  const r = (heading * Math.PI) / 180;
  let up: number, back: number, ceilNote = "";
  if (inside) {
    const S = SHOTS.interior;
    const ceil = o.up === undefined ? await ceilingAbove(x, y, z) : null;
    const camAboveFeet = o.up !== undefined ? o.up + EYE : ceil !== null ? ceil + S.aboveCeiling : S.camNoCeiling;
    up = Math.round(camAboveFeet - EYE); // the player is lifted; the camera sits EYE above its feet
    back = o.back ?? Math.round(camAboveFeet * S.backRatio);
    ceilNote = ceil !== null ? `, ceiling ${Math.round(ceil)} above the feet` : o.up === undefined ? ", no ceiling found" : "";
  } else {
    up = o.up ?? SHOTS.exterior.up;
    back = o.back ?? Math.round(up / Math.tan((pitch * Math.PI) / 180)); // aim the centre of the view at the player's spot
  }
  cam.returnTo = { x, y, z, heading };
  cam.boot = String(link.lastHb?.boot ?? "");
  // 2026-11-27: the lift up and back down killed the player (the landing seems to count from the highest point).
  // 2026-12-08: stray firefight rounds killed the invisible player body in iso, and toggling F10 back crashed in
  // PlayerCharacter update (0x008B0290). While in iso: no fall damage, SetGhost 1 (immune to hits/damage), and invisible.
  cam.fallMin = await evalNum("GetNumericGameSetting fJumpFallHeightMin");
  await checkCompiles("player.SetActorAlpha 0");
  saveCam();
  await runLine("setgs fJumpFallHeightMin 1000000");
  await runLine("player.SetGhost 1");
  await runLine("player.SetActorAlpha 0");
  await runLine(`player.SetPos X ${(x - back * Math.sin(r)).toFixed(1)}`);
  await runLine(`player.SetPos Y ${(y - back * Math.cos(r)).toFixed(1)}`);
  await runLine(`player.SetPos Z ${(z + up).toFixed(1)}`);
  await runLine(`player.SetAngle X ${pitch}`);
  await runLine(`fov ${fov}`);
  cam.shotFov = fov;
  await runLine("tfc");
  cam.mode = "overhead";
  saveCam();
  // the view is frozen now: the player goes back down where it stood (no fall, no crippled legs)
  await runLine(`player.SetPos X ${x.toFixed(1)}`);
  await runLine(`player.SetPos Y ${y.toFixed(1)}`);
  await runLine(`player.SetPos Z ${(z + 20).toFixed(1)}`);
  await runLine("player.SetAngle X 0");
  await hideHud();
  return `${inside ? "interior" : "exterior"} overhead: ${back} back, ${up} up${ceilNote}, pitch ${pitch}, fov ${fov}, HUD hidden, player ghosted`;
}
/** Back to the player: free camera off, player back where it stood, level, default fov. */
async function camLeap() {
  // Guard against leaping back into a dead PlayerCharacter ragdoll (crashed at 0x008B0290 on 2026-12-08)
  if ((await evalNum("player.GetDead").catch(() => 0)) === 1) await runLine("player.Resurrect 1");
  if (cam.mode === "overhead") await runLine("tfc");
  cam.mode = "normal";
  saveCam();
  const t = cam.returnTo;
  if (t) {
    await runLine(`player.SetPos X ${t.x.toFixed(1)}`);
    await runLine(`player.SetPos Y ${t.y.toFixed(1)}`);
    await runLine(`player.SetPos Z ${(t.z + 20).toFixed(1)}`);
    await runLine(`player.SetAngle Z ${t.heading.toFixed(1)}`);
  }
  await runLine("player.SetAngle X 0");
  await runLine(`fov ${cam.fov}`);
  await showHud();
  await runLine("player.SetActorAlpha 1");
  await runLine("player.SetGhost 0");
  if (cam.fallMin !== undefined) await runLine(`setgs fJumpFallHeightMin ${cam.fallMin}`);
  for (const av of ["PerceptionCondition", "EnduranceCondition", "LeftAttackCondition", "RightAttackCondition", "LeftMobilityCondition", "RightMobilityCondition"]) await runLine(`player.RestoreAV ${av} 100`);
  return t ? `back at ${t.x.toFixed(0)}, ${t.y.toFixed(0)}` : "free camera off (no saved spot)";
}

/**
 * Move the player to x, y in the Mojave, on the ground (places.ts), facing `heading`. The engine's own move: JIP
 * MoveToCell is MoveTo with a position (the game queues it and loads the cells itself, a loading screen for a far
 * move), where the old SetPos jumps put the player there and left the loading to catch up. Normal camera only.
 */
async function playerGoto(t: { x: number; y: number; heading?: number }) {
  const w = theWorld();
  if (!w) throw new Error("no world map: run tools/places/world-map.py");
  if (cam.mode === "overhead") throw new Error("the camera is overhead: cam_leap first");
  const gz = w.ground(t.x, t.y);
  if (gz === null) throw new Error(`${Math.round(t.x)}, ${Math.round(t.y)} is off the map`);
  const c = w.cellAt(t.x, t.y);
  if (c?.water !== null && c?.water !== undefined && gz < c.water + 50) throw new Error(`${Math.round(t.x)}, ${Math.round(t.y)} is under water`);
  const t0 = Date.now();
  await runLine(`player.MoveToCell ${w.world} ${t.x.toFixed(1)} ${t.y.toFixed(1)} ${(gz + 40).toFixed(1)}`);
  let at: { x: number; y: number; z: number } | null = null;
  while (!at && Date.now() - t0 < 90_000) {
    await new Promise((res) => setTimeout(res, 1000));
    if (stageState() !== "VAULT") continue;
    try {
      const [x, y, z] = await Promise.all(["player.GetPos X", "player.GetPos Y", "player.GetPos Z"].map(evalNum));
      if (Math.hypot(x - t.x, y - t.y) < 300) at = { x, y, z };
    } catch { /* loading */ }
  }
  if (!at) throw new Error("asked the game to move the player; not there after 90 s");
  // 2026-12-06: after a far MoveToCell the player hung in the falling pose an inch off the ground, bobbing ~30 up and
  // down; `player.MoveTo player` (the engine places it again where it is) set it down at once. So always, once there.
  await new Promise((res) => setTimeout(res, 1500));
  await runLine("player.MoveTo player");
  // Being at x, y isn't arriving: the position changes at once, the cells load after (2026-12-06: the "leave
  // Goodsprings" pop-up came up mid-move and the player was left falling in place). Wait for no menu and the feet
  // still and near the ground on 3 reads in a row.
  const zs: number[] = [];
  let menu = 0, landed = false;
  const tLand = Date.now();
  while (!landed && Date.now() - tLand < 30_000) {
    await new Promise((res) => setTimeout(res, 500));
    try {
      menu = await evalNum("MenuMode");
      const z = await evalNum("player.GetPos Z");
      zs.push(z);
      const last = zs.slice(-3);
      landed = menu === 0 && last.length === 3 && Math.max(...last) - Math.min(...last) < 2 && Math.abs(z - gz) < 150;
    } catch { zs.length = 0; }
  }
  if (!landed) throw new Error(`moved, but not settled on the ground after 30 s (${menu ? "a menu or pop-up is open" : `feet at ${zs.slice(-3).map((z) => Math.round(z)).join(", ")}, ground ${Math.round(gz)}`}): look at the game`);
  at.z = zs[zs.length - 1];
  if (t.heading !== undefined) await runLine(`player.SetAngle Z ${t.heading.toFixed(1)}`);
  const heading = t.heading ?? await evalNum("player.GetAngle Z");
  cam.returnTo = { ...at, heading };
  saveCam();
  const r = w.read(at.x, at.y);
  return { text: `moved to ${Math.round(at.x)}, ${Math.round(at.y)}, ${Math.round(at.z)} (ground ${Math.round(gz)}) in ${((Date.now() - t0) / 1000).toFixed(1)} s` + (r ? `; ${siteLine(r)}` : ""), data: { at, heading, ground: Math.round(gz), site: r } as Record<string, unknown> };
}

/**
 * The free camera at an absolute pose: eye position, heading, pitch (down is positive), fov. For the bench's shots
 * relative to NPCs (bench.ts camShot: pov, closeup, two, overhead). Same mechanics as camOverhead: the player is put at
 * the camera spot, the view frozen with tfc, then the player goes back where it stood. From overhead it switches the
 * free camera off first (the player is already back on its spot, so returnTo is kept).
 */
async function camPose(p: { x: number; y: number; z: number; heading: number; pitch: number; fov: number }) {
  if (cam.mode === "overhead") { await runLine("tfc"); cam.mode = "normal"; saveCam(); }
  else {
    const [x, y, z, heading] = await Promise.all(["player.GetPos X", "player.GetPos Y", "player.GetPos Z", "player.GetAngle Z"].map(evalNum));
    cam.returnTo = { x, y, z, heading };
    cam.boot = String(link.lastHb?.boot ?? "");
    cam.fallMin = await evalNum("GetNumericGameSetting fJumpFallHeightMin");
  }
  const t = cam.returnTo!;
  saveCam();
  await runLine("setgs fJumpFallHeightMin 1000000");
  await runLine("player.SetActorAlpha 0");
  await runLine(`player.SetPos X ${p.x.toFixed(1)}`);
  await runLine(`player.SetPos Y ${p.y.toFixed(1)}`);
  await runLine(`player.SetPos Z ${(p.z - EYE).toFixed(1)}`);
  await runLine(`player.SetAngle Z ${p.heading.toFixed(1)}`);
  await runLine(`player.SetAngle X ${p.pitch.toFixed(1)}`);
  await runLine(`fov ${p.fov}`);
  cam.shotFov = p.fov;
  await runLine("tfc");
  cam.mode = "overhead";
  saveCam();
  await runLine(`player.SetPos X ${t.x.toFixed(1)}`);
  await runLine(`player.SetPos Y ${t.y.toFixed(1)}`);
  await runLine(`player.SetPos Z ${(t.z + 20).toFixed(1)}`);
  await runLine("player.SetAngle X 0");
  await hideHud();
  return `camera at ${p.x.toFixed(0)}, ${p.y.toFixed(0)}, ${p.z.toFixed(0)}, heading ${p.heading}, pitch ${p.pitch}, fov ${p.fov}`;
}

/** One control: iso overhead <-> first person. A press while a switch is still running is ignored. */
let camBusy = false;
async function camToggle(by: string) {
  if (camBusy) return "busy";
  camBusy = true;
  try {
    const r = cam.mode === "overhead" ? await camLeap() : await camOverhead();
    pushFeed({ ev: "tower.cam", mode: cam.mode, by, result: r });
    return r;
  } finally {
    camBusy = false;
  }
}
// ---- camera marks: "this view looks right here" -------------------------------------------------------------
// No installed command returns the camera position (engine-facts.md). JIP's reticle commands cast from the main
// camera (the free camera too): GetReticlePos <layer> <range> gives a point on the view ray and GetReticleRange
// <layer> <range> 1 its distance from the camera. Layer 15 mostly hits nothing, so it returns the point at that range.
// Two points at different distances give the camera position and direction.
// Every mark is kept (host, 2026-11-27): one line in raw/camera-marks/marks.jsonl (append-only source material, like
// the rest of raw/) plus a JPEG of the view, so the numbers can be read next to what they looked like. What works gets
// summed up in the wiki from there.
type V3 = [number, number, number];
async function reticlePoint(layer: number, range: number): Promise<{ p: V3; d: number }> {
  const d = await evalNum(`GetReticleRange ${layer} ${range} 1`);
  const p: V3 = [0, 0, 0];
  for (const i of [0, 1, 2]) p[i] = await evalNum(`(GetReticlePos ${layer} ${range})[${i}]`);
  return { p, d };
}
async function measureCamera() {
  const a = await reticlePoint(15, 50), b = await reticlePoint(15, 1000);
  if (b.d - a.d < 1) throw new Error("couldn't measure the camera (the view ray stops right at the camera)");
  const v = b.p.map((q, i) => q - a.p[i]) as V3, len = Math.hypot(...v), u = v.map((q) => q / len) as V3;
  const pos = a.p.map((q, i) => q - u[i] * a.d) as V3;
  const pitch = (Math.asin(-u[2]) * 180) / Math.PI, heading = ((Math.atan2(u[0], u[1]) * 180) / Math.PI + 360) % 360;
  let lookAt: { x: number; y: number; z: number; dist: number } | null = null;
  const hit = await reticlePoint(6, 50000);
  if (hit.d < 49999) lookAt = { x: hit.p[0], y: hit.p[1], z: hit.p[2], dist: hit.d };
  return { pos, pitch, heading, lookAt, check: Math.abs(len - (b.d - a.d)) };
}
const MARKS_DIR = path.join(REPO, "raw", "camera-marks");
const MARKS_FILE = path.join(MARKS_DIR, "marks.jsonl");
const GAME_DIR = path.resolve(STAGE_DIR, "..", "..", "..", ".."); // STAGE_DIR = <game>/Data/NVSE/Plugins/VaultStage
let camMarks: any[] = [];
try { camMarks = fs.readFileSync(MARKS_FILE, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).slice(-8); } catch { /* none yet */ }
/** A JPEG of the game window copied from the screen (only while the game is in front): tools/cam-shot.ps1. */
function takeShot(out: string): Promise<{ ok: boolean; png?: string; err?: string }> {
  return new Promise((resolve) => {
    const args = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(REPO, "tools", "cam-shot.ps1"), "-GameDir", GAME_DIR, "-Out", out];
    const ps = spawn("powershell.exe", args, { windowsHide: true });
    let text = "";
    ps.stdout.on("data", (d) => (text += d));
    ps.on("error", (err) => resolve({ ok: false, err: String(err) }));
    ps.on("close", () => {
      try { resolve(JSON.parse(text.trim().split("\n").pop() || "")); } catch { resolve({ ok: false, err: `cam-shot: ${text.trim().slice(0, 200)}` }); }
    });
  });
}
async function camMark(by: string) {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, ""); // 20261127T163624 (UTC)
  fs.mkdirSync(MARKS_DIR, { recursive: true });
  const shotTmp = path.join(MARKS_DIR, `${stamp}.jpg`);
  const shotP = takeShot(shotTmp); // first, while the view is exactly what the host marked
  const m = await measureCamera().catch(async (err) => { await shotP; fs.rmSync(shotTmp, { force: true }); throw err; });
  const x = await evalNum("player.GetPos X"), y = await evalNum("player.GetPos Y"), z = await evalNum("player.GetPos Z");
  const heading = await evalNum("player.GetAngle Z");
  const inside = (await evalNum("player.IsInInterior")) === 1;
  const str = async (e: string) => { const a = await link.send("script.eval", { expr: e }, { timeoutMs: 5000 }); return a.ok ? String((a.data as any)?.str ?? "") : ""; };
  const cell = await str("GetName (player.GetParentCell)"), cellId = await str("GetEditorID (player.GetParentCell)");
  const ceil = await ceilingAbove(x, y, z);
  // fov: what Tower last set (the console fov command is the only way it changes); JohnnyGuitar's GetPlayerCamFOV
  // gave inconsistent readings (75, then 56.76 for every mode), so it's kept only as fovRead.
  const fov = cam.mode === "overhead" ? cam.shotFov ?? cam.fov : cam.fov;
  const fovRead = await evalNum("GetPlayerCamFOV 1").catch(() => NaN);
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const aboveFeet = m.pos[2] - z;
  const mark = {
    at: new Date().toISOString(), by, cell, cellId, inside, camMode: cam.mode,
    camera: { x: r1(m.pos[0]), y: r1(m.pos[1]), z: r1(m.pos[2]) }, pitch: r1(m.pitch), heading: r1(m.heading), fov, fovRead,
    player: { x: r1(x), y: r1(y), z: r1(z), heading: r1(heading) },
    aboveFeet: Math.round(aboveFeet), ceiling: ceil === null ? null : Math.round(ceil), aboveCeiling: ceil === null ? null : Math.round(aboveFeet - ceil),
    back: Math.round(Math.hypot(m.pos[0] - x, m.pos[1] - y)),
    bearingFromPlayer: Math.round(((Math.atan2(m.pos[0] - x, m.pos[1] - y) * 180) / Math.PI + 360) % 360),
    lookAt: m.lookAt && { x: r1(m.lookAt.x), y: r1(m.lookAt.y), z: r1(m.lookAt.z), dist: Math.round(m.lookAt.dist) },
    check: r1(m.check),
    shot: null as string | null, shotErr: undefined as string | undefined,
  };
  const shot = await shotP;
  if (shot.ok) {
    mark.shot = `${stamp}-${cellId || "cell"}.jpg`;
    fs.renameSync(shotTmp, path.join(MARKS_DIR, mark.shot));
  } else mark.shotErr = shot.err;
  fs.appendFileSync(MARKS_FILE, JSON.stringify(mark) + "\n");
  camMarks.push(mark);
  camMarks = camMarks.slice(-8);
  const text = `${cell || cellId || "?"}: camera ${mark.aboveFeet} above the feet${mark.aboveCeiling !== null ? ` (${mark.aboveCeiling} above the ceiling)` : ""}, ${mark.back} back, pitch ${mark.pitch}, fov ${fov}${mark.shot ? `, ${mark.shot}` : ` (no screenshot: ${mark.shotErr})`}`;
  pushFeed({ ev: "tower.cam.mark", by, text });
  // the only sign in the game that a mark was taken (the HUD is hidden in iso; 2026-11-27 "nothing happened")
  await link.send("script.eval", { expr: "PlaySound UIMenuOK" }, { timeoutMs: 5000 }).catch(() => undefined);
  return { mark, text };
}

// In-game hotkeys: VaultStage watches the keys (only while the game is the front window) and reports input.key.
const camHotkey = () => String(PREFS.camHotkey || "F10");
const camMarkKey = () => String(PREFS.camMarkKey || "F11");
/** The host's "ready" key (settle.ts): pressed in the game once pop-ups are cleared; a waiting test may then start. */
const readyKey = () => String(PREFS.readyKey || "F8");
function watchKeys() {
  link.send("input.watch", { keys: [camHotkey(), camMarkKey(), readyKey()] }, { timeoutMs: 5000 }).then((a) => { if (!a.ok) alert("warn", `input.watch: ${a.err}`); });
}

// ---- stage events -------------------------------------------------------------------------------
/** The game, through VaultStage: script.eval / script.run (S-02a), npc.detection (0.4.0), scene.snapshot / line.follow (0.7.0). */
const game: Game = {
  eval: (expr) => link.send("script.eval", { expr }, { timeoutMs: 5000 }) as any,
  run: (line) => link.send("script.run", { line }, { timeoutMs: 5000 }),
  detection: (expr) => link.send("npc.detection", { expr }, { timeoutMs: 5000 }) as any, // VaultStage 0.4.0+
  snapshot: (detect = true) => link.send("scene.snapshot", { detect }, { timeoutMs: 5000 }) as any, // VaultStage 0.7.0+
  lineFollow: (args) => link.send("line.follow", args as unknown as Record<string, unknown>, { timeoutMs: 5000 }) as any,
  lineClear: (args = {}) => link.send("line.clear", args as unknown as Record<string, unknown>, { timeoutMs: 5000 }),
  navCover: (args) => link.send("nav.cover", args as unknown as Record<string, unknown>, { timeoutMs: 5000 }) as any, // VaultStage 0.8.0+
  navPath: (args) => link.send("nav.path", args as unknown as Record<string, unknown>, { timeoutMs: 5000 }) as any,
  combatCover: () => link.send("combat.cover", {}, { timeoutMs: 5000 }) as any,
};
/** What NPCs said, overheard lines, deaths (VaultStage 0.5.0, JohnnyGuitar messages): world-events.ts. */
const world = new WorldLog(game, path.join(DATA_DIR, "world-events.jsonl"));
/** Has the game settled, and has the host pressed the ready key (settle.ts)? Jobs wait on it before a test. */
const settle = new Settle(game, () => ({ alive: link.stageAlive, state: (link.lastHb?.state as string | undefined) ?? null, fps: Number(link.lastHb?.fps ?? 0), stalledMs: Number(link.lastHb?.stalled_ms ?? 0) }));
/** OpenRouter key and model for npc_mind (mind.ts); the host fills it in, tower/data is gitignored. */
const MIND_CONFIG = path.join(DATA_DIR, "openrouter.json");
/** The perception bench (B-01): recipes in tower/bench, runs in data/bench (bench.ts). */
let awareSettings: { at: number; s: Settings } | null = null;
// ---- perception log (perception-log.ts): a watcher records who noticed / saw / lost whom ----
const plog = new PerceptionLog(DATA_DIR);
/** What NPCs heard or saw happen (shots, deaths, doors), recorded while the watcher is on. Recording only. */
const witness = new Witness(game, (es) => plog.add(es), () => plogWatch.on,
  (o, t) => { const m = plog.mem.get(`${o}>${t}`); return !!m && (m.state === "seen" || m.pending === "seen"); });
const plogWatch = { on: false, scope: "auto" as "auto" | "roles" | "scene", radius: 4000, every: 3, limit: 8, busy: false, boot: null as string | null, ticks: 0, last: null as string | null, err: null as string | null,
  /** What a read costs (the horde test, open item 2): how long the last and the slowest read took, actors and pairs read,
   *  game commands sent, reads skipped because the previous one was still running. */
  cost: { lastMs: 0, maxMs: 0, sumMs: 0, actors: 0, pairs: 0, cmds: 0, skipped: 0 } };
let plogCmds = 0;
const seenCorpses = new Set<string>();
let visionDraining = false;
const visionQueue: { observer: string; target: string; urgent?: boolean }[] = [];
function enqueueLook(observer: string, target: string, urgent = false) {
  if (visionQueue.some((q) => q.observer === observer && q.target === target)) return;
  if (urgent) visionQueue.unshift({ observer, target, urgent });
  else visionQueue.push({ observer, target });
  if (!visionDraining) void drainVision();
}
async function drainVision() {
  visionDraining = true;
  try {
    while (visionQueue.length) {
      const next = visionQueue.shift()!;
      await lookAgain(next.observer, next.target, next.urgent).catch(() => {});
    }
  } finally { visionDraining = false; }
}
async function plogTick() {
  if (plogWatch.on && plogWatch.busy) plogWatch.cost.skipped++;
  if (!plogWatch.on || plogWatch.busy || !link.stageAlive) return;
  plogWatch.busy = true;
  const t0 = Date.now(), c0 = plogCmds;
  try {
    const boot = String(link.lastHb?.boot ?? "");
    if (boot && plogWatch.boot !== boot) { plog.resetStates(); seenCorpses.clear(); plogWatch.boot = boot; } // new game session: new baseline
    if (!awareSettings || Date.now() - awareSettings.at > 300_000) awareSettings = { at: Date.now(), s: await readSettings(game) };
    const scope = plogWatch.scope === "auto" ? (bench.roles().length >= 2 ? "roles" : "scene") : plogWatch.scope;
    const counted: Game = {
      eval: (e) => { plogCmds++; return game.eval(e); },
      run: (l) => { plogCmds++; return game.run(l); },
      detection: (e) => { plogCmds++; return game.detection!(e); },
      snapshot: game.snapshot ? (d) => { plogCmds++; return game.snapshot!(d); } : undefined,
    };
    // Members get the full read, everyone else the basic one (engine detection only); the horde doesn't read itself.
    const roleOf = new Map(bench.roles().map((r) => [r.ref.toUpperCase(), r.role] as const));
    const w = await awareness(counted, { refs: scope === "roles" ? bench.roles().map((r) => r.ref) : undefined, radius: plogWatch.radius, limit: plogWatch.limit, settings: awareSettings.s,
      tier: (r) => vision.members.has(r.toUpperCase()) ? "full" : "basic", group: (r) => /^horde/i.test(roleOf.get(r.toUpperCase()) ?? "") ? "horde" : null });
    plogWatch.cost.actors = w.actors.length; plogWatch.cost.pairs = w.pairs.length;
    const es = plogDiff(plog.mem, w);
    const corpseMap = new Map((w.corpses ?? []).map((c) => [c.ref, c.pos] as const));
    const corpseEs = diffCorpses(seenCorpses, w, (bid) => ({ name: null, pos: corpseMap.get(bid) ?? null }));
    for (const ce of corpseEs) {
      const r = ce.target === "00000014" ? "player" : `(BuildRef ${parseInt(ce.target.slice(0, 2), 16)} ${parseInt(ce.target.slice(2), 16)})`;
      const nm = await game.eval(`GetName ${r}`).catch(() => null);
      if (nm?.ok && nm.data?.str) ce.targetName = nm.data.str;
    }
    const allEs = [...es, ...corpseEs];
    const byRef = new Map(w.actors.map((a) => [a.ref, a] as const));
    for (const e of es.filter((x) => x.kind === "saw").slice(0, 8)) await plogEnrich(game, e, byRef.get(e.target)).catch(() => {});
    plog.add(allEs);
    // Vision is decoupled from the watcher tick (Gap 4): enqueue looks asynchronously so perception never stalls on OpenRouter.
    for (const e of es) if (e.kind === "saw" && vision.members.has(e.observer)) enqueueLook(e.observer, e.target);
    if (vision.members.size && !visionDraining) {
      let queued = false;
      for (const [k, m] of plog.mem) {
        const [o, t] = k.split(">");
        if (!vision.members.has(o!) || m.state !== "seen" || vision.lookOf(t!)) continue;
        enqueueLook(o!, t!);
        queued = true;
        break;
      }
      if (!queued) {
        const pairs = [...plog.mem].filter(([k, m]) => vision.members.has(k.split(">")[0]!) && m.lastSeen && vision.lookOf(k.split(">")[1]!));
        if (pairs.length) { const [k] = pairs[changeCursor++ % pairs.length]!; const [o, t] = k.split(">"); enqueueLook(o!, t!); }
      }
    }
    plogWatch.ticks++; plogWatch.last = w.at; plogWatch.err = null;
    const ms = Date.now() - t0; Object.assign(plogWatch.cost, { lastMs: ms, maxMs: Math.max(plogWatch.cost.maxMs, ms), sumMs: plogWatch.cost.sumMs + ms, cmds: plogCmds - c0 });
  } catch (e) { plogWatch.err = (e as Error).message; } finally { plogWatch.busy = false; }
}
let plogTimer: NodeJS.Timeout | null = null;
function plogSet(o: { on?: boolean; scope?: string; radius?: number; every?: number; limit?: number; resetCost?: boolean }) {
  if (Number.isFinite(Number(o.limit))) plogWatch.limit = Math.min(16, Math.max(2, Number(o.limit)));
  if (o.resetCost) Object.assign(plogWatch.cost, { lastMs: 0, maxMs: 0, sumMs: 0, actors: 0, pairs: 0, cmds: 0, skipped: 0 }), plogWatch.ticks = 0;
  const was = `${plogWatch.on}/${plogWatch.every}`;
  if (o.scope === "auto" || o.scope === "roles" || o.scope === "scene") plogWatch.scope = o.scope;
  if (Number.isFinite(Number(o.radius))) plogWatch.radius = Math.min(8000, Math.max(200, Number(o.radius)));
  if (Number.isFinite(Number(o.every))) plogWatch.every = Math.min(30, Math.max(1, Number(o.every)));
  if (typeof o.on === "boolean") plogWatch.on = o.on;
  if (was !== `${plogWatch.on}/${plogWatch.every}` || (plogWatch.on && !plogTimer)) { // only re-arm on change: a GET must not starve the tick
    if (plogTimer) clearInterval(plogTimer);
    plogTimer = plogWatch.on ? setInterval(plogTick, plogWatch.every * 1000) : null;
  }
  const { busy, ...rest } = plogWatch;
  return rest;
}
/** Every reference the bench makes or removes, with its address in game memory (lifecycle.ts). */
const lifecycle = new Lifecycle(DATA_DIR);
// Outdoor places are named from the nearest map marker (describe.ts); tools/places/map-markers.py writes the file.
try { setLandmarks(JSON.parse(fs.readFileSync(path.join(DATA_DIR, "map-markers.json"), "utf8"))); } catch { alert("warn", "no data/map-markers.json: outdoor places stay \"Mojave Wasteland\" (run tools/places/map-markers.py)"); }
/** Tower's own map (places.ts), read on first use: the ground, what is around a spot, open places to stage a fight. */
let worldMap: World | null | undefined;
const theWorld = () => {
  if (worldMap === undefined) { try { worldMap = World.load(DATA_DIR); } catch (e) { worldMap = null; alert("warn", `world map: ${String(e)}`); } }
  return worldMap;
};
/** Member NPCs' vision (vision.ts): looks described from the stream camera, cached, refreshed on change. */
const vision = new Vision({ game, dataDir: DATA_DIR, configFile: MIND_CONFIG, shot: (o) => lines.whileHidden(() => takeShot(o)), cameraIsPlayer: () => true, // any camera: the pose is measured (raycasts) for the normal and the free (overhead) camera alike
  // fov: Tower's 75 is the game's 4:3 value; on a 16:9 frame the horizontal field is wider: 2 atan(tan(37.5) * (16/9)/(4/3)) = 91.1
  camPose: async () => { const m = await measureCamera(); const f43 = (cam.mode === "overhead" ? cam.shotFov ?? cam.fov : cam.fov) ?? 75; const fov = (2 * Math.atan(Math.tan((f43 / 2) * Math.PI / 180) * (16 / 9) / (4 / 3)) * 180) / Math.PI;
    return { pos: { x: m.pos[0], y: m.pos[1], z: m.pos[2] }, heading: m.heading, pitch: m.pitch, fov }; },
  crop: (inp, out, b) => new Promise((resolve) => {
    const ps = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(REPO, "tools", "img-crop.ps1"),
      "-In", inp, "-Out", out, "-X", String(b.x), "-Y", String(b.y), "-W", String(b.w), "-H", String(b.h)], { windowsHide: true });
    let text = "";
    ps.stdout.on("data", (d) => (text += d));
    ps.on("error", (err) => resolve({ ok: false, err: String(err) }));
    ps.on("close", () => { try { resolve(JSON.parse(text.trim().split("\n").pop() || "")); } catch { resolve({ ok: false, err: `img-crop: ${text.trim().slice(0, 200)}` }); } });
  }) });
lifecycle.onAdd = (e) => { if (e.op === "spawn" || e.op === "adopt") { vision.forget(e.ref); speech.forget(e.ref); forgetName(e.ref); } };
const looks = { actor: (r: string, sig?: string) => vision.lookLine(r, sig), place: (k: string) => vision.placeLook(k)?.text ?? null };
/** A member's look of someone, retaken when the engine says they changed; the change goes into that member's memory. */
async function lookAgain(observer: string, target: string, urgent = false): Promise<boolean> {
  const r = await vision.onSaw(observer, target, urgent).catch(() => null);
  if (!r || r === "cached" || r === "skipped") return false;
  if (r.prev) {
    const m = plog.mem.get(`${observer}>${target}`), w = m?.lastSeen ?? m?.lastKnown;
    const mine = plog.of(observer, 200), seen = [...mine].reverse().find((e) => e.target === target);
    plog.add([{ at: new Date().toISOString(), observer, observerName: mine[mine.length - 1]?.observerName ?? null, target, targetName: seen?.targetName ?? null, kind: "saw_change", dist: w?.dist ?? 0, bearing: w?.bearing ?? "?",
      pos: w ? { x: w.x, y: w.y, z: w.z } : { x: 0, y: 0, z: 0 }, what: { change: r.changed ?? "they look different" } }]);
  }
  return true;
}
let changeCursor = 0;
/** Members' spoken lines above their heads (line.ts), and when they speak (speech.ts). */
const lines: Lines = new Lines(game, () => vision.pose(), () => (link.lastHb?.boot as string | undefined) ?? null);
const speech = new Speech({
  members: () => vision.members,
  speak: async (ref, now, said) => {
    const pk = await packet(game, ref, {
      world,
      memory: (r) => plog.of(r, 200, lifecycle.bornAt(r) ?? undefined),
      looks,
      said: () => said,
      longTerm: charMem.recallLines(ref),
      persona: charMem.personaBlock(ref),
    });
    const t = await think(pk, { configFile: MIND_CONFIG, now });
    const cid = charMem.charOf(ref);
    if (cid && (t.thought || t.says)) charMem.recordThought(cid, t.thought, t.says, { context: now[0]?.slice(0, 60) });
    return { says: t.says, thought: t.thought, ms: t.ms, action: t.action ?? null };
  },
  show: (ref, text, ms) => lines.show(ref, text, ms),
  onSaid: (ref, text) => witness.onTowerSpeech(ref, text).then(() => {}),
  onAction: (ref, action) => executeAction(game, ref, action).then(() => {}),
}, DATA_DIR);
plog.onAdd = (es) => {
  charMem.distillFromLog(es);
  speech.feed(es);
  // a member who saw someone die: their look is retaken immediately (bypass minGapS; a corpse never shows up as a new sighting)
  for (const e of es) if (e.kind === "saw_death" && vision.members.has(e.observer)) enqueueLook(e.observer, e.target, true);
};
setInterval(() => { if (link.stageAlive) speech.tick().catch(() => {}); }, 500);
const bench = createBench({
  game, world,
  stageAlive: () => link.stageAlive,
  pluginVersion: () => (stageHello?.vaultstage as string | undefined) ?? null,
  shot: (out) => takeShot(out),
  cam: { pose: (p) => camPose(p), leap: () => camLeap() },
  boot: () => (link.lastHb?.boot as string | undefined) ?? null,
  think: async (ref, model) => think(await packet(game, ref, { world, memory: (r) => plog.of(r, 200, lifecycle.bornAt(r) ?? undefined), looks, longTerm: charMem.recallLines(ref), persona: charMem.personaBlock(ref) }), { configFile: MIND_CONFIG, model }),
  lifecycle,
  dataDir: path.join(DATA_DIR, "bench"),
  recipeDir: path.join(ROOT, "bench"),
  notify: (r) => broadcast("bench", { id: r.id, name: r.name, status: r.status, steps: r.log.length, samples: r.samples.length, checks: r.checks, last: r.log[r.log.length - 1] ?? null, pair: r.samples[r.samples.length - 1]?.pair ?? null }),
});
const stageState = () => (link.lastHb?.state as string | undefined) ?? (link.installed ? "UNKNOWN" : "NOT_INSTALLED");
link.on("event", (e: StageEvent) => {
  pushFeed(e);
  rec.onEvent(e);
  if (isWorldEvent(e.ev)) world.onEvent(e).catch(() => {});
  if (e.ev === "world.noise" || e.ev === "world.death" || e.ev === "world.hit" || e.ev === "world.open" || e.ev === "world.close") witness.onStage(e as Record<string, unknown>).catch(() => {});
  if (e.ev === "mission.end") {
    try {
      desk.applyEnd(e as unknown as MissionEnd, Date.now());
    } catch (err) {
      alert("warn", `mission.end not applied: ${(err as Error).message}`);
    }
  }
  if (e.ev === "input.key" && String(e.key) === camHotkey()) {
    camToggle(`hotkey ${e.key}`).catch((err) => alert("warn", `camera: ${(err as Error).message}`));
  }
  if (e.ev === "input.key" && String(e.key) === readyKey()) {
    settle.readyAt = Date.now();
    alert("info", `ready key ${e.key} pressed in the game`);
    lines.notice(settle.waiting() ? "Tower: F8. Starting the test." : "Tower: F8, but no test is waiting.").catch((er) => alert("warn", `ready notice: ${(er as Error).message}`));
  }
  if (e.ev === "input.key" && String(e.key) === camMarkKey()) {
    camMark(`hotkey ${e.key}`).catch((err) => alert("warn", `camera mark: ${(err as Error).message}`));
  }
  if (e.ev === "stage.hello") {
    stageHello = e;
    alert("info", `stage hello: VaultStage ${e.vaultstage} protocol ${e.protocol}, ${e.game} ${e.exe}, state ${e.state}, plugins ${(e.plugins as string[] | undefined)?.join(" ") ?? "?"}`);
    if (e.protocol !== 3) alert("error", `stage speaks protocol ${e.protocol}, Tower speaks 3`);
  }
  // after a crash the stage comes back at the main menu (BOOT); the card comes down once a save is loaded
  if (e.ev === "stage.state" && e.state === "VAULT" && obs.cardUp && obs.cfg.auto) obs.cardOff("the stage is back in the Vault").catch((er) => alert("warn", "OBS: " + String(er.message ?? er)));
});
// handshake (stage-protocol.md): whenever the stage appears or restarts, ask who it is
let stageHello: StageEvent | null = null;
function resetCamForNewBoot() {
  const boot = String(link.lastHb?.boot ?? "");
  if (cam.mode !== "normal" && boot && cam.boot !== boot) {
    Object.assign(cam, { mode: "normal", hudHidden: false });
    saveCam();
    alert("info", "camera: new game session, back to first person");
  }
}
function handshake() {
  resetCamForNewBoot();
  link.send("sys.hello", {}, { timeoutMs: 5000 }).then((a) => { if (!a.ok) alert("warn", `sys.hello: ${a.err}`); });
  watchKeys();
}
link.on("stage.lost", (x: { sinceMs: number; bye: string | null }) => {
  alert("warn", x.bye ? `stage gone: the game exited normally (${x.bye})` : "stage lost (no heartbeat for 3 s): the game crashed or was killed");
  if (obs.cfg.auto && obs.status === "connected") obs.cardOn("the game stopped answering").catch((e) => alert("warn", "OBS: " + String(e.message ?? e)));
});
link.on("stage.found", (e: StageEvent) => {
  alert("info", `stage connected (state ${e.state})`);
  handshake();
  // Pop the control window open when the game connects and nobody is watching Tower (host pref). Wait first: right
  // after a Tower restart the game is found within a second, before the window that is already open has
  // reconnected (EventSource retries after ~3 s), and opening at once left a new window on every restart (host,
  // 2026-11-29: "they'll pile up").
  if (PREFS.openOnStage) setTimeout(() => {
    if (PREFS.openOnStage && clients.size === 0 && link.stageAlive && Date.now() - lastWindowOpen > 60_000) openWindow(localUrl());
  }, 10_000);
  if (obs.cardUp && obs.cfg.auto && e.state === "VAULT") obs.cardOff("the stage is back in the Vault").catch((er) => alert("warn", "OBS: " + String(er.message ?? er)));
});
link.on("stage.stalled", (x: { stalledMs: number; state: string }) => {
  alert("error", `stage stalled: game loop silent for ${Math.round(x.stalledMs / 1000)} s (state ${x.state}), the game is hung`);
  if (obs.cfg.auto && obs.status === "connected") obs.cardOn("the game froze").catch((e) => alert("warn", "OBS: " + String(e.message ?? e)));
});
link.on("stage.unstalled", (e: StageEvent) => {
  alert("info", `stage game loop running again (state ${e.state})`);
  if (obs.cardUp && obs.cfg.auto && e.state === "VAULT") obs.cardOff("the game is running again").catch((er) => alert("warn", "OBS: " + String(er.message ?? er)));
});
link.on("stage.restarted", () => { alert("warn", "stage restarted (new game session)"); handshake(); });
link.on("warn", (t: string) => alert("warn", t));

// ---- views ------------------------------------------------------------------------------------
function snapshot() {
  const now = Date.now();
  return {
    tower: { started: TOWER_STARTED, port: PORT, supervised: SUPERVISED },
    stage: { installed: link.installed, alive: link.stageAlive, state: stageState(), dir: STAGE_DIR, hb: link.lastHb, hello: stageHello },
    vault: vault.summary(now),
    waiting: vault.waiting(now).slice(0, 40).map((d) => ({ handle: d.handle, tier: d.tier, job: d.job, vr: d.vr, waitedS: Math.round((now - (d.lastMissionAt ?? d.enlistedAt)) / 1000) })),
    missions: vault.missions(8),
    chat: chat.summary(false),
    desk: desk.stats,
    obs: obs.view(),
    cam: { ...cam, hotkey: camHotkey(), markKey: camMarkKey(), busy: camBusy, marks: camMarks },
    ops: { mode: ops.mode, running: ops.list(40).filter((j) => j.status === "running").length },
    alerts: alerts.slice(-12),
    noteTarget: rec.noteTarget(),
  };
}
/** Public-safe view for the stream overlay (no ids, no errors). */
function overlayView() {
  const now = Date.now();
  const s = vault.summary(now);
  const last = vault.missions(1)[0];
  let v = 0;
  try { v = Math.round(fs.statSync(path.join(ROOT, "public", "overlay.html")).mtimeMs); } catch { /* missing */ }
  return {
    v, tower: TOWER_STARTED,
    on: chat.active(),
    howTo: HOW_TO,
    caps: s.caps,
    dwellers: s.dwellers,
    tiers: s.byTier.map((t) => ({ tier: t.tier, package: t.package, dwellers: t.dwellers, waiting: t.waiting })),
    jobs: s.jobs,
    recent: desk.recent.slice(-5).map((r) => ({ handle: r.handle, text: r.text, ageS: Math.round((now - r.at) / 1000) })),
    mission: last ? { id: last.id, tier: last.tier, status: last.status, result: last.result, squad: last.squad.map((x) => ({ name: x.name, dayLabor: x.dayLabor })) } : null,
  };
}
function brief(): string {
  const s = snapshot();
  const L: string[] = [];
  L.push(`TOWER BRIEF (new-vegas-shelter) ${new Date().toLocaleString()}`);
  L.push(`stage: ${s.stage.installed ? (s.stage.alive ? (link.stageStalled ? "STALLED" : "connected") : "LOST") : "NOT INSTALLED (no VaultStage folder yet)"} state=${s.stage.state}${s.stage.hb?.stalled_ms ? ` loop silent ${Math.round(Number(s.stage.hb.stalled_ms) / 1000)} s` : ""}${s.stage.hb ? ` fps=${s.stage.hb.fps} boot=${s.stage.hb.boot}` : ""}${s.stage.hello ? ` VaultStage ${s.stage.hello.vaultstage}` : ""}`);
  L.push(`chat: twitch=${s.chat.mode} youtube=${s.chat.youtube.enabled ? "on" : "off"} lines=${s.chat.stats.lines} enlisted=${s.desk.enlisted} bot sent=${s.chat.bot.sent} dropped=${s.chat.bot.dropped} budget=${s.chat.bot.budgetLeft}`);
  L.push(`vault: campaign ${s.vault.campaign}, ${s.vault.dwellers} dwellers, caps ${s.vault.caps}; tiers ${s.vault.byTier.map((t) => `T${t.tier} ${t.dwellers}/${t.waiting}w`).join(" ")}; next: ${s.vault.next.aiOnly ? "AI-only" : "T" + s.vault.next.tier} (${s.vault.next.why})`);
  for (const m of s.missions.slice(0, 3)) L.push(`mission ${m.id} T${m.tier} ${m.status}${m.result ? " " + m.result : ""} squad=${m.squad.map((x) => x.name).join(",")}${m.mvp ? " mvp=" + m.mvp : ""}`);
  L.push(`obs: ${s.obs.status}${s.obs.cardUp ? " CARD UP" : ""}  ops: ${s.ops.mode}, ${s.ops.running} running`);
  for (const a of s.alerts.slice(-5)) L.push(`alert ${new Date(a.at).toLocaleTimeString()} [${a.level}] ${a.text}`);
  return L.join("\n") + "\n";
}
setInterval(() => { if (clients.size) broadcast("state", snapshot()); }, 1000);

// ---- tools: MCP for agents now, the companion site later (tower-tools.ts) ------------------------------------
async function feedSince(since: number, waitS: number) {
  const wait = Math.min(55, Math.max(0, waitS));
  const deadline = Date.now() + wait * 1000;
  while (wait && Date.now() < deadline && !feed.some((x) => x.seq > since)) await sleep(250);
  return { last: feedSeq, events: feed.filter((x) => x.seq > since) };
}
const firefight = new FirefightManager({
  game,
  world,
  lines,
  charMem,
  mindConfig: MIND_CONFIG,
  shot: (file) => takeShot(file),
  dataDir: DATA_DIR,
  bootId: () => String(link.lastHb?.boot ?? ""),
  onEvent: (ev) => pushFeed(ev),
});
const tools = buildTools({
  game,
  world,
  bench,
  firefight,
  mindConfig: MIND_CONFIG,
  memory: { of: (ref, limit, since) => plog.of(ref, limit, since ?? (ref ? lifecycle.bornAt(ref) ?? undefined : undefined)), watch: (o) => plogSet(o), witness: () => witness.stats },
  crashCheck: (which) => crashCheck(GAME_DIR, lifecycle, which),
  vision,
  looks,
  speech,
  lines,
  charMem,
  settle,
  places: { world: () => theWorld(), goto: (t) => playerGoto(t) },
  memTrace: async (on, frames, commands) => { const a = await link.send("mem.trace", { on, frames, commands }, { timeoutMs: 5000 }); return { ok: a.ok, err: a.err, data: a.data }; },
  gameUp: () => link.stageAlive,
  stage: () => ({ installed: link.installed, alive: link.stageAlive, stalled: link.stageStalled, state: stageState(), hb: link.lastHb, hello: stageHello }),
  brief: () => brief(),
  events: feedSince,
  vault,
  rules: () => ({ rules: RULES, packages: PACKAGES, jobs: JOBS }),
  cam: {
    state: () => ({ ...cam, hotkey: camHotkey(), markKey: camMarkKey(), busy: camBusy, marks: camMarks }),
    toggle: (by) => camToggle(by),
    overhead: (o) => camOverhead(o),
    leap: () => camLeap(),
    mark: (by) => camMark(by),
    marksFile: MARKS_FILE,
    marksDir: MARKS_DIR,
  },
  shot: (out) => takeShot(out),
  snapsDir: path.join(DATA_DIR, "snaps"),
  note: (text, by) => rec.note(text, by, "auto"),
});
/** Browsers send Origin; only Tower's own pages may (DNS-rebinding guard, MCP spec). CLI agents send none. */
const originOk = (req: http.IncomingMessage) => {
  const o = req.headers.origin;
  return !o || /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(o);
};
async function routeMcp(req: http.IncomingMessage, res: http.ServerResponse) {
  if (!isLoopback(req) && !TOKEN) return send(res, 403, { error: "MCP is only served to this PC" });
  if (!originOk(req)) return send(res, 403, { error: "origin not allowed" });
  if (req.method !== "POST") { res.writeHead(405, { allow: "POST" }); return res.end(); } // no server-sent stream
  let body: unknown;
  try { body = await readBody(req); } catch (err) { return send(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: String((err as Error).message) } }); }
  const ua = String(req.headers["user-agent"] ?? "").split(/[ /]/)[0];
  const by = "mcp:" + String(req.headers["x-actor"] ?? (ua || "agent"));
  const out = await handleMcp(body, tools, { by, scopes: ["host", "member"] }, (name, ok, ms) => {
    if (!ok || !tools.get(name)?.readOnly) pushFeed({ ev: "tower.mcp", tool: name, ok, ms, by });
  });
  if (out === null) { res.writeHead(202); return res.end(); }
  return send(res, 200, out);
}

// ---- HTTP ---------------------------------------------------------------------------------------
const API_DOC = {
  about: "Tower API (new-vegas-shelter). POST bodies are JSON; send header x-actor: <name>. Start with GET /api/brief. AI agents: the same and more as MCP tools at POST /mcp (this PC only).",
  read: {
    "GET /api/brief": "plain-text situation report",
    "GET /api/state": "JSON snapshot: stage, vault by tier, waiting list, recent missions, chat, OBS, alerts",
    "GET /api/events?since=<seq>&wait=25": "event feed (long-poll)",
    "GET /api/stream": "Server-Sent Events: state (1 Hz), event, alert, ops",
    "GET /api/vault": "vault summary: campaign, caps, tiers, jobs, which tier runs next and why",
    "GET /api/vault/dweller?user=tw:<id>": "one viewer's dweller, card and VR ledger",
    "GET /api/vault/missions?limit=20": "missions, newest first",
    "GET /api/vault/mission/<id>": "one mission from the database plus its recorded event log",
    "GET /api/vault/rules": "the current rules (VR awards, tiers, presence, packages, jobs)",
    "GET /api/chat": "chat transports, bot budget, mock crowd",
    "GET /api/overlay": "what the stream overlay shows (GET /overlay is the OBS browser source)",
    "GET /api/ops": "job runner status",
  },
  act: {
    "POST /api/vault/draft": "{tier?, size? (1-8, default 8), template?} draft the next squad (tier by the rules when omitted)",
    "POST /api/vault/result": "a mission.end: {mission_id, result: success|failed|wiped, squad: [{user, kills, dmg, obj_actions, alive}], caps?, bobbleheads?: [{user, stat}]}",
    "POST /api/vault/abort": "{mission} the mission never ran: release the squad, no VR change",
    "POST /api/vault/member": "{user, on} member status (citizen)",
    "POST /api/vault/respec": "{user, special: {S,P,E,C,I,A,L}} a citizen's between-campaign re-allocation (40 points, 1-10 each)",
    "POST /api/vault/rollover": "{confirm: true} end the campaign: candidates retire, citizens keep VR and re-roll SPECIAL",
    "POST /api/chat/mode": "{mode: off|mock|twitch} (loopback only, like all /api/chat/*)",
    "POST /api/chat/say": "{text, viewer?: n, dupe?, yt?} one chat line as a test viewer",
    "POST /api/chat/sim": "mock only: {op: burst, n, secs} | {op: chaos} | {op: steady, perMin, pool} | {op: stop}",
    "POST /api/chat/fault": "mock only: {op: reconnect|drop|silence|revoke, ms?} and/or {keepalive: secs}",
    "POST /api/chat/twitch": "{op: connect, clientId, channel} | {op: refresh} | {op: forget}",
    "POST /api/chat/youtube": "{op: connect, clientId, clientSecret, video?} | {op: on|off} | {op: video, video} | {op: forget}",
    "POST /api/obs/items": "{scene?} sources in an OBS scene (loopback only)",
    "POST /api/obs/screenshot": "{source?: scene or source name, width?: 1280, label?} PNG of what OBS renders -> tower/data/snaps/ (loopback only)",
    "POST /api/obs": "{op: setup, url?, password?, card?, auto?} | {op: card} | {op: back} | {op: refresh} | {op: forget} (loopback only)",
    "GET /api/bench": "the perception bench: roles, recipes (tower/bench), step kinds, recent runs (B-01)",
    "GET /api/bench/run?id=&wait=": "one run (waits up to wait s while it is still going)",
    "GET /api/awareness?scope=roles|scene&radius=": "who sees / notices whom: the bench roles (default when 2+ exist) or the fully processed actors near the player; formula vs engine per pair, each actor's view cone, notice and sight reach",
    "GET /api/perception-log?ref=&limit=&since=": "the perception log: who noticed / saw / lost whom, with what the target was doing (newest last); plus the watcher's settings",
    "POST /api/perception-log/watch": "{on?, scope? auto|roles|scene, radius?, every? (s)}: start or stop the watcher that writes the log",
    "GET /api/bench/roster": "every role as the game sees it now: position, dead, disabled, health, combat, held, distance off its marks",
    "POST /api/bench/run": "{recipe} or {name?, steps[]}, wait? (s): start a run; returns it when done or after wait",
    "POST /api/bench/stop | /api/bench/reset": "stop the run | stop, then put every role back on its marks",
    "POST /api/cam": "{cmd: toggle} iso overhead <-> first person (also the in-game hotkey, default F10) | {cmd: overhead, back?, up?, pitch?, fov?} | {cmd: leap} | {cmd: mark} measure the current camera (also the in-game mark key, default F11) | {cmd: hotkey, key} | {cmd: markkey, key} | {cmd: seed, mode, returnTo}",
    "POST /api/note": "{text, mission?: auto|<id>}",
    "POST /api/stage": "{cmd, args} raw stage command (wiki/stage-protocol.md)",
    "POST /api/ops/jobs": "{name, script} queue a PowerShell job (this PC only); also .agent/queue/<name>.ps1",
    "POST /api/ops/stop": "{name}",
    "POST /api/ops/restart": "restart Tower (needs START-TOWER.cmd)",
    "POST /api/ops/prefs": "{autostart?, openOnStage?}",
  },
};

function send(res: http.ServerResponse, code: number, body: unknown, type = "application/json") {
  const data = typeof body === "string" ? body : JSON.stringify(body, null, 1);
  res.writeHead(code, { "content-type": type + "; charset=utf-8", "cache-control": "no-store" });
  res.end(data);
}
function readBody(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > 512 * 1024) reject(new Error("body too large"));
      else chunks.push(c);
    });
    req.on("end", () => {
      const s = Buffer.concat(chunks).toString("utf8").trim();
      if (!s) return resolve({});
      try { resolve(JSON.parse(s)); } catch { reject(new Error("invalid JSON")); }
    });
  });
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const isLoopback = (req: http.IncomingMessage) => ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress ?? "");

let fakeViewer = 0;
async function chatAction(p: string, body: any): Promise<Record<string, unknown>> {
  const needMock = () => {
    if (!chat.mock) throw new Error("only in chat mode mock");
    return chat.mock;
  };
  switch (p) {
    case "/api/chat/mode":
      return { result: await chat.setMode(String(body?.mode ?? "") as ChatMode) };
    case "/api/chat/say": {
      const n = body?.viewer !== undefined ? Number(body.viewer) : fakeViewer++;
      const text = String(body?.text ?? "!luck");
      if (body?.yt) {
        const name = String(body?.name ?? "YtViewer" + n);
        chat.onChat({ message_id: "yt-local-" + Date.now() + "-" + n, broadcaster_user_id: "yt", chatter_user_id: "yt:local" + n, chatter_user_login: name.slice(0, 22) + "_yt", chatter_user_name: name, message: { text }, platform: "yt" });
        return { delivered: 1, direct: true, youtube: true };
      }
      if (chat.mock) return { delivered: chat.mock.chat(chat.mock.sim.user(n), text, !!body?.dupe) };
      chat.onChat({ message_id: "local-" + Date.now() + "-" + n, broadcaster_user_id: "local", chatter_user_id: String(900000000 + n), chatter_user_login: "viewer" + n, chatter_user_name: "Viewer" + n, message: { text } });
      return { delivered: 1, direct: true };
    }
    case "/api/chat/sim": {
      const sim = needMock().sim;
      const op = String(body?.op ?? "");
      if (op === "burst") return { result: sim.burst(Number(body?.n ?? 50), Number(body?.secs ?? 10), Number(body?.from ?? 0)) };
      if (op === "chaos") return { result: sim.chaos(Number(body?.from ?? 300)) };
      if (op === "steady") return { result: sim.steady(Number(body?.perMin ?? 12), Number(body?.pool ?? 60), Number(body?.from ?? 500)) };
      if (op === "stop") { sim.stop(); return { result: "crowd stopped" }; }
      throw new Error("op: burst | chaos | steady | stop");
    }
    case "/api/chat/fault": {
      const m = needMock();
      if (body?.keepalive) m.keepaliveSecs = Math.max(2, Math.min(60, Number(body.keepalive)));
      return { result: body?.op ? m.fault(String(body.op), Number(body?.ms ?? 0)) : `keepalive ${m.keepaliveSecs} s` };
    }
    case "/api/chat/twitch": {
      const op = String(body?.op ?? "");
      if (op === "connect") return { twitch: await chat.auth.start(String(body?.clientId ?? ""), String(body?.channel ?? "")) };
      if (op === "refresh") return { refreshed: await chat.auth.refresh(), twitch: chat.auth.status() };
      if (op === "forget") { if (chat.mode === "twitch") await chat.setMode("off"); chat.auth.forget(); return { twitch: chat.auth.status() }; }
      throw new Error("op: connect | refresh | forget");
    }
    case "/api/chat/youtube": {
      const op = String(body?.op ?? "");
      if (op === "connect") return { youtube: await chat.yt.connect(String(body?.clientId ?? ""), String(body?.clientSecret ?? ""), String(body?.video ?? "")) };
      if (op === "on" || op === "off") return { result: chat.setYouTube(op === "on"), youtube: chat.yt.view() };
      if (op === "video") { chat.yt.setVideo(String(body?.video ?? "")); return { youtube: chat.yt.view() }; }
      if (op === "forget") { chat.setYouTube(false); chat.yt.forget(); return { youtube: chat.yt.view() }; }
      throw new Error("op: connect | on | off | video | forget");
    }
  }
  throw new Error("unknown chat action");
}

async function vaultAction(p: string, body: any, by: string): Promise<unknown> {
  const now = Date.now();
  switch (p) {
    case "/api/vault/draft": {
      const size = body?.size !== undefined ? Number(body.size) : PREFS.squadSize;
      const m = desk.draftNext(now, size, { tier: body?.tier !== undefined ? Number(body.tier) : undefined, template: body?.template ?? null });
      return { mission: m };
    }
    case "/api/vault/result":
      return { applied: desk.applyEnd(body as MissionEnd, now) };
    case "/api/vault/abort": {
      const ok = vault.abort(String(body?.mission ?? ""), now);
      if (ok) vaultFeed({ ev: "vault.abort", mission: String(body?.mission), by });
      return { aborted: ok };
    }
    case "/api/vault/member":
      vault.setMember(String(body?.user ?? ""), !!body?.on);
      return { dweller: vault.dweller(String(body?.user ?? "")) };
    case "/api/vault/respec":
      return { dweller: vault.respec(String(body?.user ?? ""), body?.special as Special) };
    case "/api/vault/rollover":
      if (body?.confirm !== true) throw new Error("ends the campaign for everyone: send {confirm: true}");
      { const r = vault.rollover(now); alert("warn", `campaign rollover by ${by}: ${r.retired} retired, ${r.kept} citizens kept, campaign ${r.campaign}`); return r; }
  }
  throw new Error("unknown vault action");
}

async function route(req: http.IncomingMessage, res: http.ServerResponse) {
  const url = new URL(req.url ?? "/", "http://x");
  const p = url.pathname;
  if (TOKEN && (p.startsWith("/api") || p === "/mcp")) {
    const t = url.searchParams.get("t") ?? req.headers["x-tower-token"];
    if (t !== TOKEN) return send(res, 401, { error: "token required" });
  }

  if (p === "/mcp") return routeMcp(req, res);
  if (req.method === "GET") {
    if (p === "/" || p === "/index.html") return send(res, 200, fs.readFileSync(path.join(ROOT, "public", "index.html"), "utf8"), "text/html");
    if (p === "/overlay") return send(res, 200, fs.readFileSync(path.join(ROOT, "public", "overlay.html"), "utf8"), "text/html");
    if (p === "/api") return send(res, 200, API_DOC);
    if (p === "/api/brief") return send(res, 200, brief(), "text/plain");
    if (p === "/api/state") return send(res, 200, snapshot());
    if (p === "/api/bench") return send(res, 200, bench.status());
    if (p === "/api/awareness") {
      if (!link.stageAlive) return send(res, 503, { error: "the game isn't connected" });
      if (!awareSettings || Date.now() - awareSettings.at > 300_000) awareSettings = { at: Date.now(), s: await readSettings(game) };
      const scope = url.searchParams.get("scope") ?? (bench.roles().length >= 2 ? "roles" : "scene");
      const refs = scope === "roles" ? bench.roles().map((r) => r.ref) : undefined;
      try { return send(res, 200, { scope, ...(await awareness(game, { refs, radius: Number(url.searchParams.get("radius") ?? 4000), settings: awareSettings.s })) }); }
      catch (e) { return send(res, 500, { error: (e as Error).message }); }
    }
    if (p === "/api/perception-log") {
      const es = plog.of(url.searchParams.get("ref") ?? undefined, Number(url.searchParams.get("limit") ?? 30), url.searchParams.get("since") ?? undefined);
      return send(res, 200, { watch: plogSet({}), entries: es, lines: es.map((e) => plogLine(e, !url.searchParams.get("ref"))) });
    }
    if (p === "/api/bench/roster") return send(res, 200, link.stageAlive ? { roles: await bench.roster().catch(() => bench.roles()) } : { roles: bench.roles(), offline: true });
    if (p === "/api/bench/run") {
      const id = String(url.searchParams.get("id") ?? "");
      const wait = Math.min(120, Number(url.searchParams.get("wait") ?? 0));
      for (let i = 0; i < wait * 4 && bench.current()?.id === id; i++) await new Promise((r) => setTimeout(r, 250));
      const r = bench.getRun(id);
      return r ? send(res, 200, r) : send(res, 404, { error: "no such run" });
    }
    if (p.startsWith("/api/bench/snaps/")) {
      const f = path.join(DATA_DIR, "bench", "snaps", path.basename(p));
      if (!fs.existsSync(f)) return send(res, 404, { error: "no such snapshot" });
      res.writeHead(200, { "content-type": "image/jpeg", "cache-control": "no-store" });
      return res.end(fs.readFileSync(f));
    }
    if (p === "/api/overlay") return send(res, 200, overlayView());
    if (p === "/api/chat") return send(res, 200, chat.summary(true));
    if (p === "/api/ops") return send(res, 200, opsSummary());
    if (p === "/api/ops/log") return send(res, 200, ops.tail(String(url.searchParams.get("name") ?? ""), Number(url.searchParams.get("bytes") ?? 64000)), "text/plain");
    if (p === "/api/vault") return send(res, 200, vault.summary(Date.now()));
    if (p === "/api/vault/rules") return send(res, 200, { rules: RULES, packages: PACKAGES, jobs: JOBS });
    if (p === "/api/vault/missions") return send(res, 200, vault.missions(Number(url.searchParams.get("limit") ?? 20)));
    if (p.startsWith("/api/vault/mission/")) {
      const id = decodeURIComponent(p.slice("/api/vault/mission/".length));
      const m = vault.mission(id);
      return m ? send(res, 200, { ...m, log: rec.mission(id) }) : send(res, 404, { error: "no such mission" });
    }
    if (p === "/api/vault/dweller") {
      const user = String(url.searchParams.get("user") ?? "");
      const d = vault.dweller(user);
      return send(res, d ? 200 : 404, d ? { dweller: d, card: vault.card(d), present: vault.present(user, Date.now()), ledger: vault.ledger(user) } : { error: "no active dweller", ledger: vault.ledger(user) });
    }
    if (p === "/api/events") {
      const since = Number(url.searchParams.get("since") ?? 0);
      const wait = Math.min(55, Number(url.searchParams.get("wait") ?? 0));
      const deadline = Date.now() + wait * 1000;
      while (wait && Date.now() < deadline && !feed.some((x) => x.seq > since)) await sleep(250);
      return send(res, 200, { last: feedSeq, events: feed.filter((x) => x.seq > since) });
    }
    if (p === "/api/stream") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
      res.write(`event: state\ndata: ${JSON.stringify(snapshot())}\n\n`);
      res.write(`event: backlog\ndata: ${JSON.stringify(feed.slice(-200))}\n\n`);
      clients.add(res);
      req.on("close", () => clients.delete(res));
      return;
    }
    return send(res, 404, { error: "not found" });
  }

  if (req.method !== "POST") return send(res, 405, { error: "method not allowed" });
  let body: any;
  try { body = await readBody(req); } catch (err) { return send(res, 400, { error: String((err as Error).message) }); }
  const by = String(body?.by ?? req.headers["x-actor"] ?? "host");
  const loopback = isLoopback(req);

  if (p.startsWith("/mock/twitch/")) {
    const r = loopback && chat.mock ? chat.mock.helix("POST", p, body) : null;
    return r ? send(res, r.status, r.body) : send(res, 404, { error: "mock Twitch is off (chat mode mock turns it on)" });
  }
  // OBS frames for camera work (S-02e): what the stream would show, without screen access
  if (p === "/api/obs/items" || p === "/api/obs/screenshot") {
    if (!loopback) return send(res, 403, { error: "OBS controls are only allowed from this PC" });
    if (obs.status !== "connected") return send(res, 409, { error: "OBS is not connected" });
    try {
      if (p === "/api/obs/items") {
        const scene = String(body?.scene ?? "Scene");
        const r = await obs.request("GetSceneItemList", { sceneName: scene });
        return send(res, 200, { scene, items: (r.sceneItems ?? []).map((i: any) => ({ name: i.sourceName, kind: i.inputKind, enabled: i.sceneItemEnabled })) });
      }
      const source = String(body?.source ?? "Scene");
      const width = Math.max(320, Math.min(3840, Number(body?.width ?? 1280)));
      const r = await obs.request("GetSourceScreenshot", { sourceName: source, imageFormat: "png", imageWidth: width });
      const b64 = String(r.imageData ?? "").replace(/^data:image\/png;base64,/, "");
      const dir = path.join(DATA_DIR, "snaps");
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `obs-${new Date().toISOString().replace(/[:.]/g, "-")}${body?.label ? "-" + String(body.label).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40) : ""}.png`);
      fs.writeFileSync(file, Buffer.from(b64, "base64"));
      return send(res, 200, { ok: true, file, bytes: fs.statSync(file).size });
    } catch (err) {
      return send(res, 400, { error: String((err as Error).message) });
    }
  }
  if (p === "/api/obs") {
    if (!loopback) return send(res, 403, { error: "OBS controls are only allowed from this PC" });
    try {
      const op = String(body?.op ?? "");
      let result: unknown = null;
      if (op === "setup") result = obs.setup({ url: body?.url, password: body?.password, card: body?.card, auto: body?.auto });
      else if (op === "card") result = await obs.cardOn("by " + by);
      else if (op === "back") result = await obs.cardOff("by " + by);
      else if (op === "refresh") { await obs.refresh(); result = obs.view(); }
      else if (op === "forget") { obs.forget(); result = "forgotten"; }
      else throw new Error("op: setup | card | back | refresh | forget");
      pushFeed({ ev: "tower.action", path: p, op, by });
      return send(res, 200, { ok: true, result, obs: obs.view() });
    } catch (err) {
      return send(res, 400, { error: String((err as Error).message) });
    }
  }
  if (p.startsWith("/api/chat/")) {
    if (!loopback) return send(res, 403, { error: "chat controls are only allowed from this PC" });
    try {
      const r = await chatAction(p, body);
      pushFeed({ ev: "tower.action", path: p, by });
      return send(res, 200, { ok: true, ...r });
    } catch (err) {
      return send(res, 400, { error: String((err as Error).message) });
    }
  }
  if (p.startsWith("/api/vault/")) {
    try {
      const r = await vaultAction(p, body, by);
      pushFeed({ ev: "tower.action", path: p, by });
      return send(res, 200, { ok: true, ...(r as object) });
    } catch (err) {
      return send(res, 400, { error: String((err as Error).message) });
    }
  }
  if (p.startsWith("/api/ops/")) {
    if (!loopback) return send(res, 403, { error: "ops actions are only allowed from this PC" });
    try {
      switch (p) {
        case "/api/ops/jobs": {
          if (!body?.script) return send(res, 400, { error: "script required" });
          const name = ops.submit(String(body.name ?? "job"), String(body.script), body.kind === "sh" ? "sh" : "ps1");
          pushFeed({ ev: "tower.action", path: p, by, job: name });
          return send(res, 200, { ok: true, name, mode: ops.mode });
        }
        case "/api/ops/stop":
          ops.requestStop(String(body?.name ?? ""));
          return send(res, 200, { ok: true });
        case "/api/ops/prefs":
          if (body?.autostart !== undefined) setAutostart(!!body.autostart);
          if (body?.openOnStage !== undefined) PREFS.openOnStage = !!body.openOnStage;
          saveSettings();
          broadcast("ops", opsSummary());
          return send(res, 200, { ok: true, ...opsSummary() });
        case "/api/ops/restart":
          if (!SUPERVISED) return send(res, 409, { ok: false, error: "Tower was not started by START-TOWER.cmd, so it cannot restart itself" });
          alert("warn", `Tower restarting (requested by ${by})`);
          send(res, 200, { ok: true, restarting: true });
          setTimeout(() => shutdown(RESTART_CODE), 400);
          return;
      }
    } catch (err) {
      return send(res, 500, { ok: false, error: (err as Error).message });
    }
    return send(res, 404, { error: "not found" });
  }
  pushFeed({ ev: "tower.action", path: p, by });
  try {
    switch (p) {
      case "/api/cam": {
        const c = String(body?.cmd ?? "");
        if (c === "overhead") return send(res, 200, { ok: true, result: await camOverhead(body ?? {}), cam });
        if (c === "leap") return send(res, 200, { ok: true, result: await camLeap(), cam });
        if (c === "toggle") return send(res, 200, { ok: true, result: await camToggle(by), cam });
        if (c === "mark") return send(res, 200, { ok: true, ...(await camMark(by)) });
        if (c === "markkey") { PREFS.camMarkKey = String(body?.key ?? "F11"); saveSettings(); watchKeys(); return send(res, 200, { ok: true, markKey: camMarkKey() }); }
        if (c === "hotkey") { PREFS.camHotkey = String(body?.key ?? "F10"); saveSettings(); watchKeys(); return send(res, 200, { ok: true, hotkey: camHotkey() }); }
        if (c === "seed") {
          const mode = body?.mode === "overhead" ? "overhead" : "normal";
          Object.assign(cam, { mode, returnTo: body?.returnTo ?? cam.returnTo, hudHidden: mode === "overhead" ? !!body?.hudHidden : false });
          saveCam();
          return send(res, 200, { ok: true, cam });
        }
        throw new Error("cmd: overhead {back?, up?, pitch?, fov?} | leap | seed {mode, returnTo}");
      }
      case "/api/bench/run":
        return send(res, 200, await bench.run({ recipe: body?.recipe, name: body?.name, steps: body?.steps, wait: body?.wait }));
      case "/api/perception-log/watch":
        return send(res, 200, plogSet((body ?? {}) as { on?: boolean; scope?: string; radius?: number; every?: number }));
      case "/api/bench/stop":
        return send(res, 200, await bench.stop());
      case "/api/bench/reset":
        return send(res, 200, await bench.reset());
      case "/api/note":
        return send(res, 200, { ok: true, note: rec.note(String(body?.text ?? "").slice(0, 2000), by, String(body?.mission ?? "auto")) });
      case "/api/stage":
        return send(res, 200, await link.send(String(body?.cmd), body?.args ?? {}));
    }
  } catch (err) {
    return send(res, 409, { ok: false, error: (err as Error).message });
  }
  return send(res, 404, { error: "not found" });
}

// ---- start --------------------------------------------------------------------------------------
link.start({ pollMs: 25 }); // 25 ms, not 100: a perception read is mostly round trips (horde test 2026-12-05: 4.6 s a read at 9 actors)
ops.start();
let lastWindowOpen = 0;

const server = http.createServer((req, res) => {
  route(req, res).catch((err) => {
    try { send(res, 500, { error: String(err) }); } catch { /* response already started */ }
  });
});
server.on("upgrade", (req, sock) => {
  if (!chat.mock?.handleUpgrade(req, sock)) sock.destroy();
});
server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") console.error(`port ${PORT} is busy: is Tower already running? Open http://localhost:${PORT}`);
  else console.error(err);
  process.exit(1);
});
server.listen(PORT, LAN ? "0.0.0.0" : "127.0.0.1", () => {
  const url = localUrl();
  console.log(`Tower (new-vegas-shelter) on ${url}${SUPERVISED ? " (supervised)" : ""}`);
  console.log(`job runner:   ${ops.mode} (${path.join(REPO, ".agent")})`);
  console.log(`stage folder: ${STAGE_DIR}${link.installed ? "" : " (not installed yet)"}`);
  console.log(`data folder:  ${DATA_DIR}`);
  if (LAN) console.log(`LAN mode: open http://<this-pc-ip>:${PORT}/?t=${TOKEN} on your phone`);
  if (has("open")) openWindow(url);
});

function localUrl() {
  return `http://localhost:${PORT}/${TOKEN ? `?t=${TOKEN}` : ""}`;
}
function shutdown(code: number) {
  ops.stop();
  chat.close();
  link.stop();
  server.close();
  vault.close();
  setTimeout(() => process.exit(code), 200);
}
function openWindow(url: string) {
  lastWindowOpen = Date.now();
  if (process.platform === "win32") {
    const line = `start "" msedge --app=${url} --window-size=1500,950`;
    spawn("cmd.exe", ["/d", "/s", "/c", `"${line}"`], { detached: true, stdio: "ignore", windowsHide: true, windowsVerbatimArguments: true }).unref();
  } else {
    console.log("open this URL in a browser:", url);
  }
}
process.on("unhandledRejection", (err) => console.error("unhandled rejection (kept running):", err));
process.on("SIGINT", () => shutdown(0));

// ---- self-update: restart when Tower's own code changes (supervised only) -------------------------
// Waits 3 s after the last change and until no mission is out, so an update never cuts a mission.
if (SUPERVISED) {
  const srcDir = path.join(ROOT, "src");
  const signature = () => {
    try {
      return fs.readdirSync(srcDir).filter((f) => f.endsWith(".ts")).sort()
        .map((f) => { const st = fs.statSync(path.join(srcDir, f)); return `${f}:${st.size}:${st.mtimeMs}`; }).join("|");
    } catch { return ""; }
  };
  let lastSig = signature();
  let changedAt = 0;
  let announced = false;
  setInterval(() => {
    const sig = signature();
    if (sig && sig !== lastSig) { lastSig = sig; changedAt = Date.now(); }
  }, 2000);
  setInterval(() => {
    if (!changedAt || Date.now() - changedAt < 3000) return;
    if (vault.missions(5).some((m) => m.status === "drafted")) {
      if (!announced) alert("info", "Tower update received: will restart after the current mission");
      announced = true;
      return;
    }
    changedAt = 0;
    alert("warn", "Tower code changed: restarting to load it");
    shutdown(RESTART_CODE);
  }, 1000);
}
