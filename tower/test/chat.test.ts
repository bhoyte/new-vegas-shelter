// Chat tests: node --test tower/test/   (run by tests/check.sh)
// Unit tests for parsing, handles and the outbox, then the whole transport against the mock
// Twitch: EventSub WebSocket + Helix, bursts, duplicates, reconnect, drops, silence and the bot's
// rate limit, with the desk and an in-memory Vault behind it.
// Transport and outbox tests copied from cp2077-live/tower (2026-11-22).

import { test } from "node:test";
import assert from "node:assert/strict";
import * as http from "node:http";
import * as os from "node:os";
import * as fs from "node:fs";
import * as path from "node:path";
import { Outbox, parseCommand, handleFor } from "../src/chat.ts";
import { ChatHub } from "../src/chathub.ts";
import { Vault } from "../src/vault.ts";
import { Desk } from "../src/desk.ts";

test("parseCommand: every stat in long and short form, case, ordinary chat", () => {
  const want: [string, string][] = [["strength", "S"], ["perception", "P"], ["endurance", "E"], ["charisma", "C"], ["intelligence", "I"], ["agility", "A"], ["luck", "L"],
    ["str", "S"], ["per", "P"], ["end", "E"], ["cha", "C"], ["int", "I"], ["agi", "A"], ["lck", "L"]];
  for (const [w, st] of want) {
    assert.deepEqual(parseCommand("!" + w), { cmd: "enlist", stat: st }, w);
    assert.deepEqual(parseCommand("  !" + w.toUpperCase() + " please "), { cmd: "enlist", stat: st }, w + " caps + words");
  }
  assert.deepEqual(parseCommand("!vault"), { cmd: "vault" });
  assert.deepEqual(parseCommand("!help"), { cmd: "vault" });
  assert.equal(parseCommand("strength"), null, "no bang");
  assert.equal(parseCommand("! strength"), null, "space after the bang");
  assert.equal(parseCommand("!stregnth"), null, "typo: ordinary chat");
  assert.equal(parseCommand("!join"), null, "the CP2077 verb is gone");
  assert.equal(parseCommand("gg"), null);
});

test("handles: ASCII display name, else the login", () => {
  assert.equal(handleFor({ chatter_user_login: "mojavefox", chatter_user_name: "MojaveFox" }), "@MojaveFox");
  assert.equal(handleFor({ chatter_user_login: "neon5", chatter_user_name: "ネオン5" }), "@neon5");
});

test("outbox: batches, caps messages per 30 s, never over 500 chars", async () => {
  let t = 0;
  const sent: string[] = [];
  const o = new Outbox(async (s) => (sent.push(s), true), { maxPer30: 12, flushMs: 2500, maxLen: 480, maxAgeMs: 60_000 }, () => t);
  for (let i = 0; i < 300; i++) o.add("_enlist", `@viewer_with_long_name_${i}: Vault Candidate, Power. S9 P4 E6 C3 I5 A7 L2. VR 1000.`);
  for (let i = 0; i < 40; i++) { o.add("_card", `@x${i} card`); await o.flush(); t += 100; }
  assert.equal(sent.length, 12, "no more than maxPer30 inside 30 s");
  assert.ok(sent.every((s) => s.length <= 500));
  assert.ok(sent[0].includes("more"), "overflow collapses into +N more");
  t += 31_000;
  o.add("Line:", "@late #1");
  await o.flush();
  assert.equal(sent.length, 13, "budget refills after the window");
  t += 61_000;
  o.add("Line:", "@fresh #2");
  await o.flush();
  assert.equal(sent.at(-1), "Line: @fresh #2", "stale replies are dropped, fresh ones go out");
});

test("outbox: urgent groups go first", async () => {
  const sent: string[] = [];
  const o = new Outbox(async (s) => (sent.push(s), true));
  o.add("_enlist", "@a: Vault Candidate, Power.");
  o.add("_news", "Mission complete (T1).", "x", true);
  await o.flush();
  assert.equal(sent[0], "Mission complete (T1).");
});

// ---- the whole path against the mock ----
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(f: () => boolean, ms: number, what: string) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (f()) return; await sleep(50); }
  assert.fail("timed out waiting for " + what);
}

test("transport: EventSub mock end to end (burst, dupes, reconnect, drop, silence, rate limit)", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "chat-"));
  let hub!: ChatHub;
  const server = http.createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => {
      const r = hub.mock?.helix(req.method ?? "", new URL(req.url ?? "/", "http://x").pathname, b ? JSON.parse(b) : {});
      res.writeHead(r?.status ?? 404, { "content-type": "application/json" });
      res.end(JSON.stringify(r?.body ?? {}));
    });
  });
  server.on("upgrade", (req, sock) => { if (!hub.mock?.handleUpgrade(req, sock)) sock.destroy(); });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const port = (server.address() as { port: number }).port;
  const alerts: string[] = [];
  const vault = new Vault(":memory:");
  const desk = new Desk({ vault, say: (p, g, x, k, u) => hub.sayTo(p, g, x, k, u) });
  hub = new ChatHub({ dataDir: dir, port, onLine: (m) => desk.onChat(m, Date.now()), alert: (_l, t) => alerts.push(t), feed: () => {} });
  try {
    await hub.setMode("mock");
    const m = hub.mock!;
    await until(() => hub.client?.status === "live", 3000, "subscribed");

    // 50 viewers in 2 s, plus the chaos script
    m.sim.burst(50, 2, 0);
    await until(() => vault.active().length === 50, 6000, "50 enlists");
    m.sim.chaos(300);
    await until(() => m.sim.summary().pending === 0, 15000, "chaos script done");
    await sleep(300);
    assert.equal(hub.client!.stats.dupes, 1, "the twice-delivered line was deduped");
    assert.ok(vault.dweller("tw:" + (200000000 + 308)), "deduped viewer enlisted once");
    assert.equal(desk.stats.help, 1, "second how-to inside the cooldown stays quiet");
    assert.equal(vault.dweller("tw:" + (200000000 + 300))!.stat, "S", "!int after !strength shows the card, no re-roll");
    assert.ok(vault.dweller("tw:" + (200000000 + 5 + 37 * 3))!.handle.startsWith("@"), "non-ASCII display name enlisted under the login");
    assert.equal(vault.dweller("tw:" + (200000000 + 301)), null, "a typo'd command is ordinary chat");
    assert.ok(vault.present("tw:" + (200000000 + 305), Date.now()), "ordinary chat still counts as present");

    // session_reconnect: move sockets without losing anything or re-subscribing
    const subs0 = m.stats.subscribes;
    m.fault("reconnect");
    await until(() => hub.client!.stats.reconnects === 1, 3000, "reconnect");
    m.chat(m.sim.user(900), "!agi");
    await until(() => !!vault.dweller("tw:200000900"), 2000, "message after reconnect");
    assert.equal(m.stats.subscribes, subs0, "no re-subscribe after session_reconnect");

    // hard drop: fresh session, subscribe again
    m.fault("drop");
    await until(() => hub.client!.status !== "live", 2000, "noticed drop");
    await until(() => hub.client!.status === "live", 5000, "back after drop");
    assert.equal(m.stats.subscribes, subs0 + 1);
    m.chat(m.sim.user(901), "!endurance");
    await until(() => !!vault.dweller("tw:200000901"), 2000, "message after drop");

    // silence: no keepalives past the timeout -> watchdog reconnects
    m.keepaliveSecs = 2;
    m.fault("drop");
    await until(() => hub.client!.status === "live", 5000, "live with 2 s keepalive");
    const drops = hub.client!.stats.drops;
    m.fault("silence", 7000);
    await until(() => hub.client!.stats.drops > drops, 9000, "watchdog fired");
    await until(() => hub.client!.status === "live" && Date.now() > m.silentUntil, 12000, "recovered after silence");

    // the bot never trips Twitch's 20 / 30 s
    await sleep(3000);
    assert.equal(m.rateHits, 0, "bot stayed under the rate limit");
    assert.ok(m.sent.length >= 3, "bot did speak");
    assert.ok(m.sent.every((x) => x.text.length <= 500));
    assert.ok(m.sent.some((x) => /Vault Candidate, \w+\. S\d+ P\d+ E\d+ C\d+ I\d+ A\d+ L\d+\. VR 1000\./.test(x.text)), "enlist cards went out");
  } finally {
    hub.close();
    vault.close();
    server.close();
    server.closeAllConnections();
  }
});
