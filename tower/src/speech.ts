// When a member NPC speaks (open item 1 of the mind plan, host 2026-12-05).
//
// Something happening starts a line, not a timer: a death it saw, a chatter addressing it, the first shot of a burst it
// heard, a face it sees for the first time. Cues that arrive close together are combined into one line (coalesce), each
// member waits between lines (cooldown), and when several cues wait the most important one leads. Old cues go stale.
// Every cue and every decision is logged (data/speech.jsonl) so a test can show what fired, joined or was dropped.
//
// The scheduling is pure (due, cuesOf); the model call and the display are deps (server.ts wires mind.ts and line.ts).
import * as fs from "node:fs";
import * as path from "node:path";
import { line as memLine, type LogEntry } from "./perception-log.ts";

export type CueKind = "death" | "hit" | "addressed" | "shot" | "heard_speech" | "corpse" | "new_face";
export const PRIORITY: Record<CueKind, number> = { death: 5, hit: 4, addressed: 3, shot: 2, heard_speech: 2, corpse: 2, new_face: 1 };
export interface Cue { kind: CueKind; at: number; text: string }
export interface SpeechSettings {
  on: boolean;
  /** Cues within this long of the first one are answered together. */
  coalesceMs: number;
  /** A member's quiet time after a line (or a decision to stay quiet). */
  cooldownMs: number;
  /** How long a line stays up. */
  showMs: number;
  /** A cue older than this is dropped unanswered (a death keeps twice as long). */
  staleMs: number;
  /** Anti-loop guard: max consecutive NPC-to-NPC overheard-speech replies before waiting for an external cue or quiet window. */
  maxSpeechChain: number;
  /** Quiet window (ms) that resets the NPC-to-NPC speech chain counter. */
  chainWindowMs: number;
}
// No cooldown (host 2026-12-06: "get rid of the 20 second rule ... we're trying to solve a problem we haven't had yet").
// A member still speaks one line at a time; cues that arrive while it's speaking are answered next.
export const DEFAULT_SPEECH: SpeechSettings = { on: true, coalesceMs: 2000, cooldownMs: 0, showMs: 5000, staleMs: 12000, maxSpeechChain: 3, chainWindowMs: 30_000 };

/** A member's cues from new perception-log entries. `seenBefore` holds observer>target pairs already greeted. Pure
 *  apart from adding to that set. */
export function cuesOf(es: LogEntry[], members: Set<string>, seenBefore: Set<string>): { ref: string; cue: Cue }[] {
  const out: { ref: string; cue: Cue }[] = [];
  for (const e of es) {
    if (!members.has(e.observer)) continue;
    const at = Date.parse(e.at) || Date.now(), text = memLine(e, false);
    if (e.kind === "saw_death") out.push({ ref: e.observer, cue: { kind: "death", at, text } });
    else if (e.kind === "hit" || (e.kind === "saw_hit" && e.what?.friendlyFire)) out.push({ ref: e.observer, cue: { kind: "hit", at, text } });
    else if (e.kind === "heard_shot") out.push({ ref: e.observer, cue: { kind: "shot", at, text } });
    else if (e.kind === "heard_speech") out.push({ ref: e.observer, cue: { kind: "heard_speech", at, text } });
    else if (e.kind === "found_corpse") out.push({ ref: e.observer, cue: { kind: "corpse", at, text } });
    else if (e.kind === "saw") {
      const k = `${e.observer}>${e.target}`;
      if (seenBefore.has(k)) continue;
      seenBefore.add(k);
      out.push({ ref: e.observer, cue: { kind: "new_face", at, text } });
    }
  }
  return out;
}

/** Drop stale cues and say whether a member's waiting cues should be answered now. Pure. */
export function due(cues: Cue[], lastSpoke: number | undefined, now: number, s: SpeechSettings): { fire: boolean; keep: Cue[]; stale: Cue[]; why: string } {
  const keep = cues.filter((c) => now - c.at <= s.staleMs * (c.kind === "death" ? 2 : 1));
  const stale = cues.filter((c) => !keep.includes(c));
  if (!keep.length) return { fire: false, keep, stale, why: "nothing waiting" };
  const first = Math.min(...keep.map((c) => c.at));
  if (now - first < s.coalesceMs) return { fire: false, keep, stale, why: "gathering" };
  if (lastSpoke !== undefined && now - lastSpoke < s.cooldownMs) return { fire: false, keep, stale, why: "cooling down" };
  return { fire: true, keep: [...keep].sort((a, b) => PRIORITY[b.kind] - PRIORITY[a.kind] || a.at - b.at), stale, why: "due" };
}

export interface SpeechRecord {
  at: string; ref: string;
  event: "cue" | "fired" | "stale" | "error";
  cue?: { kind: CueKind; text: string };
  /** fired: the cues answered, most important first; the line, the inner thought, where it showed. */
  cues?: { kind: CueKind; text: string }[];
  says?: string | null; thought?: string; shown?: string; ms?: number; err?: string;
}

export interface SpeechDeps {
  /** One model call: the member's packet plus what just happened. */
  speak(ref: string, now: string[], said: string[]): Promise<{ says: string | null; thought: string; ms: number; action?: string | null }>;
  /** Put the line above the member's head; returns where it went or why it didn't show. */
  show(ref: string, text: string, ms: number): Promise<string>;
  /** Optional broadcast hook: called after a member speaks so nearby NPCs overhear the line (Gap 1). */
  onSaid?(ref: string, text: string): Promise<void> | void;
  /** Optional action hook: called when the model also chose a physical action (NPC Direction). */
  onAction?(ref: string, action: string): Promise<void> | void;
  members(): Set<string>;
  now?(): number;
}

export class Speech {
  s: SpeechSettings = { ...DEFAULT_SPEECH };
  readonly file: string;
  private waiting = new Map<string, Cue[]>();
  private lastSpoke = new Map<string, number>();
  private busy = new Set<string>();
  private greeted = new Set<string>();
  private saidBy = new Map<string, { at: number; text: string }[]>();
  private speechChain = 0;
  private lastChainAt = 0;
  recent: SpeechRecord[] = [];
  private d: SpeechDeps;
  constructor(d: SpeechDeps, dataDir: string) { this.d = d; this.file = path.join(dataDir, "speech.jsonl"); }
  private now() { return this.d.now?.() ?? Date.now(); }
  private log(r: SpeechRecord) {
    this.recent.push(r); if (this.recent.length > 300) this.recent.splice(0, this.recent.length - 300);
    try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.appendFileSync(this.file, JSON.stringify(r) + "\n"); } catch { /* logging must not stop speech */ }
  }
  /** New perception-log entries (any observer); members' cues are kept. */
  feed(es: LogEntry[]) { if (this.s.on) for (const { ref, cue } of cuesOf(es, this.d.members(), this.greeted)) this.offer(ref, cue); }
  offer(ref: string, cue: Cue) {
    const now = this.now();
    if (now - this.lastChainAt > this.s.chainWindowMs) this.speechChain = 0;
    if (cue.kind === "heard_speech" && this.speechChain >= this.s.maxSpeechChain) return; // anti-ping-pong guard
    if (cue.kind !== "heard_speech") this.speechChain = 0;
    const id = ref.toUpperCase(), list = this.waiting.get(id) ?? [];
    list.push(cue); this.waiting.set(id, list);
    this.log({ at: new Date(cue.at).toISOString(), ref: id, event: "cue", cue: { kind: cue.kind, text: cue.text } });
  }
  /** A chatter (or the host) speaking to a member. */
  address(ref: string, from: string, text: string) { this.offer(ref, { kind: "addressed", at: this.now(), text: `${from} said to you: "${text}"` }); }
  /** Lines this member said lately, oldest first (for its packet, so it doesn't repeat itself). */
  said(ref: string, n = 5): string[] { return (this.saidBy.get(ref.toUpperCase()) ?? []).slice(-n).map((x) => `${new Date(x.at).toISOString().slice(11, 19)} you said: "${x.text}"`); }
  /** Forget a member's greetings and lines (a new spawn reuses ids). */
  forget(ref: string) {
    const id = ref.toUpperCase();
    for (const k of [...this.greeted]) if (k.startsWith(id + ">") || k.endsWith(">" + id)) this.greeted.delete(k);
    this.saidBy.delete(id); this.waiting.delete(id); this.lastSpoke.delete(id);
  }
  /** Called a couple of times a second: answer any member whose cues are due. */
  async tick() {
    if (!this.s.on) return;
    const now = this.now();
    for (const [ref, cues] of this.waiting) {
      if (this.busy.has(ref)) continue;
      const r = due(cues, this.lastSpoke.get(ref), now, this.s);
      for (const c of r.stale) this.log({ at: new Date(now).toISOString(), ref, event: "stale", cue: { kind: c.kind, text: c.text } });
      if (!r.keep.length) { this.waiting.delete(ref); continue; }
      this.waiting.set(ref, r.keep);
      if (!r.fire) continue;
      this.waiting.delete(ref);
      this.busy.add(ref);
      this.lastSpoke.set(ref, now); // the cooldown runs from the decision, so a quiet answer doesn't call again at once
      this.fire(ref, r.keep).finally(() => this.busy.delete(ref));
    }
  }
  private async fire(ref: string, cues: Cue[]) {
    const t0 = this.now();
    const onlyOverheard = cues.every((c) => c.kind === "heard_speech");
    try {
      const th = await this.d.speak(ref, cues.map((c) => c.text), this.said(ref));
      const says = th.says ? th.says.replace(/\s+/g, " ").trim().slice(0, 160) : null;
      let shown: string | undefined;
      if (says) {
        if (onlyOverheard) { this.speechChain++; this.lastChainAt = this.now(); }
        else { this.speechChain = 0; }
        const l = this.saidBy.get(ref) ?? []; l.push({ at: this.now(), text: says }); this.saidBy.set(ref, l.slice(-20));
        shown = await this.d.show(ref, says, this.s.showMs).catch((e) => `not shown: ${(e as Error).message}`);
        await Promise.resolve(this.d.onSaid?.(ref, says)).catch(() => {});
      }
      if (th.action) await Promise.resolve(this.d.onAction?.(ref, th.action)).catch(() => {});
      this.log({ at: new Date(t0).toISOString(), ref, event: "fired", cues: cues.map((c) => ({ kind: c.kind, text: c.text })), says, thought: th.thought, shown, ms: th.ms });
    } catch (e) {
      this.log({ at: new Date(t0).toISOString(), ref, event: "error", cues: cues.map((c) => ({ kind: c.kind, text: c.text })), err: (e as Error).message });
    }
  }
  status() { return { settings: this.s, waiting: Object.fromEntries([...this.waiting].map(([k, v]) => [k, v.length])), busy: [...this.busy], recent: this.recent.slice(-40) }; }
}
