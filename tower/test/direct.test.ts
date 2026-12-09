import { test } from "node:test";
import assert from "node:assert/strict";
import { planAction, executeAction, GESTURES } from "../src/direct.ts";

test("direct: planAction maps proven verbs to console commands and rejects unknown/unsafe input", () => {
  assert.deepEqual(planAction("FF001321", "draw")?.commands, ["FF001321.SetAlert 1"]);
  assert.deepEqual(planAction("FF001321", "holster")?.commands, ["FF001321.SetAlert 0"]);
  assert.deepEqual(planAction("FF001321", "gesture wave")?.commands, [`FF001321.PlayIdle ${GESTURES.wave}`]);
  assert.deepEqual(planAction("FF001321", "look [FF00132A]")?.commands, ["FF001321.Look FF00132A 1"]);
  assert.deepEqual(planAction("FF001321", "look player head")?.commands, ["FF001321.Look player 0"]);
  assert.deepEqual(planAction("FF001321", "walk_to FF00132A")?.commands, [
    "FF001321.SetLinkedReference FF00132A",
    "FF001321.AddScriptPackage DefaultTravelToLinkedPackage64",
    "FF001321.EvaluatePackage",
  ]);
  // Rejects unknown gestures, shell/console injection, bad refs
  assert.equal(planAction("FF001321", "gesture hack; qqq"), null);
  assert.equal(planAction("FF001321", "qqq"), null);
  assert.equal(planAction("badref", "draw"), null);
});

test("direct: executeAction sends planned commands in order", async () => {
  const ran: string[] = [];
  const g: any = { eval: async () => ({ ok: true }), run: async (l: string) => { ran.push(l); return { ok: true }; } };
  const s = await executeAction(g, "FF001321", "follow player");
  assert.equal(s, "FF001321 follows player");
  assert.deepEqual(ran, [
    "FF001321.SetLinkedReference player",
    "FF001321.AddScriptPackage DefaultFollowLinkedClose",
    "FF001321.EvaluatePackage",
  ]);
});
