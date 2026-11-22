// A local stand-in for Twitch, so the chat path can be rehearsed without an account or network:
//   ws   /mock/twitch/ws                          EventSub WebSocket (welcome, keepalive,
//                                                 notification, session_reconnect, revocation)
//   POST /mock/twitch/helix/eventsub/subscriptions Create EventSub Subscription (202)
//   POST /mock/twitch/helix/chat/messages          Send Chat Message, with Twitch's 20 / 30 s
//                                                 limit for a non-mod sender (429 over it)
// plus fault switches (reconnect, drop, silence, revoke) and a crowd simulator that types the
// way real chat does (bursts, repeats, typos, small talk). Copied from cp2077-live/tower
// (2026-11-22); the crowd now enlists with !<stat> instead of !join.
// Hand-rolled WebSocket (RFC 6455 text frames only) because Tower has no runtime dependencies.

import type * as http from "node:http";
import type { Duplex } from "node:stream";
import { createHash, randomUUID } from "node:crypto";
import type { ChatMessage } from "./chat.ts";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
export const MOCK_BROADCASTER = "100000001";
export const MOCK_BOT = "100000002";

interface Session { id: string; sock: Duplex; subs: Set<string>; lastSent: number; alive: boolean; buf: Buffer }

function frame(text: string, opcode = 0x1): Buffer {
  const body = Buffer.from(text, "utf8");
  const n = body.length;
  const head = n < 126 ? Buffer.from([0x80 | opcode, n]) : n < 65536 ? Buffer.from([0x80 | opcode, 126, n >> 8, n & 255]) : (() => {
    const h = Buffer.alloc(10);
    h[0] = 0x80 | opcode; h[1] = 127; h.writeBigUInt64BE(BigInt(n), 2);
    return h;
  })();
  return Buffer.concat([head, body]);
}

export class MockTwitch {
  sessions = new Map<string, Session>();
  keepaliveSecs = 10;
  silentUntil = 0;
  sent: { at: number; text: string; ok: boolean }[] = [];
  rateHits = 0;
  stats = { welcomes: 0, notifications: 0, subscribes: 0, badSubscribes: 0 };
  private sendTimes: number[] = [];
  private ticker: ReturnType<typeof setInterval>;
  sim: CrowdSim;

  prefix: string;
  constructor(prefix = "/mock/twitch") {
    this.prefix = prefix;
    this.ticker = setInterval(() => this.keepalives(), 1000);
    this.sim = new CrowdSim(this);
  }
  close() {
    clearInterval(this.ticker);
    this.sim.stop();
    for (const s of this.sessions.values()) s.sock.destroy();
  }

  // ---- WebSocket ----
  handleUpgrade(req: http.IncomingMessage, sock: Duplex): boolean {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname !== this.prefix + "/ws") return false;
    const key = String(req.headers["sec-websocket-key"] ?? "");
    const accept = createHash("sha1").update(key + WS_GUID).digest("base64");
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    // a reconnect URL names the session it continues: subscriptions carry over
    const from = url.searchParams.get("from");
    const prev = from ? this.sessions.get(from) : undefined;
    const s: Session = { id: randomUUID(), sock, subs: new Set(prev?.subs ?? []), lastSent: 0, alive: true, buf: Buffer.alloc(0) };
    this.sessions.set(s.id, s);
    sock.on("data", (d: Buffer) => this.onData(s, d));
    sock.on("close", () => { s.alive = false; this.sessions.delete(s.id); });
    sock.on("error", () => { s.alive = false; });
    this.emit(s, "session_welcome", { session: { id: s.id, status: "connected", keepalive_timeout_seconds: this.keepaliveSecs, reconnect_url: null, connected_at: new Date().toISOString() } });
    this.stats.welcomes++;
    if (prev) setTimeout(() => this.hangUp(prev, 4004), 500); // Twitch retires the old socket
    return true;
  }
  private onData(s: Session, d: Buffer) {
    s.buf = Buffer.concat([s.buf, d]);
    while (s.buf.length >= 2) {
      const op = s.buf[0] & 0x0f;
      let len = s.buf[1] & 0x7f, off = 2;
      if (len === 126) { if (s.buf.length < 4) return; len = s.buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (s.buf.length < 10) return; len = Number(s.buf.readBigUInt64BE(2)); off = 10; }
      const masked = (s.buf[1] & 0x80) !== 0;
      const total = off + (masked ? 4 : 0) + len;
      if (s.buf.length < total) return;
      s.buf = s.buf.subarray(total);
      if (op === 0x8) return this.hangUp(s, 1000); // client close
      // 0x9 ping from a client is not part of EventSub; 0xA pong answers our pings: ignore both
    }
  }
  private hangUp(s: Session, code: number) {
    if (!s.alive) return;
    s.alive = false;
    try { s.sock.write(Buffer.concat([Buffer.from([0x88, 2]), Buffer.from([code >> 8, code & 255])])); } catch { /* gone */ }
    s.sock.end();
    this.sessions.delete(s.id);
  }
  private emit(s: Session, type: string, payload: unknown, subType?: string) {
    if (!s.alive) return;
    const metadata: Record<string, unknown> = { message_id: randomUUID(), message_type: type, message_timestamp: new Date().toISOString() };
    if (subType) { metadata.subscription_type = subType; metadata.subscription_version = "1"; }
    s.sock.write(frame(JSON.stringify({ metadata, payload })));
    s.lastSent = Date.now();
  }
  private keepalives() {
    if (Date.now() < this.silentUntil) return;
    for (const s of this.sessions.values()) if (Date.now() - s.lastSent >= this.keepaliveSecs * 1000 - 500) this.emit(s, "session_keepalive", {});
  }

  /** Deliver one chat line to every session subscribed to the broadcaster's chat. */
  chat(user: { id: string; login: string; name: string }, text: string, dupe = false): number {
    const event: ChatMessage = {
      message_id: randomUUID(), broadcaster_user_id: MOCK_BROADCASTER,
      chatter_user_id: user.id, chatter_user_login: user.login, chatter_user_name: user.name,
      message: { text }, badges: [],
    };
    let n = 0;
    if (Date.now() < this.silentUntil) return 0;
    for (const s of this.sessions.values()) {
      if (!s.subs.has("channel.chat.message")) continue;
      const payload = { subscription: { id: "mock-sub", type: "channel.chat.message", version: "1", status: "enabled" }, event };
      const metadata = { message_id: "n-" + event.message_id, message_type: "notification", message_timestamp: new Date().toISOString(), subscription_type: "channel.chat.message", subscription_version: "1" };
      const f = frame(JSON.stringify({ metadata, payload }));
      s.sock.write(f);
      if (dupe) s.sock.write(f); // at-least-once delivery: the client must dedupe
      s.lastSent = Date.now();
      n++;
    }
    this.stats.notifications += n;
    return n;
  }

  // ---- faults ----
  fault(op: string, ms = 0): string {
    const list = [...this.sessions.values()];
    if (op === "reconnect") {
      for (const s of list) this.emit(s, "session_reconnect", { session: { id: s.id, status: "reconnecting", keepalive_timeout_seconds: null, reconnect_url: `${this.originFor()}${this.prefix}/ws?from=${s.id}` } });
      return `asked ${list.length} session(s) to move`;
    }
    if (op === "drop") { for (const s of list) s.sock.destroy(); return `dropped ${list.length} socket(s) without a close frame`; }
    if (op === "silence") { this.silentUntil = Date.now() + (ms || 25_000); return `silent for ${(ms || 25_000) / 1000} s (no keepalives)`; }
    if (op === "revoke") {
      for (const s of list) { s.subs.clear(); this.emit(s, "revocation", { subscription: { id: "mock-sub", status: "user_removed", type: "channel.chat.message", version: "1" } }); }
      return `revoked on ${list.length} session(s)`;
    }
    return "unknown fault: reconnect | drop | silence | revoke";
  }
  origin = "http://127.0.0.1:7077";
  private originFor() { return this.origin.replace(/^http/, "ws"); }

  // ---- Helix ----
  /** Returns null when the path is not ours. */
  helix(method: string, path: string, body: any): { status: number; body: unknown } | null {
    if (!path.startsWith(this.prefix + "/helix/")) return null;
    const p = path.slice((this.prefix + "/helix").length);
    if (method === "POST" && p === "/eventsub/subscriptions") {
      const s = this.sessions.get(String(body?.transport?.session_id ?? ""));
      const c = body?.condition ?? {};
      if (body?.type !== "channel.chat.message" || body?.version !== "1" || !s || c.broadcaster_user_id !== MOCK_BROADCASTER || !c.user_id) {
        this.stats.badSubscribes++;
        return { status: 400, body: { error: "Bad Request", status: 400, message: "invalid subscription (type, version, condition or session)" } };
      }
      s.subs.add("channel.chat.message");
      this.stats.subscribes++;
      return { status: 202, body: { data: [{ id: "mock-sub", status: "enabled", type: body.type, version: "1", condition: c, transport: body.transport, cost: 0 }], total: 1, total_cost: 0, max_total_cost: 10 } };
    }
    if (method === "POST" && p === "/chat/messages") {
      const text = String(body?.message ?? "");
      if (body?.broadcaster_id !== MOCK_BROADCASTER || !body?.sender_id || !text || text.length > 500) {
        return { status: 400, body: { error: "Bad Request", status: 400, message: "broadcaster_id, sender_id and a 1-500 char message are required" } };
      }
      const t = Date.now();
      this.sendTimes = this.sendTimes.filter((x) => t - x < 30_000);
      if (this.sendTimes.length >= 20) {
        this.rateHits++;
        this.sent.push({ at: t, text, ok: false });
        return { status: 429, body: { error: "Too Many Requests", status: 429, message: "rate limit (20 / 30 s non-mod)" } };
      }
      this.sendTimes.push(t);
      this.sent.push({ at: t, text, ok: true });
      if (this.sent.length > 300) this.sent.splice(0, this.sent.length - 300);
      return { status: 200, body: { data: [{ message_id: randomUUID(), is_sent: true }] } };
    }
    return { status: 404, body: { error: "Not Found", status: 404, message: "mock covers eventsub/subscriptions and chat/messages" } };
  }

  summary() {
    return {
      sessions: [...this.sessions.values()].map((s) => ({ id: s.id.slice(0, 8), subs: [...s.subs] })),
      keepaliveSecs: this.keepaliveSecs, silent: Date.now() < this.silentUntil,
      stats: this.stats, botSent: this.sent.filter((x) => x.ok).length, rateHits: this.rateHits,
      lastBot: this.sent.slice(-12).map((x) => (x.ok ? "" : "[429] ") + x.text),
      sim: this.sim.summary(),
    };
  }
}

// ---- simulated crowd ---------------------------------------------------------------------------
const FIRST = ["mojave", "vault", "pipboy", "nuka", "rad", "goodsprings", "primm", "novac", "dino", "lucky", "cazador", "deathclaw", "gecko", "brahmin", "sunset", "boomer", "khan", "ranger", "courier", "atomic"];
const LAST = ["fox", "_cat", "ghost", "kid", "76", "_nv", "rat", "wolf", "byte", "x", "dweller", "runner", "jack", "queen", "lord", "_21", "2281", "drifter", "monk", "hound"];
const STAT_WORDS = ["strength", "perception", "endurance", "charisma", "intelligence", "agility", "luck"];
const STAT_SHORT = ["str", "per", "end", "cha", "int", "agi", "lck"];

export interface SimUser { id: string; login: string; name: string }

export class CrowdSim {
  users: SimUser[] = [];
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private steadyTimer: ReturnType<typeof setInterval> | null = null;
  sentLines = 0;
  scenario = "idle";
  private tw: MockTwitch;
  constructor(tw: MockTwitch) {
    this.tw = tw;
  }

  user(i: number): SimUser {
    while (this.users.length <= i) {
      const n = this.users.length;
      const base = FIRST[n % FIRST.length] + LAST[Math.floor(n / FIRST.length) % LAST.length];
      const login = (base + (n >= 400 ? n : "")).toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 25);
      // a few display names Twitch allows but our nameplate font may not: CJK and mixed case
      const name = n % 37 === 5 ? "ネオン" + n : n % 11 === 3 ? login.toUpperCase() : login.replace(/^./, (c) => c.toUpperCase());
      this.users.push({ id: String(200000000 + n), login, name });
    }
    return this.users[i];
  }
  private later(ms: number, f: () => void) {
    const t = setTimeout(() => { this.timers.delete(t); f(); }, ms);
    this.timers.add(t);
  }
  say(u: SimUser, text: string, dupe = false) {
    this.sentLines++;
    this.tw.chat(u, text, dupe);
  }
  stop() {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
    if (this.steadyTimer) clearInterval(this.steadyTimer);
    this.steadyTimer = null;
    this.scenario = "idle";
  }
  /** An enlist line the way chat types it: long and short forms, odd case. */
  private joinLine(r: number): string {
    const k = Math.floor(r * 997) % 7;
    if (r < 0.45) return "!" + STAT_SHORT[k];
    if (r < 0.9) return "!" + STAT_WORDS[k];
    return "!" + STAT_WORDS[k].toUpperCase();
  }

  /** n different viewers enlist within secs. */
  burst(n: number, secs: number, from = 0) {
    this.scenario = `burst ${n}/${secs}s`;
    for (let i = 0; i < n; i++) this.later(Math.random() * secs * 1000, () => this.say(this.user(from + i), this.joinLine(Math.random())));
    return `${n} enlists over ${secs} s (viewers ${from}..${from + n - 1})`;
  }
  /** The awkward stuff real chat does, each line labelled with what it tests. */
  chaos(from = 300): string[] {
    this.scenario = "chaos";
    const u = (k: number) => this.user(from + k);
    const lines: [SimUser, string, string, boolean?][] = [
      [u(0), "!strength", "plain enlist"],
      [u(0), "!strength", "same viewer again inside the spam guard: ignored"],
      [u(1), "!stregnth", "typo'd command: ordinary chat (presence only)"],
      [u(2), "!STR", "short form, caps"],
      [u(3), "!luck please", "extra words ignored"],
      [u(4), "!   agility", "space after the bang: not a command"],
      [u(5), "gg that was sick", "ordinary chat: presence only"],
      [u(6), "!vault", "how-to line"],
      [u(7), "!help", "second how-to inside cooldown: no repeat"],
      [u(0), "!int", "has a dweller already: shows the card, no re-roll"],
      [u(8), "!cha", "delivered twice by the transport: deduped", true],
      [this.user(5 + 37 * 3), "!per", "non-ASCII display name: nameplate uses login"],
      [u(9), "!" + "x".repeat(400), "long junk"],
    ];
    // 200 ms apart, but the same viewer never faster than Tower's 1.5 s per-viewer spam guard
    const last = new Map<string, number>();
    let t = 0;
    for (const [user, text, , dupe] of lines) {
      t = Math.max(t + 200, (last.get(user.id) ?? -1e9) + 1800);
      last.set(user.id, t);
      this.later(t, () => this.say(user, text, dupe));
    }
    return lines.map(([user, text, why]) => `${user.login}: ${text}  -> ${why}`);
  }
  /** Background crowd: about perMin lines a minute (some enlists, mostly small talk) from a pool of poolSize viewers, forever. */
  steady(perMin: number, poolSize = 60, from = 500) {
    if (this.steadyTimer) clearInterval(this.steadyTimer);
    this.scenario = `steady ${perMin}/min pool ${poolSize}`;
    const every = Math.max(200, 60_000 / Math.max(1, perMin));
    this.steadyTimer = setInterval(() => {
      const u = this.user(from + Math.floor(Math.random() * poolSize));
      const r = Math.random();
      this.say(u, r < 0.04 ? "!vault" : r < 0.45 ? ["lol", "gg", "that deathclaw tho", "go go go", "o7"][Math.floor(r * 50) % 5] : this.joinLine(Math.random()));
    }, every);
    return `steady crowd: one line every ${Math.round(every)} ms from ${poolSize} viewers`;
  }
  summary() {
    return { scenario: this.scenario, users: this.users.length, lines: this.sentLines, pending: this.timers.size };
  }
}
