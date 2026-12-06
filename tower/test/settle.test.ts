// settle.ts: has the game settled? Pure parts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { blockers, verdict, type SettleSample } from "../src/settle.ts";

const ok = (at: number, o: Partial<SettleSample> = {}): SettleSample => ({ at, state: "VAULT", fps: 60, stalledMs: 0, menuMode: 0, moving: 0, controlsOff: 0, ...o });

test("settle: each blocker named", () => {
  assert.deepEqual(blockers(ok(0)), []);
  assert.match(blockers(ok(0, { state: "LOADING" })).join(), /no save loaded/);
  assert.match(blockers(ok(0, { menuMode: 1 })).join(), /pop-up is open/);
  assert.match(blockers(ok(0, { fps: 52.4 })).join(), /frame rate 52/);
  assert.match(blockers(ok(0, { moving: 1 })).join(), /load door/);
  assert.deepEqual(blockers(ok(0, { controlsOff: null })), []); // a game without that function isn't blocked by it
});

test("settle: five clean reads in a row, close together; any blocker or gap starts the count again", () => {
  const s = [0, 2, 4, 6].map((t) => ok(t * 1000));
  assert.equal(verdict(s).settled, false);
  assert.match(verdict(s).why.join(), /4 of 5/);
  assert.equal(verdict([...s, ok(8000)]).settled, true);
  assert.equal(verdict([...s, ok(8000, { menuMode: 1 })]).settled, false);
  assert.equal(verdict([ok(0), ok(2000), ok(4000), ok(20000), ok(22000)]).streak, 2); // a long gap breaks the run
});
