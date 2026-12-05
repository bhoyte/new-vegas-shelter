import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { heardBy, think, type Packet } from "../src/mind.ts";
import type { WorldEntry } from "../src/world-events.ts";

const PETE = "00104C80", CHET = "00104C79";

test("heardBy: its own lines and subtitles close to it, not lines far away or other people's dialogue", () => {
  const now = Date.now();
  const e: WorldEntry[] = [
    { n: 1, at: now - 1000, kind: "said", text: "Howdy.", speaker: { ref: PETE, name: "Easy Pete" } },
    { n: 2, at: now - 900, kind: "said", text: "Name's Chet.", speaker: { ref: CHET, name: "Chet" } },
    { n: 3, at: now - 800, kind: "subtitle", text: "Watch it.", speaker: { ref: CHET, name: "Chet" }, pos: { x: 100, y: 0, z: 0 } },
    { n: 4, at: now - 700, kind: "subtitle", text: "Far off.", speaker: null, pos: { x: 9000, y: 0, z: 0 } },
    { n: 5, at: now - 99_999_999, kind: "said", text: "Old.", speaker: { ref: PETE, name: "Easy Pete" } },
  ];
  const got = heardBy(e, PETE, { x: 0, y: 0, z: 0 }, now - 60_000).map((w) => w.text);
  assert.deepEqual(got, ["Howdy.", "Watch it."]);
});

const pk: Packet = {
  ref: PETE, name: "Easy Pete", place: { cell: "Mojave Wasteland", inside: false }, hour: 10.5, weather: "NVWastelandClear",
  me: null, sees: [], senses: [], memories: [], heard: [], text: "Where: Mojave Wasteland (outside). Time 10:30.\nYou see:\n  Goodsprings Settler [00104F03]",
};

test("think: sends only the packet, parses the JSON answer; no key gives a clear error", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mind-"));
  const cfg = path.join(dir, "openrouter.json");
  await assert.rejects(think(pk, { configFile: cfg }), /no OpenRouter key: put \{"key"/);
  fs.writeFileSync(cfg, JSON.stringify({ key: "sk-test", model: "test/model" }));
  let sent: any = null;
  const fake = (async (url: string, init: any) => {
    sent = { url, body: JSON.parse(init.body), auth: init.headers.authorization };
    return new Response(JSON.stringify({ model: "test/model", choices: [{ message: { content: 'Sure.\n{"thought": "That settler is close.", "says": "Morning."}' } }] }), { status: 200 });
  }) as unknown as typeof fetch;
  const r = await think(pk, { configFile: cfg, fetchImpl: fake });
  assert.equal(r.thought, "That settler is close.");
  assert.equal(r.says, "Morning.");
  assert.equal(sent.url, "https://openrouter.ai/api/v1/chat/completions");
  assert.equal(sent.body.model, "test/model");
  assert.equal(sent.auth, "Bearer sk-test");
  assert.match(sent.body.messages[1].content, /You are Easy Pete \[00104C80\]\.\nWhere: Mojave Wasteland/);
  const silent = (async () => new Response(JSON.stringify({ choices: [{ message: { content: '{"thought": "Hm.", "says": null}' } }] }), { status: 200 })) as unknown as typeof fetch;
  assert.equal((await think(pk, { configFile: cfg, fetchImpl: silent, model: "other/m" })).says, null);
  const bad = (async () => new Response(JSON.stringify({ error: { message: "No credits" } }), { status: 402 })) as unknown as typeof fetch;
  await assert.rejects(think(pk, { configFile: cfg, fetchImpl: bad }), /OpenRouter 402: No credits/);
});
