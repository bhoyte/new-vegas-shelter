// Tour logger: polls Tower (POST /mcp) every ~3 s while the host walks around Goodsprings.
// Writes <out>/log.jsonl (every tick), <out>/events.txt (plain lines), <out>/shots/*.jpg (on events).
// Stops on <out>/STOP, after 90 min, or when killed. FORCE=1 reads NPCs even while paused (for a dry run).
// Usage: node tools/tour-logger.mjs .agent/out/tour-<date>   (first used on the Goodsprings tour, 2026-11-29)
import fs from "node:fs";
import path from "node:path";

const OUT = process.argv[2];
if (!OUT) { console.error("usage: node tour-logger.mjs <outdir>"); process.exit(2); }
fs.mkdirSync(path.join(OUT, "shots"), { recursive: true });
const URL = "http://localhost:7078/mcp";
const TICK_MS = 3000, SHOT_GAP_MS = 5000, IDLE_SHOT_MS = 45000, MAX_MS = 90 * 60 * 1000;
const t0 = Date.now();
let id = 0;

async function call(name, args, timeoutMs = 20000) {
  const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(URL, { method: "POST", signal: ctl.signal, headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }) });
    const j = await r.json();
    if (j.error) return { err: j.error.message ?? JSON.stringify(j.error) };
    const res = j.result;
    const text = res.content?.find((c) => c.type === "text")?.text ?? "";
    if (res.isError) return { err: text };
    return { text, data: res.structuredContent ?? null };
  } catch (e) { return { err: String(e.message ?? e) }; } finally { clearTimeout(timer); }
}

// One game_eval; returns the value (number, string, form id) or null.
async function ev(expr) {
  const r = await call("game_eval", { expr }, 8000);
  if (r.err) return null;
  const d = r.data ?? {};
  if (d.type === "number") return d.num;
  if (d.type === "string") return d.str;
  if (d.type === "form") return d.form_id;
  const t = r.text.split("\n\n{")[0].trim();
  if (/^-?[\d.]+(e[+-]?\d+)?$/i.test(t)) return Number(t);
  if (t.startsWith('"')) return t.replace(/^"|"$/g, "");
  const m = t.match(/^form ([0-9A-F]{8})/); if (m) return m[1];
  return t || null;
}

const PLAYER_EXPRS = {
  cell: "player.GetParentCell", cellName: "GetName (player.GetParentCell)",
  x: "player.GetPos X", y: "player.GetPos Y", z: "player.GetPos Z",
  body: "GetName (player.GetEquippedObject 2)", bodyId: "GetEditorID (player.GetEquippedObject 2)",
  head: "GetName (player.GetEquippedObject 0)", weapon: "GetName (player.GetEquippedObject 5)",
  weaponOut: "player.IsWeaponOut", sneaking: "player.IsSneaking", combat: "player.IsInCombat",
  health: "player.GetAV Health", hour: "GameHour", menu: "GetActiveMenuMode", dialogue: "MenuMode 1009",
  crosshair: "GetCrosshairRef", crosshairName: "GetName (GetCrosshairRef)", firstPerson: "IsPC1stPerson",
};

async function playerState() {
  const keys = Object.keys(PLAYER_EXPRS);
  const vals = await Promise.all(keys.map((k) => ev(PLAYER_EXPRS[k])));
  const p = Object.fromEntries(keys.map((k, i) => [k, vals[i]]));
  for (const k of ["x", "y", "z"]) if (typeof p[k] === "number") p[k] = Math.round(p[k]);
  return p;
}

const events = fs.createWriteStream(path.join(OUT, "events.txt"), { flags: "a" });
const log = fs.createWriteStream(path.join(OUT, "log.jsonl"), { flags: "a" });
const clock = () => new Date().toTimeString().slice(0, 8);
function note(line) { const l = `${clock()} ${line}`; events.write(l + "\n"); console.log(l); }

let lastShot = 0, pendingShot = null, shotN = 0;
async function shot(label) {
  const now = Date.now();
  if (now - lastShot < SHOT_GAP_MS) { pendingShot = pendingShot ?? label; return; }
  lastShot = now; pendingShot = null;
  const tag = label.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
  const r = await call("game_screenshot", { label: tag }, 15000);
  if (r.err) { note(`  (${r.err})`); return; }
  const src = r.data?.file;
  if (src && fs.existsSync(src)) {
    const dst = path.join(OUT, "shots", `${String(++shotN).padStart(3, "0")}-${clock().replace(/:/g, "")}-${tag}.jpg`);
    fs.copyFileSync(src, dst); note(`  screenshot ${path.basename(dst)}`);
  }
}

const isRaven = (a) => /raven/i.test(a.name ?? "");
const human = (a) => !/^NVCr/i.test(a.editorId ?? "");
const who = (a) => `${a.name ?? a.ref} (${a.ref})`;

let prev = null; const prevDetect = new Map();
note(`tour logger started, writing to ${OUT}`);

while (Date.now() - t0 < MAX_MS && !fs.existsSync(path.join(OUT, "STOP"))) {
  const tickStart = Date.now();
  const p = await playerState();
  const paused = !process.env.FORCE && (p.menu === 1013 || p.menu === 1002 || p.menu === 1023); // pause menu, pip-boy-ish, loading
  const rec = { t: new Date().toISOString(), player: p };
  const evs = [];

  if (p.cell === null && p.x === null) {
    if (prev && prev.ok) note("game not answering (loading screen or Tower down)");
    prev = { ok: false, ...prev?.p ? { p: prev.p } : {} };
    log.write(JSON.stringify({ ...rec, err: "no answer" }) + "\n");
    await new Promise((r) => setTimeout(r, TICK_MS)); continue;
  }

  if (!paused) {
    const sc = await call("npc_scene", { radius: 4000, limit: 12 }, 20000);
    rec.scene = sc.data ?? { err: sc.err };
    const actors = sc.data?.actors ?? [];
    // Closest three, people before creatures, ravens last.
    const pick = [...actors].filter((a) => !a.dead).sort((a, b) => (human(b) - human(a)) || (isRaven(a) - isRaven(b)) || a.dist - b.dist).slice(0, 3);
    rec.close = [];
    for (const a of pick) {
      const pr = await call("npc_perception", { ref: a.ref, max: 30 }, 15000);
      const d = pr.data;
      if (!d) { rec.close.push({ ref: a.ref, err: pr.err }); continue; }
      const belief = d.beliefs?.about?.find((b) => b.ref === "00000014") ?? null;
      rec.close.push({ ref: a.ref, name: d.name, dist: d.dist, health: d.health, doing: d.doing, player: d.player, beliefOfPlayer: belief,
        heading: d.heading, pos: d.pos, text: pr.text.split("\n\n{")[0] });
    }
    // Who notices the player (value crossing 0), for every scene actor.
    for (const a of actors) {
      const v = a.detectsPlayer, was = prevDetect.get(a.ref);
      if (typeof v === "number" && v > -100) {
        if (was !== undefined && was <= 0 && v > 0) evs.push([`${who(a)} notices you (${v}, ${a.dist} away${a.seesPlayer ? ", in sight" : ""})`, `notice-${a.name}`]);
        if (was !== undefined && was > 0 && v <= 0) evs.push([`${who(a)} loses you (${v}, ${a.dist} away)`, null]);
        prevDetect.set(a.ref, v);
      }
    }
    rec.pcState = sc.data?.player ?? null;
  }

  if (prev?.p) {
    const q = prev.p;
    if (p.cell !== q.cell && p.cell && p.cellName !== q.cellName) evs.push([`enters ${p.cellName || p.cell} (from ${q.cellName || q.cell})`, `cell-${p.cellName}`]);
    if (p.dialogue === 1 && q.dialogue !== 1) evs.push([`starts talking (crosshair before: ${q.crosshairName || "nothing"}, now: ${p.crosshairName || "nothing"})`, `talk-${p.crosshairName || q.crosshairName}`]);
    if (p.dialogue !== 1 && q.dialogue === 1) evs.push(["conversation ends", "talk-end"]);
    if (p.bodyId !== q.bodyId) evs.push([`outfit now ${p.body || "none"} (was ${q.body || "none"})`, "outfit"]);
    if (p.weapon !== q.weapon) evs.push([`weapon now ${p.weapon || "none"} (was ${q.weapon || "none"})`, "weapon"]);
    if (p.weaponOut !== q.weaponOut) evs.push([p.weaponOut ? "draws weapon" : "holsters weapon", "weaponout"]);
    if (p.sneaking !== q.sneaking) evs.push([p.sneaking ? "starts sneaking" : "stops sneaking", null]);
    if (p.combat !== q.combat) evs.push([p.combat ? "COMBAT starts" : "combat ends", "combat"]);
    if (paused && !prev.paused) evs.push([`paused (menu ${p.menu})`, null]);
    if (!paused && prev.paused) evs.push(["unpaused", null]);
  } else {
    evs.push([`first read: ${p.cellName}, ${p.body}, ${p.weapon || "no weapon"}, hour ${p.hour}`, "start"]);
  }

  let label = null;
  for (const [line, l] of evs) { note(line); if (l && !label) label = l; }
  if (rec.close?.length && evs.length) for (const c of rec.close) note(`    ${c.name} ${c.dist} away: detects you ${c.player?.itDetects}, sees you ${c.player?.itSees}, record ${c.beliefOfPlayer ? `${c.beliefOfPlayer.level}, ${c.beliefOfPlayer.off ?? "never placed"} off` : "none"}`);
  rec.events = evs.map((e) => e[0]);
  log.write(JSON.stringify(rec) + "\n");

  if (!paused) {
    if (label) await shot(label);
    else if (pendingShot) await shot(pendingShot);
    else if (Date.now() - lastShot > IDLE_SHOT_MS) await shot("walk");
  }
  prev = { ok: true, p, paused };
  const wait = TICK_MS - (Date.now() - tickStart);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
}
note("tour logger stopped");
events.end(); log.end();
