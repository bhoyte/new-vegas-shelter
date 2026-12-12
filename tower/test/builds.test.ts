// Offline tests for tower/src/builds.ts (36 non-cookie-cutter Sign × Aspect SPECIAL/Trait/Skill/Perk packages)
import test from "node:test";
import assert from "node:assert/strict";
import { SIGN_IDS } from "../src/persona.ts";
import {
  COMBAT_SKILLS,
  FNV_PERKS,
  FNV_TRAITS,
  SIGN_BUILDS,
  SKILL_IDS,
  SPECIAL_KEYS,
  buildPersonaLine,
  formatBuildSheet,
  listBuildPackages,
  rollBuild,
} from "../src/builds.ts";
import { CharacterMemory } from "../src/memory-db.ts";

test("builds: all 12 signs have 40-pt base SPECIAL, 3 valid aspects, real FNV EditorIDs, and combat-skill variety", () => {
  const pkgs = listBuildPackages();
  assert.equal(pkgs.length, 12);

  for (const id of SIGN_IDS) {
    const cat = SIGN_BUILDS[id];
    assert.ok(cat, `catalog exists for ${id}`);
    const baseSum = SPECIAL_KEYS.reduce((acc, k) => acc + cat.baseSpecial[k], 0);
    assert.equal(baseSum, 40, `${id} baseSpecial sums to 40 (got ${baseSum})`);
    assert.equal(cat.aspects.length, 3, `${id} has 3 distinct aspects`);

    const combatDomains = new Set<string>();
    const aspectIds = new Set<string>();
    for (const asp of cat.aspects) {
      assert.ok(!aspectIds.has(asp.id), `unique aspect id ${asp.id}`);
      aspectIds.add(asp.id);

      const shiftSum = SPECIAL_KEYS.reduce((acc, k) => acc + (asp.specialShift[k] ?? 0), 0);
      assert.equal(shiftSum, 0, `${id}/${asp.id} specialShift is zero-sum (got ${shiftSum})`);

      assert.ok(asp.traits.length >= 1 && asp.traits.length <= 2, `${id}/${asp.id} has 1-2 traits`);
      for (const t of asp.traits) assert.ok(FNV_TRAITS[t], `unknown trait EditorID ${t} in ${id}/${asp.id}`);

      assert.equal(asp.tagSkills.length, 3, `${id}/${asp.id} has 3 tag skills`);
      assert.equal(new Set(asp.tagSkills).size, 3, `${id}/${asp.id} tag skills are distinct`);
      for (const sk of asp.tagSkills) {
        assert.ok(SKILL_IDS.includes(sk), `valid skill ${sk}`);
        if (COMBAT_SKILLS.includes(sk)) combatDomains.add(sk);
      }

      assert.equal(asp.perks.length, 3, `${id}/${asp.id} has 3 perks`);
      for (const pk of asp.perks) assert.ok(FNV_PERKS[pk], `unknown perk EditorID ${pk} in ${id}/${asp.id}`);
    }
    assert.ok(combatDomains.size >= 2, `${id} must span >= 2 combat skills across its 3 aspects (anti-cookie-cutter), got ${[...combatDomains].join(",")}`);
  }
});

test("builds: rollBuild preserves 40-pt budget, applies real FNV traits/skills, and varies organically across seeds", () => {
  const b1 = rollBuild("deathclaw", "raider_alpha", { level: 6 });
  const b1Repeat = rollBuild("deathclaw", "raider_alpha", { level: 6 });
  assert.deepEqual(b1, b1Repeat, "deterministic for the same charId");

  // 40-pt base SPECIAL strictly respected
  const sum = SPECIAL_KEYS.reduce((acc, k) => acc + b1.baseSpecial[k], 0);
  assert.equal(sum, 40);
  assert.equal(b1.perks.length, 3, "level 6 unlocks all 3 aspect perks");

  // SmallFrame grants +1 AGI on effective special; GoodNatured shifts non-combat +5 / combat -5
  const tunnelRat = rollBuild("gecko", "scout_1", { aspect: "tunnel_rat", level: 1, jitter: false });
  assert.equal(tunnelRat.special.A, Math.min(10, tunnelRat.baseSpecial.A + 1), "SmallFrame adds +1 AGI");
  assert.equal(tunnelRat.perks.length, 2, "level 1 has 2 starter perks");

  const shepherd = rollBuild("bighorner", "medic_1", { aspect: "field_shepherd", level: 1, jitter: false });
  // GoodNatured: Medicine (+5) + tagged (+15), EnergyWeapons (-5) + tagged (+15)
  const expectedMed = 2 + 2 * shepherd.special.I + Math.ceil(shepherd.special.L / 2) + 15 + 5;
  assert.equal(shepherd.skills.Medicine, expectedMed, "exact FNV skill formula + GoodNatured bonus");

  // Multiple Deathclaws across seeds draw varied aspects & non-identical SPECIAL spreads
  const aspectsSeen = new Set<string>();
  const specialsSeen = new Set<string>();
  for (let i = 0; i < 18; i++) {
    const r = rollBuild("deathclaw", `dc_member_${i}`, { level: 4 });
    aspectsSeen.add(r.aspectId);
    specialsSeen.add(SPECIAL_KEYS.map((k) => r.special[k]).join("-"));
  }
  assert.equal(aspectsSeen.size, 3, "Deathclaw characters naturally spread across all 3 aspects");
  assert.ok(specialsSeen.size >= 6, "organic jitter keeps same-sign characters from being stat clones");

  assert.ok(buildPersonaLine(b1).includes(b1.aspectName));
  assert.ok(formatBuildSheet(b1).includes("SPECIAL (40pt base):"));
});

test("builds: CharacterMemory persists rolled build JSON and feeds it into personaBlock", () => {
  const db = new CharacterMemory(":memory:");
  try {
    db.bind("FF003001", "v19_eddie", "Eddie 'Iron'", "b1", 1000);
    const b1 = db.ensureBuild("v19_eddie", { sign: "deathclaw", aspect: "bloodhound", level: 6 }, 2000);
    assert.equal(b1.aspectId, "bloodhound");
    assert.equal(b1.sign, "deathclaw");

    // Calling ensureBuild again without changes returns exact saved build
    const b2 = db.ensureBuild("v19_eddie", { sign: "deathclaw" }, 3000);
    assert.deepEqual(b2, b1);

    const persona = db.personaBlock("FF003001");
    assert.ok(persona.some((l) => l.includes("The Deathclaw")));
    assert.ok(persona.some((l) => l.includes("Calling: Bloodhound Stalker")));
    assert.ok(persona.some((l) => l.includes("Trigger Discipline")));
  } finally {
    db.close();
  }
});
