// StageLink against a fake stage folder: v3 file names, acks, heartbeat loss, and the
// "not installed" case (no plugin folder yet: refuse, never create anything in the game install).

import { test } from "node:test";
import assert from "node:assert/strict";
import * as os from "node:os";
import * as fs from "node:fs";
import * as path from "node:path";
import { StageLink } from "../src/stage-link.ts";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("not installed: commands are refused and nothing is created", async () => {
  const missing = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "stage-")), "Data", "NVSE", "Plugins", "VaultStage");
  const link = new StageLink(missing);
  link.start({ pollMs: 20 });
  assert.equal(link.installed, false);
  const a = await link.send("sys.ping");
  assert.equal(a.ok, false);
  assert.match(a.err ?? "", /stage not installed/);
  assert.equal(fs.existsSync(missing), false, "no folder created");
  assert.equal(fs.existsSync(path.dirname(missing)), false);
  link.stop();
});

test("keepalive heartbeats (stalled_ms) keep the stage alive; past the limit it is stalled, then recovers", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stage-"));
  const link = new StageLink(dir);
  link.stallLimitMs = 300;
  link.start({ pollMs: 10 });
  const evts = path.join(dir, "vault_events.jsonl");
  let n = 0;
  const emit = (e: Record<string, unknown>) => fs.appendFileSync(evts, JSON.stringify({ n: ++n, boot: "b1", t: 0, ts: 0, ev: "hb", ...e }) + "\n");
  const seen: string[] = [];
  for (const ev of ["stage.found", "stage.lost", "stage.stalled", "stage.unstalled"]) link.on(ev, () => seen.push(ev));
  emit({ state: "VAULT", fps: 60 });
  await sleep(50);
  emit({ state: "LOADING", fps: 0, stalled_ms: 100 }); // a loading screen: alive, not stalled
  await sleep(50);
  assert.equal(link.stageStalled, false);
  emit({ state: "LOADING", fps: 0, stalled_ms: 400 }); // past the limit: hung
  await sleep(50);
  assert.equal(link.stageStalled, true);
  assert.equal(link.stageAlive, true, "still alive: the process answers");
  emit({ state: "VAULT", fps: 60 });
  await sleep(50);
  assert.equal(link.stageStalled, false);
  assert.deepEqual(seen, ["stage.found", "stage.stalled", "stage.unstalled"]);
  link.stop();
});

test("installed: vault_cmd.jsonl out, acks and heartbeats in, loss after 3 s", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stage-"));
  const link = new StageLink(dir);
  link.start({ pollMs: 20 });
  const evts = path.join(dir, "vault_events.jsonl");
  let n = 0;
  const emit = (e: Record<string, unknown>) => fs.appendFileSync(evts, JSON.stringify({ n: ++n, boot: "b1", t: 0, ts: 0, ...e }) + "\n");
  const found = new Promise((r) => link.once("stage.found", r));
  emit({ ev: "hb", state: "VAULT" });
  await found;
  const p = link.send("sys.ping", { echo: 1 });
  await sleep(30);
  const line = JSON.parse(fs.readFileSync(path.join(dir, "vault_cmd.jsonl"), "utf8").trim());
  assert.equal(line.cmd, "sys.ping");
  assert.equal(line.sid, link.sid);
  emit({ ev: "ack", seq: line.seq, sid: link.sid, cmd: "sys.ping", ok: true });
  assert.equal((await p).ok, true);
  const lost = new Promise((r) => link.once("stage.lost", r));
  await lost; // no heartbeat for 3 s
  assert.equal(link.stageAlive, false);
  link.stop();
});
