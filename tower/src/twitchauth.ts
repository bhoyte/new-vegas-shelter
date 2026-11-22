// Connect the bot account to Twitch without copying tokens around: Device Code Grant Flow for a
// Public app (dev.twitch.tv/docs/authentication/getting-tokens-oauth, "Device Code Grant Flow").
//   1. POST id.twitch.tv/oauth2/device {client_id, scopes} -> user_code + verification_uri
//   2. the host opens twitch.tv/activate logged in as the BOT and types the code
//   3. Tower polls oauth2/token until it gets access + refresh tokens
// Access tokens last about 4 h; refresh tokens are one-time use and expire after 30 idle days.
// Public apps refresh without a secret, so Tower keeps the bot signed in on its own.
// Stored in tower/data/twitch.json (git-ignored). Tokens never leave this PC or appear in the API.

import * as fs from "node:fs";
import * as path from "node:path";

export const BOT_SCOPES = "user:read:chat user:write:chat user:bot";
const ID = "https://id.twitch.tv/oauth2";

export interface TwitchFile {
  clientId: string;
  channel: string; // broadcaster login
  broadcasterId: string;
  botId: string;
  botLogin: string;
  token: string;
  refreshToken: string;
  expiresAt: number; // ms
  scopes: string[];
}

type Log = (level: "info" | "warn" | "error", text: string) => void;

export class TwitchAuth {
  file: string;
  data: TwitchFile | null = null;
  pending: null | { userCode: string; uri: string; until: number; clientId: string; channel: string } = null;
  lastError = "";
  lastRefresh = 0;
  private log: Log;
  private poller: ReturnType<typeof setTimeout> | null = null;
  private refreshing: Promise<boolean> | null = null;
  private ticker: ReturnType<typeof setInterval>;

  constructor(dataDir: string, log: Log) {
    this.file = path.join(dataDir, "twitch.json");
    this.log = log;
    try { this.data = JSON.parse(fs.readFileSync(this.file, "utf8")); } catch { /* not connected yet */ }
    this.ticker = setInterval(() => { if (this.data && this.data.expiresAt - Date.now() < 30 * 60_000) void this.refresh(); }, 60_000);
  }
  close() {
    clearInterval(this.ticker);
    if (this.poller) clearTimeout(this.poller);
  }
  ready() {
    const d = this.data;
    return !!(d?.clientId && d.token && d.broadcasterId && d.botId);
  }
  status() {
    const d = this.data;
    return {
      connected: this.ready(),
      clientId: d?.clientId ?? this.pending?.clientId ?? "",
      channel: d?.channel ?? this.pending?.channel ?? "",
      bot: d?.botLogin ?? "",
      tokenExpiresInMin: d ? Math.round((d.expiresAt - Date.now()) / 60_000) : null,
      lastRefresh: this.lastRefresh ? new Date(this.lastRefresh).toISOString() : null,
      pending: this.pending ? { code: this.pending.userCode, uri: this.pending.uri, expiresInS: Math.round((this.pending.until - Date.now()) / 1000) } : null,
      error: this.lastError,
    };
  }

  private async post(url: string, form: Record<string, string>): Promise<{ status: number; j: any }> {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form).toString() });
    return { status: r.status, j: await r.json().catch(() => ({})) };
  }

  /** Step 1: get a code for the host to type at twitch.tv/activate (as the bot account). */
  async start(clientId: string, channel: string) {
    clientId = clientId.trim();
    channel = channel.trim().replace(/^@/, "").toLowerCase();
    if (!/^[a-z0-9]{20,40}$/.test(clientId)) throw new Error("that doesn't look like a Client ID (dev.twitch.tv/console → your app → Manage)");
    if (!/^[a-z0-9_]{3,25}$/.test(channel)) throw new Error("channel is your Twitch login name, e.g. lifelikelore");
    if (this.poller) clearTimeout(this.poller);
    const { status, j } = await this.post(ID + "/device", { client_id: clientId, scopes: BOT_SCOPES });
    if (status !== 200 || !j.device_code) throw new Error(`Twitch refused the device code (${status}): ${j.message ?? "check the Client ID and that the app's Client Type is Public"}`);
    this.pending = { userCode: j.user_code, uri: j.verification_uri, until: Date.now() + Number(j.expires_in ?? 1800) * 1000, clientId, channel };
    this.lastError = "";
    const every = Math.max(2, Number(j.interval ?? 5)) * 1000;
    const poll = async () => {
      if (!this.pending) return;
      if (Date.now() > this.pending.until) { this.pending = null; this.lastError = "the code expired; press Connect again"; return; }
      const r = await this.post(ID + "/token", { client_id: clientId, scopes: BOT_SCOPES, scope: BOT_SCOPES, device_code: j.device_code, grant_type: "urn:ietf:params:oauth:grant-type:device_code" }).catch((e) => ({ status: 0, j: { message: String(e) } }));
      if (r.status === 200 && r.j.access_token) {
        try { await this.finish(clientId, channel, r.j); } catch (e) { this.lastError = String((e as Error).message ?? e); this.log("error", "twitch connect: " + this.lastError); }
        this.pending = null;
        return;
      }
      const msg = String(r.j?.message ?? "");
      if (msg && msg !== "authorization_pending" && r.status !== 0) { this.pending = null; this.lastError = "Twitch: " + msg; return; }
      this.poller = setTimeout(poll, every);
    };
    this.poller = setTimeout(poll, every);
    return this.status();
  }

  /** Step 3: tokens in hand: who is the bot, who is the channel; save. */
  private async finish(clientId: string, channel: string, t: any) {
    const v = await (await fetch(ID + "/validate", { headers: { Authorization: `OAuth ${t.access_token}` } })).json() as any;
    if (!v?.user_id) throw new Error("token did not validate");
    const u = await (await fetch(`https://api.twitch.tv/helix/users?login=${encodeURIComponent(channel)}`, { headers: { Authorization: `Bearer ${t.access_token}`, "Client-Id": clientId } })).json() as any;
    const b = u?.data?.[0];
    if (!b?.id) throw new Error(`no Twitch channel named "${channel}"`);
    this.data = { clientId, channel, broadcasterId: b.id, botId: v.user_id, botLogin: v.login, token: t.access_token, refreshToken: t.refresh_token, expiresAt: Date.now() + Number(t.expires_in ?? 14000) * 1000, scopes: v.scopes ?? [] };
    this.save();
    this.lastError = "";
    this.log("info", `Twitch connected: bot ${v.login} in #${channel}`);
  }

  /** Refresh the access token (one-time refresh token, no secret for a Public app). */
  refresh(): Promise<boolean> {
    if (this.refreshing) return this.refreshing;
    const d = this.data;
    if (!d?.refreshToken) return Promise.resolve(false);
    this.refreshing = (async () => {
      try {
        const { status, j } = await this.post(ID + "/token", { client_id: d.clientId, grant_type: "refresh_token", refresh_token: d.refreshToken });
        if (status !== 200 || !j.access_token) {
          this.lastError = `token refresh failed (${status}): ${j.message ?? "?"}; press Connect again`;
          this.log("error", this.lastError);
          return false;
        }
        d.token = j.access_token;
        d.refreshToken = j.refresh_token ?? d.refreshToken;
        d.expiresAt = Date.now() + Number(j.expires_in ?? 14000) * 1000;
        this.save();
        this.lastRefresh = Date.now();
        return true;
      } catch (e) {
        this.lastError = "token refresh failed: " + String(e);
        return false;
      } finally {
        this.refreshing = null;
      }
    })();
    return this.refreshing;
  }

  forget() {
    this.data = null;
    this.pending = null;
    try { fs.unlinkSync(this.file); } catch { /* gone */ }
  }
  private save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.data, null, 1));
  }
}
