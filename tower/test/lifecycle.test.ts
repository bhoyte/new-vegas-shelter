// lifecycle.ts: matching a crash log's pointers to references we made.
import { test } from "node:test";
import assert from "node:assert/strict";
import { crashValues, matchCrash, type RefEvent } from "../src/lifecycle.ts";

const LOG = `Registry:
 REG |    Value   | DEREFERENCE INFO
 ebx | 0x410F6438 | 0x01085688 => Class: AILinearTaskThread
 eax | 0x401990D0 |
 ecx | 0x401990D0 |

Stack:
  # |    Value   | DEREFERENCE INFO
 00 | 0x1395F964 |
 37 | 0x4C03F1C0 | 0x010870AC => Class: Creature
`;

test("lifecycle: pointers from a crash log", () => {
  const v = crashValues(LOG);
  assert.deepEqual(v.map((x) => x.where), ["ebx", "eax", "ecx", "00", "37"]);
  assert.equal(v[1]!.value, 0x401990d0);
});

test("lifecycle: a pointer inside an object we deleted is named, with its history", () => {
  const ev: RefEvent[] = [
    { at: "2026-12-05T16:30:00Z", op: "spawn", ref: "FF00132D", addr: "40199000" },
    { at: "2026-12-05T16:31:00Z", op: "delete", ref: "FF00132D", addr: "40199000" },
    { at: "2026-12-05T16:31:00Z", op: "spawn", ref: "FF00132A", addr: "50000000" },
  ];
  const h = matchCrash(crashValues(LOG), ev);
  assert.equal(h.length, 2); // eax and ecx
  assert.equal(h[0]!.ref, "FF00132D"); assert.equal(h[0]!.offset, 0xd0);
  assert.deepEqual(h[0]!.history.map((e) => e.op), ["spawn", "delete"]);
  assert.equal(matchCrash(crashValues(LOG), [{ at: "x", op: "spawn", ref: "FF000001", addr: "60000000" }]).length, 0);
});
