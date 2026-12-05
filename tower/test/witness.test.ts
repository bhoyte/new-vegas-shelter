// witness.ts and the witness lines of perception-log.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_WITNESS, inEarshot } from "../src/witness.ts";
import { line, type LogEntry } from "../src/perception-log.ts";

test("witness: earshot radius, halved indoors", () => {
  const s = { ...DEFAULT_WITNESS }, o = { x: 0, y: 0, z: 0 };
  assert.equal(inEarshot(s, { x: 4999, y: 0, z: 0 }, o).yes, true);
  assert.equal(inEarshot(s, { x: 5001, y: 0, z: 0 }, o).yes, false);
  assert.equal(inEarshot(s, { x: 3000, y: 0, z: 0, interior: true }, o).yes, false);
  assert.equal(inEarshot(s, { x: 700, y: 0, z: 0 }, o, s.doorRadius).yes, true);
});

test("witness: lines read as memories", () => {
  const base: LogEntry = { at: "2026-12-05T16:00:00Z", observer: "FF000001", observerName: "Goodsprings Settler", target: "FF000002",
    targetName: "NCR Trooper", kind: "heard_shot", dist: 1200, bearing: "north", pos: { x: 0, y: 0, z: 0 }, what: { weapon: "Service Rifle" } };
  assert.match(line(base, true), /Goodsprings Settler: heard NCR Trooper \(FF000002\) fire a Service Rifle 1200 away to the north$/);
  assert.match(line({ ...base, kind: "saw_death", targetName: "Powder Ganger", what: { killer: "NCR Trooper" } }), /saw Powder Ganger \(FF000002\) die 1200 away to the north, killed by NCR Trooper$/);
  assert.match(line({ ...base, kind: "heard_door", targetName: "Gate", dist: 300, what: { door: "opened" } }), /heard Gate opened 300 away to the north$/);
});
