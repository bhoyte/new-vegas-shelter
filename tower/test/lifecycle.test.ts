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

test("crash_check: a hang (the game kept talking long after the newest crash log) is reported as one", async () => {
  const fs2 = await import("node:fs"), os2 = await import("node:os"), path2 = await import("node:path");
  const { crashCheck, Lifecycle } = await import("../src/lifecycle.ts");
  const game = fs2.mkdtempSync(path2.join(os2.tmpdir(), "nv-")), logs = path2.join(game, "Crash Logs"), stage = path2.join(game, "Data", "NVSE", "Plugins", "VaultStage");
  fs2.mkdirSync(logs, { recursive: true }); fs2.mkdirSync(stage, { recursive: true });
  const old = path2.join(logs, "CrashLogger.2026-12-06-08-57-35.log");
  fs2.writeFileSync(old, "Thread: [FNV] Main\n");
  fs2.utimesSync(old, new Date(Date.now() - 3600_000), new Date(Date.now() - 3600_000));
  fs2.writeFileSync(path2.join(stage, "vault_events.jsonl"), "");
  fs2.writeFileSync(path2.join(stage, "VaultStage.log"), "10:19:12.039 script.eval compile EXCEPTION: ar_Size (GetPointInNavMesh 1 2 3 0 600.0)\n");
  const r = crashCheck(game, new Lifecycle(game));
  assert.equal(r.file, null);
  assert.match(r.text, /hung or closed without one/);
  assert.match(r.text, /compile EXCEPTION/);
});
