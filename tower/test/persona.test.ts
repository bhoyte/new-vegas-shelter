// Offline tests for tower/src/persona.ts ("Born Under the Atom" Wasteland Zodiac + Combat Affect Engine)
import test from "node:test";
import assert from "node:assert/strict";
import {
  WASTELAND_SIGNS,
  SIGN_IDS,
  getSign,
  signFor,
  listSigns,
  personaLines,
  computeAffect,
  detectCombatBeat,
  newBeatTracker,
} from "../src/persona.ts";

test("persona: 12 Wasteland Signs exist, lookup tolerates display names, and signFor is deterministic", () => {
  assert.equal(SIGN_IDS.length, 12);
  assert.equal(listSigns().length, 12);
  assert.equal(getSign("deathclaw")?.name, "The Deathclaw");
  assert.equal(getSign("The Yao Guai")?.id, "yao_guai");
  assert.equal(getSign("radscorpion")?.isotope, "Strontium-90");
  assert.equal(getSign("unknown_bug"), null);

  const a = signFor("ncr_vance");
  const b = signFor("ncr_vance");
  assert.equal(a.id, b.id);

  const lines = personaLines({ sign: "bighorner", bio: "I-15 veteran", mood: "grimly focused" });
  assert.ok(lines.some((l) => l.includes("The Bighorner") && l.includes("Cobalt-60")));
  assert.ok(lines.some((l) => l.includes("I-15 veteran")));
  assert.ok(lines.some((l) => l.includes("grimly focused")));
});

test("persona: identical combat trauma produces distinct emotions across contrasting signs", () => {
  const trauma = {
    hp: 25,
    hpMax: 100,
    limbsCrippled: ["left arm"],
    dmgTaken: 75,
    hitsTaken: 5,
    hitsDealt: 1,
    kills: 0,
    alliesAlive: 2,
    alliesTotal: 4,
    enemiesAlive: 4,
    inCover: false,
  };
  const gecko = computeAffect(WASTELAND_SIGNS.gecko, trauma);
  const deathclaw = computeAffect(WASTELAND_SIGNS.deathclaw, trauma);
  const mantis = computeAffect(WASTELAND_SIGNS.mantis, trauma);

  assert.equal(gecko.emotion, "panicked");
  assert.equal(deathclaw.emotion, "furious");
  assert.equal(mantis.emotion, "wired");
  assert.ok(gecko.stress > deathclaw.stress, "Gecko feels much higher stress than Deathclaw");
  assert.ok(deathclaw.morale > gecko.morale, "Deathclaw keeps much higher morale under fire");

  // Watching a squadmate die hits high-empathy Bighorner with grief while Radscorpion turns cold/furious
  const allyLoss = {
    hp: 95, hpMax: 100, limbsCrippled: [], dmgTaken: 5, hitsTaken: 1, hitsDealt: 2, kills: 0,
    alliesAlive: 3, alliesTotal: 4, enemiesAlive: 4, inCover: true, recentAllyLost: "Pvt. Reyes",
  };
  assert.equal(computeAffect(WASTELAND_SIGNS.bighorner, allyLoss).emotion, "grieving");
  assert.equal(computeAffect(WASTELAND_SIGNS.radscorpion, allyLoss).emotion, "furious");
});

test("persona: detectCombatBeat respects priority, cooldown, and per-fighter cap", () => {
  const tr = newBeatTracker();
  const sign = WASTELAND_SIGNS.coyote;

  // 1) Scored kill triggers beat #1
  const b1 = detectCombatBeat(sign, tr, {
    alive: true, nowMs: 10_000, hp: 90, hpMax: 100, limbsCrippled: [], dmgTaken: 10,
    hitsTaken: 1, hitsDealt: 4, kills: 1, alliesAlive: 4, alliesTotal: 4, enemiesAlive: 3,
    inCover: true, lastKillerOrVictim: "Buster",
  });
  assert.equal(b1?.kind, "scored_kill");
  assert.match(b1?.eventText ?? "", /dropped Buster/);

  // 2) Inside cooldown (only 2s later): suppressed even on critical wound
  const bSuppressed = detectCombatBeat(sign, tr, {
    alive: true, nowMs: 12_000, hp: 20, hpMax: 100, limbsCrippled: [], dmgTaken: 80,
    hitsTaken: 4, hitsDealt: 4, kills: 1, alliesAlive: 4, alliesTotal: 4, enemiesAlive: 3,
    inCover: false,
  });
  assert.equal(bSuppressed, null);

  // 3) After cooldown: critical wound triggers beat #2 (and caps fighter at maxBeats=2)
  const b2 = detectCombatBeat(sign, tr, {
    alive: true, nowMs: 18_000, hp: 20, hpMax: 100, limbsCrippled: [], dmgTaken: 80,
    hitsTaken: 4, hitsDealt: 4, kills: 1, alliesAlive: 4, alliesTotal: 4, enemiesAlive: 3,
    inCover: false,
  });
  assert.equal(b2?.kind, "wounded_critical");

  // 4) Third beat even much later is suppressed by maxBeats=2
  const b3 = detectCombatBeat(sign, tr, {
    alive: true, nowMs: 40_000, hp: 20, hpMax: 100, limbsCrippled: ["head"], dmgTaken: 80,
    hitsTaken: 5, hitsDealt: 4, kills: 1, alliesAlive: 1, alliesTotal: 4, enemiesAlive: 2,
    inCover: false,
  });
  assert.equal(b3, null);
});
