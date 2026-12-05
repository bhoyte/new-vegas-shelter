// describe.ts: engine facts as plain words (pure parts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { actorLine, label, placeLine, signature, where, type ActorFacts } from "../src/describe.ts";

const ganger: ActorFacts = { ref: "FF00132A", name: "Powder Ganger", person: true, female: false, level: 4, health: 35, dead: false,
  weapon: "Varmint Rifle", weaponOut: true, outfit: "Leather Armor", hat: null, fighting: true, target: "FF001323", targetName: "NCR Trooper",
  sneaking: true, pos: { x: 0, y: 900, z: 0 } };

test("describe: labels keep same-named people apart", () => {
  assert.equal(label("Raven", "0010A0F1"), "Raven [0010A0F1]");
  assert.equal(label(null, "FF000001"), "someone [FF000001]");
});

test("describe: an actor in plain words, from where the observer stands", () => {
  assert.equal(actorLine(ganger, { x: 0, y: 0, z: 0 }, "an enemy"),
    "Powder Ganger [FF00132A], a man in Leather Armor, holding a Varmint Rifle; badly hurt, crouched, fighting NCR Trooper [FF001323]; an enemy; 900 away to the north");
  assert.equal(actorLine({ ...ganger, dead: true }, { x: 0, y: 0, z: 0 }), "Powder Ganger [FF00132A], dead, 900 away to the north");
  assert.match(actorLine({ ...ganger, person: false, female: null, weapon: null, outfit: null, health: 100, sneaking: false, fighting: false }), /^Powder Ganger \[FF00132A\], a creature$/);
  assert.equal(where({ x: 0, y: 0, z: 0 }, { x: -500, y: -500, z: 0 }), "707 away to the south-west");
});

test("describe: the signature changes only when a fresh look is worth it", () => {
  assert.equal(signature(ganger), signature({ ...ganger, pos: { x: 5, y: 5, z: 5 }, sneaking: false }));
  assert.notEqual(signature(ganger), signature({ ...ganger, weapon: "Dynamite" }));
  assert.notEqual(signature(ganger), signature({ ...ganger, health: 10 }));
});

test("describe: a place in plain words", () => {
  assert.equal(placeLine({ cell: "Goodsprings", inside: false, hour: 21.5, weather: "NVWastelandClear", light: 15, around: ["2 x Barrel", "Prospector Saloon"] }),
    "Goodsprings (outside); 21:30; weather NVWastelandClear; dark; around you: 2 x Barrel, Prospector Saloon");
});
