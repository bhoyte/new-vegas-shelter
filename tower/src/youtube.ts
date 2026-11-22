// YouTube live chat for the chat line (host, 2026-11-21): the same !join commands, from a
// simultaneous YouTube stream, into the same line. Off until the host turns it on.
//
// Transport: liveChatMessages.list, polled (REST). YouTube's push method (streamList) is gRPC
// only, and Tower has no runtime dependencies, so we poll and spend quota carefully instead:
//   default project quota 10,000 units/day (resets midnight Pacific)
//   list 5 · insert (a bot reply) 20 · liveBroadcasts.list / videos.list / channels.list 1
// Polls every PACE.activeS while viewers are typing commands, PACE.quietS otherwise, never faster than
// YouTube's pollingIntervalMillis. Replies may use only REPLY_SHARE of the day; reading always
// wins. Units are counted locally (data/youtube-quota.json) because the API doesn't report them.
//
// Sign-in: Google OAuth device flow ("TVs and Limited Input devices" client; needs its secret),
// scope youtube (read + post chat). Any account works: the chat is found from the signed-in
// channel's active broadcast, or from a live video id the host pastes. Stored in
// data/youtube.json (git-ignored); tokens never leave this PC or appear in the API.

import * as fs from "node:fs";
import * as path from "node:path";
import type { ChatMessage } from "./chat.ts";

export const YT_SCOPE = "https://www.googleapis.com/auth/youtube";
export const COST = { list: 5, send: 20, find: 1 };
export const DAILY_UNITS = 10_000;
/** Poll pacing (seconds) and the live-chat lookup interval; tests shrink these. */
export const PACE = { activeS: 8, quietS: 20, lowS: 45, findMs: 60_000 };
const LOW_SHARE = 0.08; // under this share of the day left: poll at lowS
const REPLY_SHARE = 0.6; // replies may use this share of the day; reading gets the rest
export const YT_MAX_LEN = 200; // YouTube chat message limit

export interface YtEndpoints { api: string; oauth: string }
export const GOOGLE: YtEndpoints = { api: "https://www.googleapis.com/youtube/v3", oauth: "https://oauth2.googleapis.com" };

type Log = (level: "info" | "warn" | "error", text: string) => void;

// ---- names ---------------------------------------------------------------------------------
/** A nameplate-safe name from a YouTube display name ("@Neo.Runner-7" -> "Neo_Runner_7"). */
export function ytName(displayName: string, channelId: string): string {
  let n = String(displayName ?? "").replace(/^@/, "").normalize("NFKD").replace(/[^A-Za-z0-9_.\- ]/g, "")
    .replace(/[.\- ]+/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "").slice(0, 22);
  if (n.length < 3) n = "yt" + String(channelId ?? "").replace(/[^A-Za-z0-9]/g, "").slice(-6);
  return n;
}

/** A liveChatMessage resource as a chat-line message, or null if it isn't a typed chat line. */
export function ytMessage(it: any): ChatMessage | null {
  if (it?.snippet?.type !== "textMessageEvent") return null;
  const a = it.authorDetails ?? {};
  const cid = String(a.channelId ?? it.snippet.authorChannelId ?? "");
  if (!cid) return null;
  const name = ytName(a.displayName, cid);
  return {
    message_id: "yt:" + String(it.id ?? ""),
    broadcaster_user_id: "yt",
    chatter_user_id: "yt:" + cid,
    chatter_user_login: name.slice(0, 22) + "_yt", // a name clash falls back to this: the marker
    chatter_user_name: name,
    message: { text: String(it.snippet.textMessageDetails?.messageText ?? it.snippet.displayMessage ?? "") },
    platform: "yt",
  };
}

// ---- quota -----------------------------------------------------------------------------------
export class Quota {
  day = "";
  used = 0;
  file: string;
  limit: number;
  now: () => number;
  constructor(file: string, limit = DAILY_UNITS, now: () => number = Date.now) {
    this.file = file; this.limit = limit; this.now = now;
    try { const j = JSON.parse(fs.readFileSync(file, "utf8")); this.day = j.day; this.used = Number(j.used) || 0; } catch { /* first run */ }
    this.roll();
  }
  /** Google's quota day: the date in Pacific time. */
  today() { return new Date(this.now()).toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" }); }
  private roll() { const d = this.today(); if (d !== this.day) { this.day = d; this.used = 0; } }
  left() { this.roll(); return Math.max(0, this.limit - this.used); }
  spend(n: number) { this.roll(); this.used += n; this.save(); }
  exhaust() { this.roll(); this.used = this.limit; this.save(); }
  canReply() { return this.left() >= COST.send && this.used + COST.send <= this.limit * REPLY_SHARE; }
  private save() { try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify({ day: this.day, used: this.used })); } catch { /* best effort */ } }
}

// ---- sign-in + chat ------------------------------------------------------------------------
export interface YouTubeFile {
  clientId: string;
  clientSecret: string;
  token: string;
  refreshToken: string;
  expiresAt: number;
  channelId: string;
  channelTitle: string;
  videoId: string; // "" = use the signed-in channel's active broadcast
}

export type YtStatus = "off" | "signed out" | "looking for the live chat" | "live" | "out of quota" | "error";

export class YouTubeLink {
  ep: YtEndpoints;
  data: YouTubeFile | null = null;
  quota: Quota;
  enabled = false;
  status: YtStatus = "off";
  chatId = "";
  lastError = "";
  pending: null | { userCode: string; uri: string; until: number } = null;
  stats = { polls: 0, lines: 0, sent: 0, skipped: 0, finds: 0, errors: 0 };
  private file: string;
  private log: Log;
  private onChat: (m: ChatMessage) => void;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private poller: ReturnType<typeof setTimeout> | null = null;
  private finishing = false; // sign-in token arrived, channel lookup still in flight
  private pageToken = "";
  private primed = false; // first page of a chat is history: skip it
  private lastFind = 0;
  private lastCommandAt = 0;
  private refreshing: Promise<boolean> | null = null;
  private gen = 0;

  constructor(dataDir: string, onChat: (m: ChatMessage) => void, log: Log, ep: YtEndpoints = GOOGLE, now: () => number = Date.now) {
    this.ep = ep;
    this.file = path.join(dataDir, "youtube.json");
    this.quota = new Quota(path.join(dataDir, "youtube-quota.json"), DAILY_UNITS, now);
    this.onChat = onChat;
    this.log = log;
    try { this.data = JSON.parse(fs.readFileSync(this.file, "utf8")); } catch { /* not connected */ }
  }

  // Not signed in until the channel lookup is done: before that the bot's own replies can't be told apart
  // (fix 2026-11-22; the same race is in cp2077-live's copy, its YouTube test fails on it).
  signedIn() { return !this.finishing && !!(this.data?.token && this.data.clientId); }

  view() {
    const d = this.data;
    return {
      enabled: this.enabled, status: this.status, signedIn: this.signedIn(),
      channel: d?.channelTitle ?? "", videoId: d?.videoId ?? "", clientId: d?.clientId ?? "",
      chat: !!this.chatId,
      quota: { used: this.quota.used, limit: this.quota.limit, left: this.quota.left(), repliesOn: this.quota.canReply() },
      pending: this.pending ? { code: this.pending.userCode, uri: this.pending.uri, expiresInS: Math.round((this.pending.until - Date.now()) / 1000) } : null,
      stats: this.stats, error: this.lastError,
    };
  }

  // ---- on / off ----
  start() {
    this.enabled = true;
    this.gen++;
    this.chatId = ""; this.pageToken = ""; this.primed = false; this.lastFind = 0;
    this.schedule(0);
  }
  stop() {
    this.enabled = false;
    this.gen++;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.status = "off";
    this.chatId = "";
  }
  close() { this.stop(); if (this.poller) clearTimeout(this.poller); }
  /** A viewer typed a command: poll at the active pace for a while. */
  noteCommand() { this.lastCommandAt = Date.now(); }

  private schedule(ms: number) {
    if (!this.enabled) return;
    if (this.timer) clearTimeout(this.timer);
    const g = this.gen;
    this.timer = setTimeout(() => { if (g === this.gen) void this.tick().catch((e) => { this.fail(String(e)); this.schedule(PACE.quietS * 1000); }); }, ms);
  }
  private fail(t: string) { this.lastError = t; this.stats.errors++; this.log("warn", "YouTube: " + t); }

  private paceMs(hint: number) {
    const left = this.quota.left();
    const base = left < this.quota.limit * LOW_SHARE ? PACE.lowS : Date.now() - this.lastCommandAt < 120_000 ? PACE.activeS : PACE.quietS;
    return Math.max(base * 1000, hint || 0);
  }

  private async tick() {
    if (!this.enabled) return;
    if (!this.signedIn()) { this.status = "signed out"; return this.schedule(5000); }
    if (this.quota.left() < COST.list) { this.status = "out of quota"; return this.schedule(5 * 60_000); }
    if (!this.chatId) {
      this.status = "looking for the live chat";
      if (Date.now() - this.lastFind >= PACE.findMs) { this.lastFind = Date.now(); await this.find(); }
      if (!this.chatId) return this.schedule(Math.max(1000, PACE.findMs - (Date.now() - this.lastFind)));
    }
    const q = new URLSearchParams({ liveChatId: this.chatId, part: "snippet,authorDetails", maxResults: "500" });
    if (this.pageToken) q.set("pageToken", this.pageToken);
    const r = await this.call("GET", "/liveChat/messages?" + q, null, COST.list);
    this.stats.polls++;
    if (r.status === 200) {
      this.status = "live";
      this.lastError = "";
      const j = r.j;
      const items: any[] = Array.isArray(j.items) ? j.items : [];
      if (this.primed) {
        for (const it of items) {
          const m = ytMessage(it);
          // the bot posts as the signed-in channel; its replies never start with "!", the host's commands do
          if (!m || (it.authorDetails?.channelId === this.data?.channelId && !m.message.text.trim().startsWith("!"))) continue;
          this.stats.lines++;
          this.onChat(m);
        }
      }
      this.primed = true;
      if (j.nextPageToken) this.pageToken = String(j.nextPageToken);
      if (j.offlineAt) { this.endChat("the YouTube stream went offline"); return this.schedule(PACE.findMs); }
      return this.schedule(this.paceMs(Number(j.pollingIntervalMillis) || 0));
    }
    const reason = errReason(r.j);
    if (["liveChatEnded", "liveChatNotFound", "liveChatDisabled", "forbidden"].includes(reason) || r.status === 404) {
      this.endChat(`live chat unavailable (${reason || r.status})`);
      return this.schedule(PACE.findMs);
    }
    if (reason === "quotaExceeded" || reason === "dailyLimitExceeded") { this.quota.exhaust(); this.status = "out of quota"; this.fail("daily API quota used up; YouTube chat pauses until midnight Pacific"); return this.schedule(5 * 60_000); }
    if (reason === "pageTokenInvalid") { this.pageToken = ""; this.primed = false; return this.schedule(1000); }
    if (reason === "rateLimitExceeded") return this.schedule(30_000);
    this.status = "error";
    this.fail(`chat poll failed (${r.status} ${reason})`);
    return this.schedule(PACE.quietS * 1000);
  }

  private endChat(why: string) {
    if (this.chatId) this.log("info", "YouTube: " + why);
    this.chatId = ""; this.pageToken = ""; this.primed = false; this.lastFind = Date.now();
    this.status = "looking for the live chat";
  }

  /** The live chat id: the pasted video's, else the signed-in channel's active broadcast. */
  private async find() {
    this.stats.finds++;
    const vid = this.data?.videoId;
    const r = vid
      ? await this.call("GET", "/videos?" + new URLSearchParams({ part: "liveStreamingDetails", id: vid }), null, COST.find)
      : await this.call("GET", "/liveBroadcasts?" + new URLSearchParams({ part: "snippet", broadcastStatus: "active", broadcastType: "all" }), null, COST.find);
    if (r.status !== 200) {
      const reason = errReason(r.j);
      if (reason === "quotaExceeded") this.quota.exhaust();
      this.fail(`couldn't look up the live chat (${r.status} ${reason})`);
      return;
    }
    const it = (r.j.items ?? [])[0];
    const id = vid ? it?.liveStreamingDetails?.activeLiveChatId : it?.snippet?.liveChatId;
    if (id) {
      this.chatId = String(id); this.pageToken = ""; this.primed = false;
      this.log("info", `YouTube: reading live chat${vid ? ` of video ${vid}` : ` of ${this.data?.channelTitle ?? "the channel"}`}`);
    }
  }

  /** One bot line into the YouTube chat. False when there is no chat, no budget, or it failed. */
  async say(text: string): Promise<boolean> {
    if (!this.enabled || !this.chatId) return false;
    if (!this.quota.canReply()) { this.stats.skipped++; return false; }
    const r = await this.call("POST", "/liveChat/messages?part=snippet", { snippet: { liveChatId: this.chatId, type: "textMessageEvent", textMessageDetails: { messageText: text.slice(0, YT_MAX_LEN) } } }, COST.send);
    if (r.status === 200) { this.stats.sent++; return true; }
    const reason = errReason(r.j);
    if (reason === "quotaExceeded") this.quota.exhaust();
    this.fail(`reply failed (${r.status} ${reason})`);
    return false;
  }

  private async call(method: string, pathq: string, body: unknown, cost: number, retried = false): Promise<{ status: number; j: any }> {
    if (this.data && this.data.expiresAt - Date.now() < 5 * 60_000) await this.refresh();
    this.quota.spend(cost);
    let r: Response;
    try {
      r = await fetch(this.ep.api + pathq, {
        method,
        headers: { Authorization: `Bearer ${this.data?.token ?? ""}`, ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15_000),
      });
    } catch (e) {
      return { status: 0, j: { error: { message: String(e) } } };
    }
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && !retried && (await this.refresh())) return this.call(method, pathq, body, 0, true);
    return { status: r.status, j };
  }

  // ---- sign-in: device flow ----
  private async post(url: string, form: Record<string, string>): Promise<{ status: number; j: any }> {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form).toString() });
    return { status: r.status, j: await r.json().catch(() => ({})) };
  }

  /** Step 1: a code for the host to enter at google.com/device. */
  async connect(clientId: string, clientSecret: string, videoId = "") {
    clientId = clientId.trim(); clientSecret = clientSecret.trim();
    if (!/\.apps\.googleusercontent\.com$/.test(clientId)) throw new Error("that doesn't look like a Google OAuth Client ID (…apps.googleusercontent.com)");
    if (clientSecret.length < 10) throw new Error("paste the client secret too (the TV / limited-input client has one)");
    if (this.poller) clearTimeout(this.poller);
    const { status, j } = await this.post(this.ep.oauth + "/device/code", { client_id: clientId, scope: YT_SCOPE });
    if (status !== 200 || !j.device_code) throw new Error(`Google refused the device code (${status}): ${j.error_description ?? j.error ?? "check the client type is 'TVs and Limited Input devices'"}`);
    this.pending = { userCode: j.user_code, uri: j.verification_url ?? j.verification_uri, until: Date.now() + Number(j.expires_in ?? 1800) * 1000 };
    this.lastError = "";
    let every = Math.max(2, Number(j.interval ?? 5)) * 1000;
    const poll = async () => {
      if (!this.pending) return;
      if (Date.now() > this.pending.until) { this.pending = null; this.lastError = "the code expired; press Connect again"; return; }
      const r = await this.post(this.ep.oauth + "/token", { client_id: clientId, client_secret: clientSecret, device_code: j.device_code, grant_type: "urn:ietf:params:oauth:grant-type:device_code" }).catch((e) => ({ status: 0, j: { error: String(e) } }));
      if (r.status === 200 && r.j.access_token) {
        try { await this.finish(clientId, clientSecret, videoId, r.j); } catch (e) { this.lastError = String((e as Error).message ?? e); this.log("error", "YouTube connect: " + this.lastError); }
        this.pending = null;
        return;
      }
      const err = String(r.j?.error ?? "");
      if (err === "slow_down") every += 5000;
      else if (err && err !== "authorization_pending" && r.status !== 0) { this.pending = null; this.lastError = "Google: " + (r.j.error_description ?? err); return; }
      this.poller = setTimeout(poll, every);
    };
    this.poller = setTimeout(poll, every);
    return this.view();
  }

  private async finish(clientId: string, clientSecret: string, videoId: string, t: any) {
    this.finishing = true;
    this.data = { clientId, clientSecret, token: t.access_token, refreshToken: t.refresh_token ?? "", expiresAt: Date.now() + Number(t.expires_in ?? 3600) * 1000, channelId: "", channelTitle: "", videoId: cleanVideoId(videoId) };
    let r;
    try { r = await this.call("GET", "/channels?part=snippet&mine=true", null, COST.find); } finally { this.finishing = false; }
    const c = r.j?.items?.[0];
    this.data.channelId = String(c?.id ?? "");
    this.data.channelTitle = String(c?.snippet?.title ?? "(no channel)");
    this.save();
    this.lastError = "";
    this.log("info", `YouTube connected as ${this.data.channelTitle}`);
    if (this.enabled) this.start();
  }

  refresh(): Promise<boolean> {
    if (this.refreshing) return this.refreshing;
    const d = this.data;
    if (!d?.refreshToken) return Promise.resolve(false);
    this.refreshing = (async () => {
      try {
        const { status, j } = await this.post(this.ep.oauth + "/token", { client_id: d.clientId, client_secret: d.clientSecret, refresh_token: d.refreshToken, grant_type: "refresh_token" });
        if (status !== 200 || !j.access_token) {
          this.lastError = `sign-in renewal failed (${status} ${j.error ?? "?"}); press Connect again`;
          this.log("error", "YouTube: " + this.lastError);
          return false;
        }
        d.token = j.access_token;
        if (j.refresh_token) d.refreshToken = j.refresh_token;
        d.expiresAt = Date.now() + Number(j.expires_in ?? 3600) * 1000;
        this.save();
        return true;
      } catch (e) {
        this.lastError = "sign-in renewal failed: " + String(e);
        return false;
      } finally { this.refreshing = null; }
    })();
    return this.refreshing;
  }

  /** Which live video to read: "" = the signed-in channel's active broadcast. */
  setVideo(v: string) {
    if (!this.data) throw new Error("connect YouTube first");
    this.data.videoId = cleanVideoId(v);
    this.save();
    if (this.enabled) this.start();
  }
  forget() {
    this.stop();
    this.data = null;
    this.pending = null;
    try { fs.unlinkSync(this.file); } catch { /* gone */ }
  }
  private save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.data, null, 1));
  }
}

/** A video id from an id or a YouTube URL (watch?v=, youtu.be/, /live/). "" if none. */
export function cleanVideoId(v: string): string {
  const s = String(v ?? "").trim();
  if (!s) return "";
  const m = s.match(/(?:v=|youtu\.be\/|\/live\/|\/shorts\/)([A-Za-z0-9_-]{11})/) ?? s.match(/^([A-Za-z0-9_-]{11})$/);
  if (!m) throw new Error("that isn't a YouTube video id or link");
  return m[1];
}

function errReason(j: any): string {
  return String(j?.error?.errors?.[0]?.reason ?? j?.error?.status ?? j?.error ?? "");
}
