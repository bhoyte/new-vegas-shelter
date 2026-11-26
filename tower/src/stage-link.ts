// StageLink: Tower side of the VaultStage file bridge (wiki/stage-protocol.md v3, same envelope
// as cp2077-live v2). Appends commands to vault_cmd.jsonl, tails vault_events.jsonl, matches acks
// to commands, and watches the heartbeat. No dependencies beyond Node's standard library.
// Copied from cp2077-live/tower (2026-11-22); changes: FNV folder and file names, and a missing
// plugin folder is "stage not installed" (no throw, nothing written) instead of a fatal error.

import { EventEmitter } from "node:events";
import { randomBytes } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";

export const DEFAULT_MOD_DIR =
  "C:\\Program Files (x86)\\Steam\\steamapps\\common\\Fallout New Vegas\\Data\\NVSE\\Plugins\\VaultStage";

const ROTATE_BYTES = 1_000_000;

export interface StageEvent {
  ev: string;
  n: number;
  boot: string;
  t: number;
  ts: number;
  [key: string]: unknown;
}

export interface Ack {
  ev: "ack";
  seq: number;
  sid: string;
  cmd: string;
  ok: boolean;
  err?: string;
  data?: Record<string, unknown>;
}

export interface SendOptions {
  timeoutMs?: number;
  expectState?: string;
  ttlSec?: number;
}

export class StageError extends Error {}

export class StageLink extends EventEmitter {
  readonly modDir: string;
  readonly cmdPath: string;
  readonly evtPath: string;
  readonly catalogPath: string;
  readonly sid = randomBytes(4).toString("hex");

  private seq = 0;
  private evtOffset = 0;
  private partial = "";
  private boot: string | null = null;
  private lastN = 0;
  private pending = new Map<number, (a: Ack) => void>();
  private pollTimer: NodeJS.Timeout | null = null;
  private lastHbAt = 0;
  private lost = true;
  private stalled = false;
  private bye: string | null = null; // the stage said stage.bye (a normal quit) before going silent
  lastHb: StageEvent | null = null;
  /**
   * Heartbeats carrying stalled_ms come from the plugin's IO thread while the game's main loop is silent
   * (a loading screen, or a hang). They keep the stage alive; past this limit the stage is "stalled"
   * (stage.stalled), which is a hang, not a load. S-01 measured a 4.5 s save load.
   */
  stallLimitMs = 20_000;

  constructor(modDir: string = DEFAULT_MOD_DIR) {
    super();
    this.modDir = modDir;
    this.cmdPath = path.join(modDir, "vault_cmd.jsonl");
    this.evtPath = path.join(modDir, "vault_events.jsonl");
    this.catalogPath = path.join(modDir, "vault_catalog.json");
  }

  /** Start tailing. By default only events written from now on are delivered. */
  start(opts: { fromStart?: boolean; pollMs?: number } = {}): void {
    // The plugin folder appears when VaultStage is installed (S-00/S-01). Until then the stage is
    // simply lost; Tower never creates folders in the game install.
    if (fs.existsSync(this.modDir)) this.rotateCommandsIfLarge();
    if (!opts.fromStart && fs.existsSync(this.evtPath)) {
      this.evtOffset = fs.statSync(this.evtPath).size;
    }
    const pollMs = opts.pollMs ?? 100;
    this.pollTimer = setInterval(() => this.poll(), pollMs);
  }

  stop(): void {
    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = null;
    for (const [, resolve] of this.pending) {
      resolve({ ev: "ack", seq: -1, sid: this.sid, cmd: "?", ok: false, err: "link stopped" });
    }
    this.pending.clear();
  }

  /** Append one command; resolves with the stage's ack (or a synthetic timeout ack). */
  send(cmd: string, args: Record<string, unknown> = {}, opts: SendOptions = {}): Promise<Ack> {
    const seq = ++this.seq;
    const line: Record<string, unknown> = {
      sid: this.sid,
      seq,
      cmd,
      args,
      expires: Math.floor(Date.now() / 1000) + (opts.ttlSec ?? 10),
    };
    if (opts.expectState) line.expect_state = opts.expectState;
    if (!fs.existsSync(this.modDir)) {
      return Promise.resolve({ ev: "ack", seq, sid: this.sid, cmd, ok: false, err: `stage not installed: ${this.modDir} does not exist` });
    }
    fs.appendFileSync(this.cmdPath, JSON.stringify(line) + "\n", "utf8");
    this.emit("sent", line);

    return new Promise<Ack>((resolve) => {
      const timeout = setTimeout(() => {
        this.pending.delete(seq);
        resolve({ ev: "ack", seq, sid: this.sid, cmd, ok: false, err: "timeout: no ack (is the game running with VaultStage loaded?)" });
      }, opts.timeoutMs ?? 5000);
      this.pending.set(seq, (a) => {
        clearTimeout(timeout);
        resolve(a);
      });
    });
  }

  /** Same as send() but throws on a failed ack. */
  async must(cmd: string, args: Record<string, unknown> = {}, opts: SendOptions = {}): Promise<Ack> {
    const a = await this.send(cmd, args, opts);
    if (!a.ok) throw new StageError(`${cmd} failed: ${a.err ?? "unknown error"}`);
    return a;
  }

  /** Resolve on the next event that matches. */
  waitFor(ev: string, pred: (e: StageEvent) => boolean = () => true, timeoutMs = 30_000): Promise<StageEvent> {
    return new Promise((resolve, reject) => {
      const onEv = (e: StageEvent) => {
        if (pred(e)) {
          cleanup();
          resolve(e);
        }
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new StageError(`timed out after ${Math.round(timeoutMs / 1000)}s waiting for ${ev}`));
      }, timeoutMs);
      const cleanup = () => {
        clearTimeout(timer);
        this.off(ev, onEv);
      };
      this.on(ev, onEv);
    });
  }

  readCatalog(): any | null {
    try {
      return JSON.parse(fs.readFileSync(this.catalogPath, "utf8"));
    } catch {
      return null;
    }
  }

  get installed(): boolean {
    return fs.existsSync(this.modDir);
  }

  get stageStalled(): boolean {
    return this.stalled;
  }

  get stageAlive(): boolean {
    return !this.lost;
  }

  // ---------------------------------------------------------------------------

  private rotateCommandsIfLarge(): void {
    try {
      if (fs.existsSync(this.cmdPath) && fs.statSync(this.cmdPath).size > ROTATE_BYTES) {
        fs.renameSync(this.cmdPath, this.cmdPath + ".old");
      }
    } catch (err) {
      this.emit("warn", `could not rotate ${this.cmdPath}: ${String(err)}`);
    }
  }

  private poll(): void {
    this.readEvents();
    const now = Date.now();
    if (!this.lost && now - this.lastHbAt > 3000) {
      this.lost = true;
      this.emit("stage.lost", { sinceMs: now - this.lastHbAt, bye: this.bye });
    }
  }

  private readEvents(): void {
    let size: number;
    try {
      size = fs.statSync(this.evtPath).size;
    } catch {
      return; // game not started yet
    }
    if (size < this.evtOffset) {
      // Game restarted and recreated the file.
      this.evtOffset = 0;
      this.partial = "";
    }
    if (size === this.evtOffset) return;

    const fd = fs.openSync(this.evtPath, "r");
    const buf = Buffer.alloc(size - this.evtOffset);
    fs.readSync(fd, buf, 0, buf.length, this.evtOffset);
    fs.closeSync(fd);
    this.evtOffset = size;

    const text = this.partial + buf.toString("utf8");
    const lines = text.split("\n");
    this.partial = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      let e: StageEvent;
      try {
        e = JSON.parse(line);
      } catch {
        // Read from a stale offset after a restart: start over from the top of the new file.
        this.evtOffset = 0;
        this.partial = "";
        return;
      }
      this.dispatch(e);
    }
  }

  private dispatch(e: StageEvent): void {
    if (e.boot !== this.boot) {
      if (this.boot !== null) this.emit("stage.restarted", { from: this.boot, to: e.boot });
      this.boot = e.boot;
      this.lastN = 0;
    }
    if (e.n <= this.lastN) return; // duplicate after a re-read
    this.lastN = e.n;

    if (e.ev === "stage.bye") this.bye = String(e.why ?? "exit");
    if (e.ev === "hb") {
      this.bye = null;
      const stalledMs = Number(e.stalled_ms ?? 0);
      if (stalledMs >= this.stallLimitMs && !this.stalled) {
        this.stalled = true;
        this.emit("stage.stalled", { stalledMs, state: e.state });
      } else if (!stalledMs && this.stalled) {
        this.stalled = false;
        this.emit("stage.unstalled", e);
      }
      this.lastHb = e;
      this.lastHbAt = Date.now();
      if (this.lost) {
        this.lost = false;
        this.emit("stage.found", e);
      }
    }
    if (e.ev === "ack") {
      const a = e as unknown as Ack;
      if (a.sid === this.sid) {
        const resolve = this.pending.get(a.seq);
        if (resolve) {
          this.pending.delete(a.seq);
          resolve(a);
        }
      }
    }
    this.emit("event", e);
    this.emit(e.ev, e);
  }
}
