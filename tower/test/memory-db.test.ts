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

test("memory-db: Wasteland Sign persona, mid-battle thoughts, post-battle journals, and legacy schema migration", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "nvs-mem-"));
  const dbPath = path.join(tmp, "legacy.db");
  try {
    // Create a legacy pre-persona database file without sign/bio/voice/mood columns
    const legacy = new DatabaseSync(dbPath);
    legacy.exec(`
      CREATE TABLE characters (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, role TEXT,
        alive INTEGER NOT NULL DEFAULT 1, deaths INTEGER NOT NULL DEFAULT 0,
        scars TEXT NOT NULL DEFAULT '[]', updated_at INTEGER NOT NULL
      );
      INSERT INTO characters (id, name, role, alive, deaths, scars, updated_at)
      VALUES ('ncr_vance', 'Cpl. Vance', 'a1', 1, 0, '[]', 1000);
    `);
    legacy.close();

    // Open with CharacterMemory -> must migrate cleanly and preserve existing row
    const db = new CharacterMemory(dbPath);
    try {
      const ch = db.setPersona("ncr_vance", { sign: "bighorner", bio: "Shady Sands corporal" }, 2000);
      assert.equal(ch.sign, "bighorner");
      assert.equal(ch.bio, "Shady Sands corporal");

      db.recordThought("ncr_vance", "Hold the line for the rookies.", "Stay behind the wreck!", { context: "Arena A @4s", at: 3000 });
      db.recordReflection("ncr_vance", {
        journal: "We lost Reyes by the east fence. I am not forgetting Eddie's face.",
        mood: "grieving Pvt. Reyes",
        battleId: "ff-1",
        relationships: [{ otherId: "v19_eddie", otherName: "Eddie 'Iron'", delta: -30, reason: "gunned down my squad" }],
        at: 4000,
      });

      const persona = db.personaBlock("ncr_vance");
      assert.ok(persona.some((l) => l.includes("The Bighorner")));
      assert.ok(persona.some((l) => l.includes("grieving Pvt. Reyes")));

      const recall = db.recallLines("ncr_vance");
      assert.ok(recall.some((l) => l.includes("We lost Reyes")));
      assert.ok(recall.some((l) => l.includes("Eddie 'Iron': bitter grudge (-30)")));

      // Pinned intrigue secrets stay accessible via secrets() even after many combat memories
      db.remember("ncr_vance", "Private hunch about the 188 manifest leak.", { importance: 3, kind: "secret", at: 4500 });
      for (let i = 0; i < 12; i++) db.remember("ncr_vance", `Hit log #${i}`, { importance: 2, kind: "hit", at: 5000 + i });
      const secrets = db.secrets("ncr_vance");
      assert.equal(secrets.length, 1);
      assert.match(secrets[0]!, /188 manifest leak/);
    } finally {
      db.close();
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
