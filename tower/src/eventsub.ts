// Twitch transport: EventSub over WebSocket for reading chat, Helix for sending.
// The same code talks to real Twitch and to Tower's local mock (mock-twitch.ts); only the
// URLs differ. Protocol per dev.twitch.tv/docs/eventsub/handling-websocket-events:
//   session_welcome   -> subscribe channel.chat.message (within 10 s) on that session
//   session_keepalive -> nothing; any message resets the keepalive watchdog
//   notification      -> chat message (deduped by message_id: delivery is at-least-once)
//   session_reconnect -> open reconnect_url, keep the old socket until the new one says welcome;
//                        subscriptions carry over, so no re-subscribe
//   revocation        -> the subscription is gone (token lost a scope, bot banned, ...)
// A socket that closes or goes quiet past keepalive_timeout is reconnected fresh (new session,
// subscribe again) with backoff. Chat sent while disconnected is lost; Twitch does not replay.

import type { ChatMessage } from "./chat.ts";

export interface TwitchConfig {
  wsUrl: string; // wss://eventsub.wss.twitch.tv/ws or the mock
  helixBase: string; // https://api.twitch.tv/helix or the mock
  clientId: string;
  token: string; // bot user access token: user:read:chat user:write:chat user:bot
  broadcasterId: string;
  botId: string;
  refresh?: () => Promise<boolean>; // a fresh access token after a 401 (real Twitch only)
}

export type LinkStatus = "stopped" | "connecting" | "subscribing" | "live" | "backoff";

export class EventSubClient {
  status: LinkStatus = "stopped";
  sessionId: string | null = null;
  stats = { connects: 0, reconnects: 0, drops: 0, notifications: 0, dupes: 0, revocations: 0, subscribeFails: 0, lastMsgAt: 0 };
  lastError = "";
  private ws: WebSocket | null = null;
  private keepaliveMs = 10_000;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private backoffMs = 1000;
  private seen = new Map<string, number>(); // message_id -> time, last few minutes
  private running = false;

  private cfg: TwitchConfig;
  private onChat: (m: ChatMessage) => void;
  private log: (level: "info" | "warn" | "error", text: string) => void;
  constructor(cfg: TwitchConfig, onChat: (m: ChatMessage) => void, log: (level: "info" | "warn" | "error", text: string) => void) {
    this.cfg = cfg;
    this.onChat = onChat;
    this.log = log;
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.connect(this.cfg.wsUrl, false);
    this.watchdog = setInterval(() => this.checkAlive(), 1000);
  }
  stop() {
    this.running = false;
    if (this.watchdog) clearInterval(this.watchdog);
    if (this.retry) clearTimeout(this.retry);
    this.watchdog = this.retry = null;
    const ws = this.ws;
    this.ws = null;
    try { ws?.close(1000); } catch { /* already closed */ }
    this.status = "stopped";
    this.sessionId = null;
  }

  private connect(url: string, isReconnect: boolean) {
    if (!this.running) return;
    if (!isReconnect) this.status = "connecting";
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch (e) {
      this.lastError = String(e);
      return this.scheduleFresh();
    }
    const old = this.ws;
    if (!isReconnect) this.ws = ws;
    ws.onmessage = (ev) => {
      if (!this.running) return;
      let msg: any;
      try { msg = JSON.parse(String(ev.data)); } catch { return; }
      const type = msg?.metadata?.message_type;
      if (ws === this.ws) this.stats.lastMsgAt = Date.now();
      if (type === "session_welcome") {
        const s = msg.payload?.session ?? {};
        this.keepaliveMs = Math.max(2, Number(s.keepalive_timeout_seconds ?? 10)) * 1000;
        this.stats.lastMsgAt = Date.now();
        this.stats.connects++;
        this.backoffMs = 1000;
        if (isReconnect) {
          // swap: the new socket owns the session (same subscriptions); retire the old one
          this.ws = ws;
          this.sessionId = s.id;
          this.stats.reconnects++;
          try { old?.close(1000); } catch { /* gone */ }
          this.status = "live";
          this.log("info", "chat link moved to new socket (session_reconnect)");
        } else {
          this.sessionId = s.id;
          void this.subscribe(ws, s.id);
        }
      } else if (type === "session_reconnect") {
        const u = msg.payload?.session?.reconnect_url;
        if (u) this.connect(u, true);
      } else if (type === "notification") {
        if (msg.metadata?.subscription_type !== "channel.chat.message") return;
        const id = String(msg.metadata?.message_id ?? msg.payload?.event?.message_id ?? "");
        if (id && this.seen.has(id)) { this.stats.dupes++; return; }
        if (id) this.seen.set(id, Date.now());
        if (this.seen.size > 2000) for (const k of this.seen.keys()) { if (this.seen.size <= 1500) break; this.seen.delete(k); }
        this.stats.notifications++;
        this.onChat(msg.payload.event as ChatMessage);
      } else if (type === "revocation") {
        this.stats.revocations++;
        this.log("error", `chat subscription revoked: ${msg.payload?.subscription?.status ?? "?"}`);
      }
    };
    ws.onclose = (ev) => {
      if (ws !== this.ws || !this.running) return; // a retired socket, or we are stopping
      this.stats.drops++;
      this.lastError = `socket closed ${ev.code}${ev.reason ? " " + ev.reason : ""}`;
      this.log("warn", "chat link dropped: " + this.lastError);
      this.scheduleFresh();
    };
    ws.onerror = () => { /* onclose follows */ };
  }

  private async subscribe(ws: WebSocket, sessionId: string) {
    this.status = "subscribing";
    try {
      const r = await fetch(this.cfg.helixBase + "/eventsub/subscriptions", {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify({
          type: "channel.chat.message",
          version: "1",
          condition: { broadcaster_user_id: this.cfg.broadcasterId, user_id: this.cfg.botId },
          transport: { method: "websocket", session_id: sessionId },
        }),
      });
      if (r.status === 401 && this.cfg.refresh) await this.cfg.refresh();
      if (r.status !== 202 && r.status !== 200) throw new Error(`subscribe ${r.status}: ${(await r.text()).slice(0, 200)}`);
      if (ws === this.ws) this.status = "live";
      this.log("info", "chat link live");
    } catch (e) {
      this.stats.subscribeFails++;
      this.lastError = String(e);
      this.log("error", "chat subscribe failed: " + this.lastError);
      if (ws === this.ws) this.dropAndRetry();
    }
  }

  private headers() {
    return { "Authorization": `Bearer ${this.cfg.token}`, "Client-Id": this.cfg.clientId, "Content-Type": "application/json" };
  }

  private checkAlive() {
    if (!this.running || !this.ws || this.status === "backoff") return;
    const quiet = Date.now() - this.stats.lastMsgAt;
    if (this.stats.lastMsgAt && quiet > this.keepaliveMs + 3000) {
      this.stats.drops++;
      this.lastError = `no message for ${Math.round(quiet / 1000)} s (keepalive ${this.keepaliveMs / 1000} s)`;
      this.log("warn", "chat link silent, reconnecting: " + this.lastError);
      this.dropAndRetry();
    }
  }
  private dropAndRetry() {
    const ws = this.ws;
    this.ws = null;
    try { ws?.close(4000); } catch { /* gone */ }
    this.scheduleFresh();
  }
  private scheduleFresh() {
    if (!this.running) return;
    this.status = "backoff";
    this.sessionId = null;
    this.stats.lastMsgAt = 0;
    if (this.retry) clearTimeout(this.retry);
    const wait = this.backoffMs;
    this.backoffMs = Math.min(30_000, this.backoffMs * 2);
    this.retry = setTimeout(() => { this.retry = null; this.connect(this.cfg.wsUrl, false); }, wait);
  }

  /** Helix Send Chat Message. False when Twitch (or the mock) refused or dropped it. */
  async say(text: string, retried = false): Promise<boolean> {
    try {
      const r = await fetch(this.cfg.helixBase + "/chat/messages", {
        method: "POST",
        headers: this.headers(),
        body: JSON.stringify({ broadcaster_id: this.cfg.broadcasterId, sender_id: this.cfg.botId, message: text.slice(0, 500) }),
      });
      if (r.status === 429) { this.log("warn", "bot hit the Twitch rate limit"); return false; }
      if (r.status === 401 && !retried && this.cfg.refresh && (await this.cfg.refresh())) return this.say(text, true);
      if (!r.ok) { this.log("warn", `bot send ${r.status}`); return false; }
      const j: any = await r.json().catch(() => ({}));
      const d = j?.data?.[0];
      if (d && d.is_sent === false) { this.log("warn", "bot message dropped: " + (d.drop_reason?.message ?? "?")); return false; }
      return true;
    } catch (e) {
      this.log("warn", "bot send failed: " + String(e));
      return false;
    }
  }
}

/** GET id.twitch.tv/oauth2/validate: who the token belongs to and its scopes. */
export async function validateToken(token: string): Promise<{ ok: boolean; login?: string; user_id?: string; scopes?: string[]; error?: string }> {
  try {
    const r = await fetch("https://id.twitch.tv/oauth2/validate", { headers: { Authorization: `OAuth ${token}` } });
    if (!r.ok) return { ok: false, error: `validate ${r.status}` };
    const j: any = await r.json();
    return { ok: true, login: j.login, user_id: j.user_id, scopes: j.scopes };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}
