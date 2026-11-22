// Chat hub: wires the chat transports (eventsub.ts against real Twitch or the local mock in
// mock-twitch.ts, youtube.ts) to the desk (desk.ts), and owns the bot's two outboxes.
// Copied from cp2077-live/tower (2026-11-22): transport, auth, mode and outbox code unchanged;
// the CP2077 join queue is gone (every line goes to onLine; the desk handles !<stat>).

import * as fs from "node:fs";
import * as path from "node:path";
import { Outbox, type ChatMessage } from "./chat.ts";
import { EventSubClient, validateToken, type TwitchConfig } from "./eventsub.ts";
import { TwitchAuth } from "./twitchauth.ts";
import { MockTwitch, MOCK_BOT, MOCK_BROADCASTER } from "./mock-twitch.ts";
import { YouTubeLink, GOOGLE, YT_MAX_LEN, type YtEndpoints } from "./youtube.ts";

export type ChatMode = "off" | "mock" | "twitch";

interface HubDeps {
  dataDir: string;
  port: number;
  onLine: (m: ChatMessage) => void; // every chat line, Twitch or YouTube (the desk)
  alert: (level: "info" | "warn" | "error", text: string) => void;
  feed: (e: Record<string, unknown>) => void;
  ytEndpoints?: YtEndpoints; // tests point YouTube at a local mock
}

export class ChatHub {
  mode: ChatMode = "off";
  outbox: Outbox;
  /** YouTube's own reply queue: 200-char lines, and every reply costs quota, so few and batched. */
  ytOutbox: Outbox;
  yt: YouTubeLink;
  mock: MockTwitch | null = null;
  client: EventSubClient | null = null;
  stats = { lines: 0 };
  lastError = "";
  private flushTimer: ReturnType<typeof setInterval>;
  private ytFlushTimer: ReturnType<typeof setInterval>;
  private file: string;

  private d: HubDeps;
  auth: TwitchAuth;
  constructor(d: HubDeps) {
    this.d = d;
    this.auth = new TwitchAuth(d.dataDir, (lvl, t) => { this.d.feed({ ev: "chat.auth", level: lvl, text: t }); if (lvl !== "info") d.alert("warn", t); else d.alert("info", t); });
    this.file = path.join(d.dataDir, "chat.json");
    this.outbox = new Outbox((t) => this.say(t));
    this.flushTimer = setInterval(() => void this.outbox.flush(), this.outbox.opts.flushMs);
    this.ytOutbox = new Outbox((t) => this.ytSay(t), { maxPer30: 2, flushMs: 5000, maxLen: YT_MAX_LEN, maxAgeMs: 40_000 });
    this.ytFlushTimer = setInterval(() => void this.ytOutbox.flush(), this.ytOutbox.opts.flushMs);
    this.yt = new YouTubeLink(d.dataDir, (m) => { this.yt.noteCommand(); this.onChat(m); }, (lvl, t) => { if (lvl !== "info") this.lastError = t; this.d.feed({ ev: "chat.youtube", level: lvl, text: t }); if (lvl === "error") d.alert("warn", t); else if (lvl === "info") d.alert("info", t); }, d.ytEndpoints ?? GOOGLE);
    let saved: ChatMode = "off", ytOn = false;
    try { const j = JSON.parse(fs.readFileSync(this.file, "utf8")); saved = j.mode ?? "off"; ytOn = !!j.youtube; } catch { /* first run */ }
    if (ytOn) this.yt.start();
    void this.setMode(saved).catch((e) => d.alert("warn", "chat: " + String(e)));
  }

  // ---- mode ----
  /** Live Twitch settings from the Connect flow (twitchauth.ts); the token is read fresh on every call. */
  twitchConfig(): TwitchConfig | null {
    const a = this.auth;
    if (!a.ready()) return null;
    const d = a.data!;
    return {
      wsUrl: "wss://eventsub.wss.twitch.tv/ws", helixBase: "https://api.twitch.tv/helix",
      clientId: d.clientId, broadcasterId: d.broadcasterId, botId: d.botId,
      get token() { return a.data?.token ?? ""; },
      refresh: () => a.refresh(),
    };
  }

  async setMode(mode: ChatMode): Promise<string> {
    if (!["off", "mock", "twitch"].includes(mode)) throw new Error("mode is off | mock | twitch");
    let cfg: TwitchConfig | null = null;
    if (mode === "twitch") {
      cfg = this.twitchConfig();
      if (!cfg) throw new Error("connect the bot first (Queue tab → Twitch: Client ID, channel, Connect)");
      let v = await validateToken(cfg.token);
      if (!v.ok && (await this.auth.refresh())) v = await validateToken(cfg.token);
      if (!v.ok) throw new Error("twitch token rejected: " + v.error);
      const need = ["user:read:chat", "user:write:chat"];
      const missing = need.filter((s) => !v.scopes?.includes(s));
      if (missing.length) throw new Error("token lacks scopes: " + missing.join(", "));
      if (v.user_id !== cfg.botId) throw new Error(`token belongs to ${v.login} (${v.user_id}), not botId ${cfg.botId}`);
    }
    this.client?.stop();
    this.client = null;
    if (mode !== "mock") { this.mock?.close(); this.mock = null; }
    if (mode === "mock") {
      this.mock ??= new MockTwitch();
      this.mock.origin = `http://127.0.0.1:${this.d.port}`;
      cfg = { wsUrl: `ws://127.0.0.1:${this.d.port}/mock/twitch/ws`, helixBase: `http://127.0.0.1:${this.d.port}/mock/twitch/helix`, clientId: "mock", token: "mock", broadcasterId: MOCK_BROADCASTER, botId: MOCK_BOT };
    }
    this.mode = mode;
    if (cfg) {
      this.client = new EventSubClient(cfg, (m) => this.onChat(m), (lvl, t) => { if (lvl !== "info") this.lastError = t; this.d.feed({ ev: "chat.link", level: lvl, text: t }); if (lvl === "error") this.d.alert("warn", t); });
      this.client.start();
    }
    this.persist();
    return `chat ${mode}`;
  }
  private persist() {
    fs.mkdirSync(this.d.dataDir, { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify({ mode: this.mode, youtube: this.yt.enabled }, null, 1));
  }
  /** YouTube chat on or off, independent of the Twitch mode. */
  setYouTube(on: boolean): string {
    if (on && !this.yt.signedIn()) throw new Error("connect YouTube first (Queue tab → YouTube: Client ID, secret, Connect)");
    if (on) this.yt.start(); else this.yt.stop();
    this.persist();
    return `youtube ${on ? "on" : "off"}`;
  }
  private twitchOn() { return this.mode !== "off"; }
  /** Is anyone listening at all (Twitch or YouTube)? */
  active() { return this.twitchOn() || this.yt.enabled; }
  private outFor(p: "yt" | undefined) { return p === "yt" ? this.ytOutbox : this.outbox; }

  private async ytSay(text: string): Promise<boolean> {
    this.d.feed({ ev: "chat.bot", text, platform: "yt" });
    return this.yt.say(text);
  }
  private async say(text: string): Promise<boolean> {
    this.d.feed({ ev: "chat.bot", text });
    if (!this.client) return true; // off: the overlay is the only voice
    return this.client.say(text);
  }

  // ---- incoming ----
  onChat(m: ChatMessage) {
    this.stats.lines++;
    this.d.onLine(m);
  }

  // ---- outgoing ----
  /** Queue a piece on Twitch (platform undefined) or YouTube; dropped when that chat is off. */
  sayTo(platform: "yt" | undefined, group: string, piece: string, key?: string, urgent = false) {
    if (platform === "yt" ? !this.yt.enabled : !this.twitchOn()) return;
    this.outFor(platform).add(group, piece, key, urgent);
  }
  /** One line to every chat that is on. */
  announce(text: string) {
    if (this.twitchOn()) this.outbox.add("_news", text, text, true);
    if (this.yt.enabled) this.ytOutbox.add("_news", text, text, true);
  }

  // ---- views ----
  summary(full = false) {
    return {
      mode: this.mode,
      twitch: this.auth.status(),
      youtube: this.yt.view(),
      ytBot: { sent: this.ytOutbox.sent, dropped: this.ytOutbox.dropped, backlog: this.ytOutbox.backlog() },
      link: this.client ? { status: this.client.status, ...this.client.stats, error: this.client.lastError } : null,
      stats: this.stats,
      bot: { sent: this.outbox.sent, dropped: this.outbox.dropped, backlog: this.outbox.backlog(), budgetLeft: this.outbox.budgetLeft() },
      error: this.lastError,
      mock: full && this.mock ? this.mock.summary() : undefined,
    };
  }
  close() {
    this.auth.close();
    clearInterval(this.flushTimer);
    clearInterval(this.ytFlushTimer);
    this.yt.close();
    this.client?.stop();
    this.mock?.close();
  }
}
