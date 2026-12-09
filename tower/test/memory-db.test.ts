import { test } from "node:test";
import assert from "node:assert/strict";
import { CharacterMemory } from "../src/memory-db.ts";
import type { LogEntry } from "../src/perception-log.ts";

test("memory-db: persistent character memory & relationships survive ref re-binding across respawns", () => {
  const db = new CharacterMemory(":memory:");
  try {
    db.bind("FF001001", "char:lucky", "Lucky Pete", "saloon_regular", 1000);
    db.bind("FF001002", "char:doc", "Doc Vance", "medic", 1000);
    db.remember("char:lucky", "Won a standoff against two Powder Gangers at Prospector Saloon.", { importance: 3, at: 2000 });
    db.relate("char:lucky", "char:doc", { otherName: "Doc Vance", delta: 35, note: "patched my leg after the raid", at: 3000 });
    db.recordDeath("char:lucky", { killer: "Cazador", scar: "limp (-1 AGI)", revived: true, at: 4000 });

    // Simulate reload / respawn with a brand new runtime FormID FF009999
    db.unbind("FF001001");
    db.bind("FF009999", "char:lucky", "Lucky Pete", "saloon_regular", 5000);

    const lines = db.recallLines("FF009999");
    assert.ok(lines.some((l) => /Past deaths: 1; lasting scars\/debuffs: limp/.test(l)));
    assert.ok(lines.some((l) => /Doc Vance: trusted ally \(\+35\)/.test(l)));
    assert.ok(lines.some((l) => /Won a standoff/.test(l)));
  } finally {
    db.close();
  }
});

test("memory-db: distillFromLog promotes deaths, friendly fire hits, and corpses into lasting memory", () => {
  const db = new CharacterMemory(":memory:");
  try {
    db.bind("FF002001", "char:guard", "Guard", "defender", 1000);
    db.bind("FF002002", "char:clumsy", "Clumsy Joe", "defender", 1000);
    const hit: LogEntry = {
      at: "2026-12-08T20:00:00.000Z", observer: "FF002001", observerName: "Guard",
      target: "FF002002", targetName: "Clumsy Joe", kind: "hit", dist: 180, bearing: "south",
      pos: { x: 0, y: 0, z: 0 }, what: { friendlyFire: true },
    };
    db.distillFromLog([hit]);
    const rels = db.relationships("char:guard");
    assert.equal(rels.length, 1);
    assert.equal(rels[0]!.otherId, "char:clumsy");
    assert.equal(rels[0]!.affinity, -25);
    assert.match(rels[0]!.note ?? "", /friendly fire/);
    assert.equal(db.episodes("char:guard").length, 1);
  } finally {
    db.close();
  }
});
