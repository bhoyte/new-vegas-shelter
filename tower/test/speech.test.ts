// speech.ts: when a member speaks (cues, coalescing, cooldown, priority, staleness); line.ts: where the line goes.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { cuesOf, due, Speech, DEFAULT_SPEECH, type Cue } from "../src/speech.ts";
import { place, asciiLine } from "../src/line.ts";
import type { LogEntry } from "../src/perception-log.ts";

const e = (kind: LogEntry["kind"], observer: string, target: string, at = "2026-12-05T22:00:00.000Z"): LogEntry =>
  ({ at, observer, observerName: "Settler", target, targetName: "Ganger", kind, dist: 500, bearing: "north", pos: { x: 0, y: 0, z: 0 } });

test("speech: cues only for members; a face is new once; deaths and shots always", () => {
  const seen = new Set<string>(), m = new Set(["A"]);
  const c = cuesOf([e("saw", "A", "B"), e("saw", "A", "B"), e("saw", "X", "B"), e("heard_shot", "A", "B"), e("saw_death", "A", "B"), e("lost_sight", "A", "B")], m, seen);
  assert.deepEqual(c.map((x) => x.cue.kind), ["new_face", "shot", "death"]);
  assert.equal(c.every((x) => x.ref === "A"), true);
});

test("speech: gathers for the coalesce window, waits out a cooldown if one is set, leads with the most important cue, drops stale ones", () => {
  const s = { ...DEFAULT_SPEECH, cooldownMs: 20000 }, t = 100_000;
  const cues: Cue[] = [{ kind: "new_face", at: t, text: "face" }, { kind: "shot", at: t + 500, text: "shot" }, { kind: "death", at: t + 900, text: "death" }];
  assert.equal(due(cues, undefined, t + 1000, s).why, "gathering");
  const r = due(cues, undefined, t + 2100, s);
  assert.equal(r.fire, true);
  assert.deepEqual(r.keep.map((c) => c.kind), ["death", "shot", "new_face"]);
  assert.equal(due(cues, t - 5000, t + 2100, s).why, "cooling down");
  const late = due(cues, undefined, t + 13_000, s); // face and shot stale (12 s); a death keeps 24 s
  assert.deepEqual(late.stale.map((c) => c.kind), ["new_face", "shot"]);
  assert.deepEqual(late.keep.map((c) => c.kind), ["death"]);
});

test("speech: one model call for a burst of cues, the line shown, the cooldown respected", async () => {
  let now = 1_000_000;
  const calls: string[][] = [], shown: string[] = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "speech-"));
  const sp = new Speech({ members: () => new Set(["A"]), now: () => now,
    speak: async (_r, n) => { calls.push(n); return { says: "Get down!", thought: "Shots.", ms: 5 }; },
    show: async (_r, t) => { shown.push(t); return "at 1,1"; } }, dir);
  sp.offer("A", { kind: "shot", at: now, text: "heard a shot" });
  now += 500; sp.offer("A", { kind: "death", at: now, text: "saw a death" });
  await sp.tick(); assert.equal(calls.length, 0);           // still gathering
  now += 2000; await sp.tick(); await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(calls, [["saw a death", "heard a shot"]]);
  assert.deepEqual(shown, ["Get down!"]);
  assert.match(sp.said("A")[0]!, /you said: "Get down!"/);
  now += 3000; sp.offer("A", { kind: "shot", at: now, text: "another shot" });
  now += 2500; await sp.tick(); await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.length, 2);                              // no cooldown by default (host 2026-12-06): answered after the 2 s gather
  sp.s.cooldownMs = 20000;                                    // with one set, a later cue waits and can go stale
  now += 1000; sp.offer("A", { kind: "shot", at: now, text: "a third shot" });
  now += 2500; await sp.tick(); assert.equal(calls.length, 2);
  now += 13000; await sp.tick(); await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.length, 2);
  assert.equal(sp.recent.some((r) => r.event === "stale"), true);
});

test("line: placed above the head, kept on screen; nothing when off screen", () => {
  const c = { pos: { x: 0, y: 0, z: 0 }, heading: 0, pitch: 0, fov: 90 };
  const p = place(c, { x: 0, y: 1000, z: -140 }, { w: 1706.667, h: 960 }, 36)!; // head straight ahead
  assert.ok(Math.abs(p.x - 853.3) < 1);
  assert.ok(Math.abs(p.y - (480 - 36 - 8)) < 1);
  assert.equal(place(c, { x: 0, y: -1000, z: 0 }, { w: 1706.667, h: 960 }, 36), null);  // behind
  assert.equal(place(c, { x: 5000, y: 1000, z: 0 }, { w: 1706.667, h: 960 }, 36), null); // far right
  const edge = place(c, { x: 990, y: 1000, z: -140 }, { w: 1706.667, h: 960 }, 36)!;     // near the right edge: clamped
  assert.ok(edge.x <= 1706.667 - 210 + 0.01);
});

test("line: typographic punctuation folded to what the HUD font draws", () => {
  assert.equal(asciiLine("I\u2019m alright \u2014 \u201cfine\u201d\u2026 100%"), "I'm alright - 'fine'... 100 percent");
});

test("memory lines: explosives are heard where they go off; changes read plainly", async () => {
  const { line } = await import("../src/perception-log.ts");
  const { whatChanged } = await import("../src/vision.ts");
  const base = { at: "2026-12-05T22:00:00.000Z", observer: "A", observerName: "Settler", target: "B", targetName: "Powder Ganger", dist: 997, bearing: "east", pos: { x: 0, y: 0, z: 0 } };
  assert.match(line({ ...base, kind: "heard_shot", what: { weapon: "Dynamite", weaponType: 13 } }), /heard an explosion 997 away to the east \(Powder Ganger \[B\] threw Dynamite\)$/);
  assert.match(line({ ...base, kind: "heard_shot", what: { weapon: "Frag Grenade", weaponType: 10 } }), /threw a Frag Grenade\)$/);
  assert.match(line({ ...base, kind: "heard_shot", what: { weapon: "Assault Carbine", weaponType: 6 } }), /heard Powder Ganger \[B\] fire an Assault Carbine 997 away/);
  assert.match(line({ ...base, kind: "saw_change", what: { change: "now lying face down, knife dropped" } }), /saw that Powder Ganger \[B\] had changed since last time: now lying face down/);
  assert.equal(whatChanged("alive|Knife|Powder Gang Simple Outfit|-|healthy", "dead|Knife|Powder Gang Simple Outfit|-|badly hurt"), "they died");
  assert.equal(whatChanged("alive|-|NCR Trooper Armor|-|healthy", "alive|Service Rifle|NCR Trooper Armor|-|hurt"), "they took out a Service Rifle; they look hurt");
});

test("speech: NPC-to-NPC overheard speech fires onSaid and enforces maxSpeechChain anti-loop guard", async () => {
  let now = 2_000_000;
  const saidLog: [string, string][] = [];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "speech-chain-"));
  const sp = new Speech({
    members: () => new Set(["A", "B"]),
    now: () => now,
    speak: async (ref) => ({ says: `Reply from ${ref}`, thought: "Banter.", ms: 5 }),
    show: async () => "following 60Hz",
    onSaid: (ref, text) => {
      saidLog.push([ref, text]);
      const other = ref === "A" ? "B" : "A";
      sp.feed([{ at: new Date(now).toISOString(), observer: other, observerName: other, target: ref, targetName: ref, kind: "heard_speech", dist: 200, bearing: "east", pos: { x: 0, y: 0, z: 0 }, what: { text } }]);
    },
  }, dir);
  sp.s.maxSpeechChain = 2;
  // External cue starts the conversation: A speaks (chain=0), B hears & replies (chain=1), A hears & replies (chain=2), B's next heard_speech is blocked!
  sp.address("A", "Viewer", "Hey A!");
  for (let i = 0; i < 6; i++) {
    now += 2500;
    await sp.tick();
    await new Promise((r) => setTimeout(r, 15));
  }
  assert.equal(saidLog.length, 3); // 1 initial addressed + 2 chained overheard replies, then stopped cleanly!
  assert.deepEqual(saidLog.map((x) => x[0]), ["A", "B", "A"]);
});
