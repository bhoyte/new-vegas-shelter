import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { WorldLog, line, isWorldEvent } from "../src/world-events.ts";
import { refExpr, type Game, type EvalData } from "../src/tools.ts";
import { buildTools } from "../src/tower-tools.ts";

const CHET = "00104C79", PETE = "00104C80";

// Goodsprings again: Chet in the store, Easy Pete outside; Pete is the processed actor nearest a subtitle.
function fakeGame(): Game & { seen: string[] } {
  const t = new Map<string, { ok: boolean; data?: EvalData; err?: string }>();
  const str = (s: string) => ({ ok: true, data: { us: 1, type: "string", str: s } as EvalData });
  const num = (n: number) => ({ ok: true, data: { us: 1, type: "number", num: n } as EvalData });
  const form = (id: string) => ({ ok: true, data: { us: 1, type: "form", form_id: id, form_type: 0x2a } as EvalData });
  t.set(`GetName ${refExpr(CHET)}`, str("Chet"));
  t.set(`GetName ${refExpr(PETE)}`, str("Easy Pete"));
  t.set("ar_Size (GetActorsByProcessingLevel 0)", num(3));
  t.set("(GetActorsByProcessingLevel 0)[0]", form("00000014"));
  t.set("(GetActorsByProcessingLevel 0)[1]", form(CHET));
  t.set("(GetActorsByProcessingLevel 0)[2]", form(PETE));
  const pos = { [CHET]: [-70000, 2000, 8400], [PETE]: [-72500, 1500, 8350] };
  for (const [id, p] of Object.entries(pos)) ["X", "Y", "Z"].forEach((a, i) => t.set(`${refExpr(id)}.GetPos ${a}`, num(p[i])));
  const seen: string[] = [];
  return { seen, async eval(x) { seen.push(x); return t.get(x) ?? { ok: false, err: "does not compile" }; }, async run() { return { ok: true }; } };
}

test("world events: a dialogue line gets its speaker's name and emotion", async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "world-")), "w.jsonl");
  const w = new WorldLog(fakeGame(), file);
  assert.equal(await w.onEvent({ ev: "hb" }), null);
  const said = await w.onEvent({ ev: "npc.said", ts: Date.UTC(2026, 10, 29, 23, 40, 54), text: "Name's Chet.", voice: "x.ogg", emotion: 5, emotion_value: 20, response: 1, speaker: CHET });
  assert.ok(said);
  assert.equal(said!.speaker!.name, "Chet");
  assert.equal(said!.emotion, "happy");
  assert.match(line(said!), /Chet says \(happy 20\): "Name's Chet\."/);
  const anon = await w.onEvent({ ev: "npc.said", text: "Hm.", emotion: 0, emotion_value: 0, response: 1, speaker: null });
  assert.equal(anon!.speaker, null);
  assert.match(line(anon!), /someone says: "Hm\."/);
  assert.equal(fs.readFileSync(file, "utf8").trim().split("\n").length, 2); // kept on disk too
  const again = new WorldLog(fakeGame(), file); // a restarted Tower remembers
  assert.deepEqual(again.recent().map((x) => x.text), ["Name's Chet.", "Hm."]);
  const next = await again.onEvent({ ev: "actor.dying", form_id: CHET });
  assert.equal(next!.n, 3);
});

test("world events: an overheard line is pinned on the nearest processed actor, not the player", async () => {
  const w = new WorldLog(fakeGame(), null);
  const s = await w.onEvent({ ev: "world.subtitle", text: "Watch yourself.", target: "00000014", pos: [-72480, 1510, 8350] });
  assert.equal(s!.speaker!.name, "Easy Pete");
  assert.equal(s!.speakerDist, 22);
  assert.equal(s!.target!.name, "the player");
  assert.match(line(s!), /Easy Pete, overheard: "Watch yourself\."/);
  const far = await w.onEvent({ ev: "world.subtitle", text: "Help!", target: null, pos: [-60000, 0, 8000] });
  assert.match(line(far!), /\(nearest, \d+ from the sound\)/);
});

test("world events: deaths and process changes; recent() leaves process changes out by default", async () => {
  const w = new WorldLog(fakeGame(), null, 3);
  await w.onEvent({ ev: "actor.process", form_id: PETE, old: 1, new: 0 });
  await w.onEvent({ ev: "actor.dying", form_id: CHET });
  await w.onEvent({ ev: "npc.said", text: "a", emotion: 0, speaker: PETE });
  await w.onEvent({ ev: "npc.said", text: "b", emotion: 0, speaker: PETE });
  assert.equal(w.entries.length, 3); // max 3
  assert.deepEqual(w.recent(10).map((x) => x.kind), ["dying", "said", "said"]);
  assert.equal(w.recent(10, ["process"]).length, 0); // the oldest (the process change) fell out
  assert.ok(isWorldEvent("npc.said") && !isWorldEvent("hb"));
});

test("world_events tool lists lines in plain text", async () => {
  const g = fakeGame();
  const w = new WorldLog(g, null);
  await w.onEvent({ ev: "npc.said", text: "Hey there.", emotion: 0, speaker: CHET });
  const tools = buildTools({ game: g, world: w } as any);
  const r = await tools.call("world_events", {}, { by: "test", scopes: ["host"] } as any);
  assert.match(r.text, /Chet says: "Hey there\."/);
});

test("world events: player.choice records DialogMenu topic selection", async () => {
  const w = new WorldLog(fakeGame(), null);
  assert.ok(isWorldEvent("player.choice"));
  const ch = await w.onEvent({ ev: "player.choice", speaker: CHET, topic: "GSChetSellSupplies", state: 3 });
  assert.ok(ch);
  assert.equal(ch!.kind, "choice");
  assert.equal(ch!.topic, "GSChetSellSupplies");
  assert.equal(ch!.target!.name, "Chet");
  assert.match(line(ch!), /the player chose topic "GSChetSellSupplies" talking to Chet$/);
});
