// Ref lifecycle: every reference Tower creates or removes in the game, with its address in game memory, so the next
// crash log can be checked against it (host 2026-12-05: "we didn't record properly then; let's move better now").
//
// VaultStage 0.6.1 returns `addr` (the TESForm pointer) with every form from script.eval. A crash logger "bad pointer"
// (a register or stack value) that falls inside an object we made, or one we deleted, names it. File:
// tower/data/ref-lifecycle.jsonl (append-only). `crashCheck` reads the newest CrashLogger log and does the matching.
import * as fs from "node:fs";
import * as path from "node:path";

export interface RefEvent {
  at: string; op: "spawn" | "marker" | "disable" | "delete" | "enable" | "adopt" | "unlink";
  ref: string; addr: string | null; base?: string; name?: string | null; role?: string; by?: string;
}

/** Large enough for any reference object (Character is the biggest we make); a pointer inside counts as a match. */
export const OBJECT_SPAN = 0x400;

export class Lifecycle {
  readonly file: string;
  constructor(dataDir: string) { this.file = path.join(dataDir, "ref-lifecycle.jsonl"); fs.mkdirSync(dataDir, { recursive: true }); }
  /** Called after every event (vision.ts forgets a reused id's old look). */
  onAdd?: (e: Omit<RefEvent, "at">) => void;
  add(e: Omit<RefEvent, "at">) { try { fs.appendFileSync(this.file, JSON.stringify({ at: new Date().toISOString(), ...e }) + "\n"); } catch { /* never stop the bench */ } try { this.onAdd?.(e); } catch { /* ditto */ } }
  /** When the actor now holding this id came into the world (its last spawn or adopt), or null if not ours. Ids are reused
   *  at once after a delete, so memories keyed by id must start here (2026-12-05: a new settler got an old one's memories). */
  bornAt(ref: string): string | null {
    const id = ref.toUpperCase();
    const e = this.all().filter((x) => x.ref === id && (x.op === "spawn" || x.op === "adopt")).pop();
    return e?.at ?? null;
  }
  all(): RefEvent[] {
    if (!fs.existsSync(this.file)) return [];
    return fs.readFileSync(this.file, "utf8").split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l) as RefEvent]; } catch { return []; } });
  }
}

/** Hex values a crash log shows in its Registry and Stack sections (and the calltrace frames). Pure. */
export function crashValues(log: string): { where: string; value: number }[] {
  const out: { where: string; value: number }[] = [];
  for (const m of log.matchAll(/^\s*(e[a-z]{2}|[0-9A-F]{2}) \| 0x([0-9A-F]{8})/gim)) out.push({ where: m[1]!, value: parseInt(m[2]!, 16) });
  return out;
}

/** Which of our references a crash log points into. Pure. */
export function matchCrash(values: { where: string; value: number }[], events: RefEvent[]) {
  const byAddr = new Map<number, RefEvent[]>();
  for (const e of events) if (e.addr) { const a = parseInt(e.addr, 16); byAddr.set(a, [...(byAddr.get(a) ?? []), e]); }
  const hits: { where: string; value: string; offset: number; ref: string; history: RefEvent[] }[] = [];
  for (const v of values) for (const [a, hist] of byAddr) {
    const off = v.value - a;
    if (off >= 0 && off < OBJECT_SPAN) hits.push({ where: v.where, value: v.value.toString(16).toUpperCase().padStart(8, "0"), offset: off, ref: hist[hist.length - 1]!.ref, history: hist });
  }
  return hits;
}

/** The last commands the game acknowledged before it stopped: VaultStage's events file (acks with times) joined with its
 *  command file (by session and seq). A crash often shows up long after its cause; this is the record of what ran. */
export function lastCommands(stageDir: string, n = 15): string[] {
  const tail = (f: string, bytes: number) => {
    if (!fs.existsSync(f)) return [] as string[];
    const size = fs.statSync(f).size, fd = fs.openSync(f, "r"), len = Math.min(size, bytes), buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len); fs.closeSync(fd);
    return buf.toString("utf8").split("\n").slice(1).filter(Boolean);
  };
  const acks: { ts: number; sid: string; seq: number; cmd: string; ok: boolean; err?: string }[] = [];
  let lastHb: { ts: number; fps: number; stalled: number } | null = null;
  // VaultStage 0.6.2's heap watch: heap 0's full stats every 5 s (mem.heap); the first failure dates the damage
  let heapOk: any = null, heapBad: any = null, heapChecks = 0;
  for (const l of tail(path.join(stageDir, "vault_events.jsonl"), 1_500_000)) {
    try {
      const e = JSON.parse(l);
      if (e.ev === "ack") acks.push(e);
      if (e.ev === "hb") lastHb = { ts: e.ts, fps: e.fps, stalled: e.stalled_ms ?? 0 };
      if (e.ev === "mem.heap") { heapChecks++; if (e.ok) heapOk = e; else if (!heapBad || (heapOk && heapOk.ts > heapBad.ts)) heapBad = e; }
    } catch { /* torn */ }
  }
  const mib = (b: number) => (b / 1048576).toFixed(1);
  const heapLine = !heapChecks ? "  heap watch: no checks in the events (VaultStage before 0.6.2?)"
    : `  heap watch: last good check ${heapOk ? `${new Date(heapOk.ts).toISOString().slice(11, 23)} (${mib(heapOk.used)} of ${mib(heapOk.size)} MiB used, ${heapOk.blocks} blocks, ${heapOk.us} us)` : "none"}` +
      (heapBad && (!heapOk || heapBad.ts > heapOk.ts) ? `; FAILED since ${new Date(heapBad.ts).toISOString().slice(11, 23)} (${heapBad.code}${heapBad.after ? `, checked after: ${String(heapBad.after).slice(0, 160)}` : ""})` : "; no failure after it");
  const cmds = new Map<string, string>();
  for (const l of tail(path.join(stageDir, "vault_cmd.jsonl"), 1_500_000)) {
    try { const c = JSON.parse(l); cmds.set(`${c.sid}:${c.seq}`, c.cmd === "script.eval" ? `eval ${c.args?.expr}` : c.cmd === "script.run" ? `run ${c.args?.line}` : c.cmd); } catch { /* torn */ }
  }
  const last = acks.slice(-n);
  const end = last.length ? last[last.length - 1]!.ts : 0;
  return [
    ...last.map((a) => `  ${new Date(a.ts).toISOString().slice(11, 23)} (${((a.ts - end) / 1000).toFixed(2)} s) ${cmds.get(`${a.sid}:${a.seq}`) ?? a.cmd}${a.ok ? "" : `  FAILED ${a.err ?? ""}`}`),
    lastHb ? `  last heartbeat ${new Date(lastHb.ts).toISOString().slice(11, 23)}: fps ${lastHb.fps}, main loop stalled ${lastHb.stalled} ms` : "  no heartbeat found",
    heapLine,
  ];
}

/** The newest crash log in <game>/Crash Logs, checked against the lifecycle file. */
export function crashCheck(gameDir: string, lc: Lifecycle, which?: string) {
  const dir = path.join(gameDir, "Crash Logs");
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.startsWith("CrashLogger")).sort() : [];
  const f = which ? files.find((x) => x.includes(which)) : files[files.length - 1];
  if (!f) return { file: null, text: "no crash logs" };
  // A hang leaves no crash log (2026-12-06 10:19: the main loop stopped after a compile exception, and crash_check
  // analysed a crash from an hour before). If the game kept talking well after the newest log, say so and show what
  // the plugin wrote last instead.
  const stageDir = path.join(gameDir, "Data", "NVSE", "Plugins", "VaultStage");
  if (!which) {
    const evAt = (() => { try { return fs.statSync(path.join(stageDir, "vault_events.jsonl")).mtimeMs; } catch { return 0; } })();
    const logAt = fs.statSync(path.join(dir, f)).mtimeMs;
    if (evAt - logAt > 60_000) {
      const plog = (() => { try { return fs.readFileSync(path.join(stageDir, "VaultStage.log"), "utf8").trim().split("\n").slice(-8); } catch { return [] as string[]; } })();
      return { file: null, text: [`no crash log since the game last talked to us (the newest, ${f}, is ${Math.round((evAt - logAt) / 60000)} min older): it hung or closed without one`,
        "VaultStage.log, last lines (game-local time):", ...plog.map((l) => "  " + l),
        "the last commands the game acknowledged (newest last):", ...lastCommands(stageDir)].join("\n") };
    }
  }
  const log = fs.readFileSync(path.join(dir, f), "utf8");
  const thread = /Thread: (.+)/.exec(log)?.[1]?.trim() ?? "?";
  // when the crash logger wrote the file: the crash (its name is local time, which a clock in another zone misreads)
  const crashAt = fs.statSync(path.join(dir, f)).mtimeMs;
  const top = /\|\s+FalloutNV \((0x[0-9A-F]+)\)/.exec(log)?.[1] ?? "?";
  const events = lc.all();
  const hits = matchCrash(crashValues(log), events);
  // A freed ref's address gets reused. If the logger names a game form (not FF) living at that address now, say so:
  // the match is then only an old address (2026-12-06 22:31: our old marker addresses, now a vanilla overpass pillar).
  const nowHolds = (value: string) => {
    const m = new RegExp(`\\| 0x${value} \\|[^\\n]*Class: (\\w+)[^\\n]*\\n(?:[^\\n]*\\n){0,2}?\\s*FormID: ([0-9A-F]{8})(?: \\("([^"]*)"\\))?`).exec(log);
    return m && !m[2]!.startsWith("FF") ? ` (the address now holds a game ${m[1]}, ${m[2]}${m[3] ? ` "${m[3]}"` : ""}: an old address of ours, reused)` : "";
  };
  // An FF id under "Current Package:" is a package the engine made at run time (the combat package), not a reference:
  // the game hands out FF ids to both from one counter, so a freed marker's id can come back as a package
  // (2026-12-06 16:34: FF00132A was a bench spawn marker and then d4's combat package).
  const pkgs = new Set([...log.matchAll(/Current Package:\s*\n\s*Full Name:[^\n]*\n\s*FormID: (FF[0-9A-F]{6})/g)].map((m) => m[1]!));
  const ours = [...log.matchAll(/FormID: (FF[0-9A-F]{6})/g)].map((m) => m[1]!).filter((id) => !pkgs.has(id));
  // the logger's memory picture (2026-12-06: three heap crashes at site 1 all read "Failed to get stats for heap 0",
  // the earlier crashes didn't): keep it in view with every check
  const mem = [/Virtual\s+Usage:\s*([^\n]+)/.exec(log)?.[1]?.trim() && `virtual ${/Virtual\s+Usage:\s*([^\n]+)/.exec(log)![1]!.trim()}`,
    /Total Pool Memory:\s*([^\n]+)/.exec(log)?.[1] && `pools ${/Total Pool Memory:\s*([^\n]+)/.exec(log)![1]!.trim()}`,
    /Failed to get stats for heap 0/.test(log) ? "heap 0: no stats (the logger couldn't read it)" : null,
    /Loaded Cells: (\d+)/.exec(log)?.[1] && `loaded cells ${/Loaded Cells: (\d+)/.exec(log)![1]}`].filter(Boolean).join("; ");
  const lines = [`${f}: thread ${thread}, top frame ${top}`, ...(mem ? [`memory: ${mem}`] : []),
    hits.length ? `points into ${hits.length} of our references:` : `no register or stack value points into a reference we made or removed (${events.length} recorded)`,
    ...hits.map((h) => `  ${h.where} = ${h.value}: ${h.ref} +0x${h.offset.toString(16)}; ${h.history.slice(-6).map((e) => `${e.op} ${e.at.slice(11, 19)}`).join(", ")}${nowHolds(h.value)}`),
    ours.length ? `runtime refs (FF...) named in the log: ${[...new Set(ours)].join(", ")}` : "no runtime refs (FF...) named in the log",
    ...(pkgs.size ? [`run-time packages (an actor's current package, e.g. combat): ${[...pkgs].join(", ")}`] : []),
    // a named ref is often reached through its 3D node or process, not the reference itself: give its story by id
    ...[...new Set(ours)].map((id) => {
      const hist = events.filter((e) => e.ref === id);
      if (!hist.length) return `  ${id}: not one of ours`;
      const born = [...hist].reverse().find((e) => e.op === "spawn" || e.op === "adopt");
      const age = born && crashAt ? ` (${((crashAt - Date.parse(born.at)) / 1000).toFixed(1)} s before the crash)` : "";
      return `  ${id}: ${hist.slice(-3).map((e) => `${e.op} ${e.at.slice(11, 23)}${e.role ? ` as ${e.role}` : ""} ${e.base ?? ""}`).join("; ")}${age ? `; last ${born!.op}${age}` : ""}`;
    }),
    ...(!which ? ["the last commands the game acknowledged (newest last):", ...lastCommands(stageDir)] : [])];
  return { file: f, thread, top, hits, ours: [...new Set(ours)], text: lines.join("\n") };
}
