// Ref lifecycle: every reference Tower creates or removes in the game, with its address in game memory, so the next
// crash log can be checked against it (host 2026-12-05: "we didn't record properly then; let's move better now").
//
// VaultStage 0.6.1 returns `addr` (the TESForm pointer) with every form from script.eval. A crash logger "bad pointer"
// (a register or stack value) that falls inside an object we made, or one we deleted, names it. File:
// tower/data/ref-lifecycle.jsonl (append-only). `crashCheck` reads the newest CrashLogger log and does the matching.
import * as fs from "node:fs";
import * as path from "node:path";

export interface RefEvent {
  at: string; op: "spawn" | "marker" | "disable" | "delete" | "enable" | "adopt";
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

/** The newest crash log in <game>/Crash Logs, checked against the lifecycle file. */
export function crashCheck(gameDir: string, lc: Lifecycle, which?: string) {
  const dir = path.join(gameDir, "Crash Logs");
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.startsWith("CrashLogger")).sort() : [];
  const f = which ? files.find((x) => x.includes(which)) : files[files.length - 1];
  if (!f) return { file: null, text: "no crash logs" };
  const log = fs.readFileSync(path.join(dir, f), "utf8");
  const thread = /Thread: (.+)/.exec(log)?.[1]?.trim() ?? "?";
  const top = /\|\s+FalloutNV \((0x[0-9A-F]+)\)/.exec(log)?.[1] ?? "?";
  const events = lc.all();
  const hits = matchCrash(crashValues(log), events);
  const ours = [...log.matchAll(/FormID: (FF[0-9A-F]{6})/g)].map((m) => m[1]!);
  const lines = [`${f}: thread ${thread}, top frame ${top}`,
    hits.length ? `points into ${hits.length} of our references:` : `no register or stack value points into a reference we made or removed (${events.length} recorded)`,
    ...hits.map((h) => `  ${h.where} = ${h.value}: ${h.ref} +0x${h.offset.toString(16)}; ${h.history.map((e) => `${e.op} ${e.at.slice(11, 19)}`).join(", ")}`),
    ours.length ? `runtime refs (FF...) named in the log: ${[...new Set(ours)].join(", ")}` : "no runtime refs (FF...) named in the log"];
  return { file: f, thread, top, hits, ours: [...new Set(ours)], text: lines.join("\n") };
}
