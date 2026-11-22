// YouTube chat (youtube.ts + chathub routing) against a local stand-in for Google's endpoints.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as http from "node:http";
import * as os from "node:os";
import * as fs from "node:fs";
import * as path from "node:path";
import { ytName, ytMessage, cleanVideoId, Quota, PACE, COST } from "../src/youtube.ts";
import { ChatHub } from "../src/chathub.ts";
import { Vault } from "../src/vault.ts";
import { Desk } from "../src/desk.ts";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "yt-"));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(f: () => boolean, ms = 8000) {
  const t = Date.now();
  while (!f()) { if (Date.now() - t > ms) throw new Error("timed out"); await wait(50); }
}

test("names: nameplate-safe, never empty; video ids from links", () => {
  assert.equal(ytName("@Neo.Runner-7", "UCabc"), "Neo_Runner_7");
  assert.equal(ytName("Zoë Ångström", "UCabc"), "Zoe_Angstrom");
  assert.equal(ytName("日本語", "UCxyz123456"), "yt123456");
  assert.equal(ytName("A".repeat(40), "UC1").length, 22);
  assert.equal(cleanVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3"), "dQw4w9WgXcQ");
  assert.equal(cleanVideoId("https://youtube.com/live/dQw4w9WgXcQ?si=x"), "dQw4w9WgXcQ");
  assert.equal(cleanVideoId(""), "");
  assert.throws(() => cleanVideoId("not a video"));
  const m = ytMessage({ id: "m1", snippet: { type: "textMessageEvent", textMessageDetails: { messageText: "!join katana" } }, authorDetails: { channelId: "UC9", displayName: "@Kai" } });
  assert.equal(m?.chatter_user_id, "yt:UC9");
  assert.equal(m?.chatter_user_name, "Kai");
  assert.equal(m?.chatter_user_login, "Kai_yt");
  assert.equal(m?.platform, "yt");
  assert.equal(ytMessage({ snippet: { type: "superChatEvent" }, authorDetails: { channelId: "UC9" } }), null);
});

test("quota: counts units, resets on the Pacific day, keeps reading ahead of replies", () => {
  let now = Date.parse("2026-11-21T07:00:00Z"); // 23:00 Pacific the day before
  const q = new Quota(path.join(tmp(), "q.json"), 1000, () => now);
  const day1 = q.today();
  q.spend(500);
  assert.equal(q.left(), 500);
  assert.equal(q.canReply(), true); // 520 <= 600
  q.spend(90);
  assert.equal(q.canReply(), false); // 610 > 60%
  now += 2 * 3600_000; // past midnight Pacific
  assert.notEqual(q.today(), day1);
  assert.equal(q.left(), 1000);
});

// ---- a stand-in for Google: device sign-in, channel, broadcast, chat list/insert, faults ----
class MockGoogle {
  msgs: any[] = [];
  posted: string[] = [];
  polls = 0;
  pending = 1; // device token polls answered "authorization_pending" before granting
  live = true;
  offline = false;
  quotaOut = false;
  expireOnce = false;
  refreshes = 0;
  token = "tok1";
  server: http.Server;
  constructor() {
    this.server = http.createServer(async (req, res) => {
      const u = new URL(req.url ?? "/", "http://x");
      let body = "";
      for await (const c of req) body += c;
      const send = (st: number, j: unknown) => { res.writeHead(st, { "Content-Type": "application/json" }); res.end(JSON.stringify(j)); };
      const err = (st: number, reason: string) => send(st, { error: { code: st, errors: [{ reason }] } });
      if (u.pathname === "/oauth/device/code") return send(200, { device_code: "dev", user_code: "ABCD-EFGH", verification_url: "https://www.google.com/device", expires_in: 600, interval: 1 });
      if (u.pathname === "/oauth/token") {
        const f = new URLSearchParams(body);
        if (!f.get("client_secret")) return send(401, { error: "invalid_client" });
        if (f.get("grant_type") === "refresh_token") { this.refreshes++; this.token = "tok" + (this.refreshes + 1); return send(200, { access_token: this.token, expires_in: 3600 }); }
        if (this.pending-- > 0) return send(428, { error: "authorization_pending" });
        return send(200, { access_token: this.token, refresh_token: "ref", expires_in: 3600 });
      }
      if (req.headers.authorization !== `Bearer ${this.token}`) return err(401, "authError");
      if (this.quotaOut) return err(403, "quotaExceeded");
      if (u.pathname === "/api/channels") return send(200, { items: [{ id: "UCbot", snippet: { title: "Life Like Lore" } }] });
      if (u.pathname === "/api/liveBroadcasts") return send(200, { items: this.live ? [{ id: "vid", snippet: { liveChatId: "chat1" } }] : [] });
      if (u.pathname === "/api/liveChat/messages" && req.method === "GET") {
        if (this.expireOnce) { this.expireOnce = false; this.token = "expired"; return err(401, "authError"); }
        if (u.searchParams.get("liveChatId") !== "chat1") return err(404, "liveChatNotFound");
        this.polls++;
        const from = Number(u.searchParams.get("pageToken") ?? 0);
        return send(200, { items: this.msgs.slice(from), nextPageToken: String(this.msgs.length), pollingIntervalMillis: 100, ...(this.offline ? { offlineAt: "2026-11-21T20:00:00Z" } : {}) });
      }
      if (u.pathname === "/api/liveChat/messages" && req.method === "POST") {
        const t = JSON.parse(body).snippet.textMessageDetails.messageText as string;
        if (t.length > 200) return err(400, "messageTooLong");
        this.posted.push(t);
        this.msgs.push({ id: "b" + this.msgs.length, snippet: { type: "textMessageEvent", textMessageDetails: { messageText: t } }, authorDetails: { channelId: "UCbot", displayName: "Life Like Lore", isChatOwner: true } });
        return send(200, { id: "x" });
      }
      return err(404, "notFound");
    });
  }
  say(cid: string, name: string, text: string) {
    this.msgs.push({ id: "m" + this.msgs.length, snippet: { type: "textMessageEvent", textMessageDetails: { messageText: text } }, authorDetails: { channelId: cid, displayName: name } });
  }
}

test("YouTube end to end: sign-in, history skipped, enlists with YT ids, replies to YouTube only, renewal, offline, quota", async () => {
  Object.assign(PACE, { activeS: 0.15, quietS: 0.15, lowS: 0.3, findMs: 300 });
  const g = new MockGoogle();
  await new Promise<void>((r) => g.server.listen(0, "127.0.0.1", () => r()));
  const port = (g.server.address() as any).port;
  const dir = tmp();
  const alerts: string[] = [];
  const vault = new Vault(":memory:");
  let hub!: ChatHub;
  const desk = new Desk({ vault, say: (p, gr, x, k, u) => hub.sayTo(p, gr, x, k, u) });
  hub = new ChatHub({ dataDir: dir, port: 1, onLine: (m) => desk.onChat(m, Date.now()), alert: (_l, t) => alerts.push(t), feed: () => {}, ytEndpoints: { api: `http://127.0.0.1:${port}/api`, oauth: `http://127.0.0.1:${port}/oauth` } });
  hub.ytOutbox.opts.maxPer30 = 20; // the test doesn't wait out YouTube's 2-per-30-s reply pace
  try {
    assert.throws(() => hub.setYouTube(true), /connect YouTube first/);
    await assert.rejects(hub.yt.connect("nope", "secret12345"), /Client ID/);
    await hub.yt.connect("123-abc.apps.googleusercontent.com", "secret12345");
    assert.equal(hub.yt.view().pending?.code, "ABCD-EFGH");
    await until(() => hub.yt.signedIn(), 9000);
    assert.equal(hub.yt.view().channel, "Life Like Lore");
    assert.equal(fs.existsSync(path.join(dir, "youtube.json")), true);

    g.say("UCold", "OldTimer", "!strength"); // before we connected: history, must not enlist
    hub.setYouTube(true);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "chat.json"), "utf8")).youtube, true);
    await until(() => hub.yt.status === "live" && g.polls >= 2);
    assert.equal(vault.active().length, 0);

    // a Twitch viewer and a YouTube viewer with the same name: separate ids, the YouTube one gets the _yt marker
    hub.onChat({ message_id: "t1", broadcaster_user_id: "1", chatter_user_id: "111", chatter_user_login: "neo", chatter_user_name: "Neo", message: { text: "!per" } });
    g.say("UCneo", "@Neo", "!luck");
    g.say("UCkai", "Kai", "!charisma");
    g.say("UCkai", "Kai", "hello chat"); // ordinary chat: presence only
    await until(() => vault.active().length === 3);
    assert.deepEqual(vault.active().map((d) => [d.user, d.handle, d.job]).sort(), [["tw:111", "@Neo", "Water"], ["yt:UCkai", "@Kai", "Radio"], ["yt:UCneo", "@Neo_yt", "Salvage"]]);

    // replies: batched into one YouTube line, nothing about the Twitch viewer
    await until(() => g.posted.length >= 1, 9000);
    assert.match(g.posted[0], /@Neo_yt/);
    assert.match(g.posted[0], /@Kai/);
    assert.doesNotMatch(g.posted[0], /Water/);
    const polled = g.polls;
    await until(() => g.polls > polled + 2); // our own reply came back through the poll: not a command
    assert.equal(vault.active().length, 3);

    // draft announcement: each chat hears only its own viewers
    desk.draftNext(Date.now(), 8, { tier: 1 });
    await until(() => g.posted.length >= 2, 9000);
    assert.match(g.posted[1], /Drafted, T1 Volunteer mission:.*@Neo_yt @Kai/);
    assert.doesNotMatch(g.posted[1], /@Neo /);

    // a long round result is cut to YouTube's 200 characters, not dropped
    hub.announce("Mission 4: " + "a very long result line ".repeat(20));
    await until(() => g.posted.length >= 3, 9000);
    assert.ok(g.posted[2].length <= 200 && g.posted[2].startsWith("Mission 4:"));

    // the token is rejected mid-show: renewed with the refresh token, polling carries on
    g.expireOnce = true;
    g.say("UCzed", "Zed", "!agi");
    await until(() => vault.active().length === 4);
    assert.equal(g.refreshes, 1);

    // the stream ends: back to looking; comes back when it's live again
    g.offline = true; g.live = false;
    await until(() => hub.yt.status === "looking for the live chat");
    g.offline = false; g.live = true;
    await until(() => hub.yt.status === "live");

    // the day's quota runs out: pauses and says so
    g.quotaOut = true;
    await until(() => hub.yt.status === "out of quota");
    assert.equal(hub.yt.quota.left(), 0);
    assert.ok(alerts.some((a) => /quota/.test(a)) || hub.yt.lastError.includes("quota"));
    assert.ok(COST.send > COST.list);

    hub.setYouTube(false);
    assert.equal(hub.yt.status, "off");
  } finally {
    hub.close();
    vault.close();
    g.server.close();
  }
});
