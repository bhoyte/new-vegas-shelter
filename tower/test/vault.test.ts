// Vault rules (wiki/vault-rep.md): enlisting, VR, tiers, packages, candidates vs citizens,
// presence, the draft, mission results, campaigns. Run by tests/check.sh.

import { test } from "node:test";
import assert from "node:assert/strict";
import * as os from "node:os";
import * as fs from "node:fs";
import * as path from "node:path";
import { Vault, RULES, tierOf, packageFor, rollSpecial, nameplate, type Rules, type MissionEnd } from "../src/vault.ts";
import { Desk } from "../src/desk.ts";
import { STATS, type ChatMessage } from "../src/chat.ts";

const MIN = 60_000;
const mulberry = (seed: number) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const fresh = (r: Partial<Rules> = {}) => new Vault(":memory:", { ...RULES, ...r }, 0);
/** Give a dweller VR directly (tests only). */
const setVr = (v: Vault, user: string, vr: number) => v.db.prepare("UPDATE dwellers SET vr = ? WHERE user = ? AND status = 'active'").run(vr, user);
const survive = (users: string[], extra: Partial<MissionEnd["squad"][0]> = {}) => users.map((user) => ({ user, alive: true, dmg: 10, ...extra }));

test("enlist: chosen stat 8-10, others 2-7, job by stat, VR 1000, the card text", () => {
  const rnd = mulberry(7);
  for (let i = 0; i < 500; i++) {
    const st = STATS[i % 7];
    const sp = rollSpecial(st, rnd);
    for (const k of STATS) {
      if (k === st) assert.ok(sp[k] >= 8 && sp[k] <= 10, `${k}=${sp[k]}`);
      else assert.ok(sp[k] >= 2 && sp[k] <= 7, `${k}=${sp[k]}`);
    }
  }
  const seen = new Set<number>();
  for (let i = 0; i < 300; i++) seen.add(rollSpecial("S", rnd).S);
  assert.deepEqual([...seen].sort((a, b) => a - b), [8, 9, 10], "the whole 8-10 range comes up");
  const v = fresh();
  const jobs = STATS.map((st, i) => v.enlist("tw:" + i, "@V" + i, st, 0).dweller.job);
  assert.deepEqual(jobs, ["Power", "Water", "Security", "Radio", "Medical", "Food", "Salvage"]);
  const d = v.dweller("tw:0")!;
  assert.equal(d.vr, 1000);
  assert.equal(d.tier, 1);
  assert.equal(d.kind, "candidate");
  assert.match(v.card(d), /^@V0: Vault Candidate, Power\. S(8|9|10) P[2-7] E[2-7] C[2-7] I[2-7] A[2-7] L[2-7]\. VR 1000\.$/);
});

test("enlist: one dweller per viewer; a stat command again shows the card, no re-roll", () => {
  const v = fresh();
  const a = v.enlist("tw:1", "@Ann", "S", 0, mulberry(1));
  const b = v.enlist("tw:1", "@Ann", "L", 1000, mulberry(2));
  assert.equal(a.kind, "new");
  assert.equal(b.kind, "card");
  assert.equal(b.dweller.id, a.dweller.id);
  assert.deepEqual(b.dweller.special, a.dweller.special);
  assert.equal(v.active().length, 1);
  assert.throws(() => v.db.prepare("INSERT INTO dwellers (user, handle, name, kind, status, stat, vr, campaign, enlisted_at) VALUES ('tw:1','@x','x','candidate','active','S',1000,1,0)").run(), /UNIQUE/, "the database refuses a second active dweller too");
});

test("tiers every 250 VR from 1000; packages by tier; nameplates", () => {
  const cases: [number, number][] = [[1000, 1], [1249, 1], [1250, 2], [1499, 2], [1500, 3], [1750, 4], [1999, 4], [2000, 5], [9000, 5]];
  for (const [vr, t] of cases) assert.equal(tierOf(vr), t, String(vr));
  assert.deepEqual([1, 2, 3, 4, 5].map((t) => packageFor(t).name), ["Volunteer", "Scavenger", "Guard", "Regulator", "Ranger"]);
  assert.equal(nameplate("@ネオン5_Rider"), "5_Rider");
  assert.equal(nameplate("@" + "x".repeat(40)).length, 24);
  assert.equal(nameplate("@ネオン"), "Dweller");
});

test("presence: chatted in the last 15 minutes; any line counts", () => {
  const v = fresh();
  v.enlist("tw:1", "@A", "S", 0);
  assert.ok(v.present("tw:1", 15 * MIN));
  assert.ok(!v.present("tw:1", 15 * MIN + 1));
  v.noteChat("tw:1", "@A", 20 * MIN);
  assert.ok(v.present("tw:1", 30 * MIN));
  assert.ok(!v.present("tw:nobody", 0));
});

test("draft: only present viewers of one tier, longest wait first, day labor fills, nobody twice", () => {
  const v = fresh();
  for (let i = 0; i < 6; i++) v.enlist("tw:" + i, "@T1_" + i, "S", i * MIN); // T1, enlisted 0..5 min
  for (let i = 0; i < 3; i++) { v.enlist("tw:h" + i, "@T3_" + i, "P", 0); setVr(v, "tw:h" + i, 1500); } // T3
  const now = 10 * MIN;
  for (let i = 0; i < 6; i++) v.noteChat("tw:" + i, "@T1_" + i, now - 5 * MIN);
  for (let i = 0; i < 3; i++) v.noteChat("tw:h" + i, "@T3_" + i, now);
  v.noteChat("tw:4", "@T1_4", now - 16 * MIN); // went quiet: not present
  const m = v.draft({ now, size: 4 });
  assert.equal(m.tier, 1, "T1 has the most present waiting viewers");
  assert.deepEqual(m.squad.map((s) => s.user), ["tw:0", "tw:1", "tw:2", "tw:3"], "longest wait (enlist time) first");
  assert.ok(m.squad.every((s) => s.package === "Volunteer"));
  const m2 = v.draft({ now, size: 8 });
  assert.equal(m2.tier, 3, "T1 now has 1 waiting (tw:5), T3 has 3");
  const viewers = m2.squad.filter((s) => !s.dayLabor);
  assert.deepEqual(viewers.map((s) => s.user), ["tw:h0", "tw:h1", "tw:h2"]);
  assert.equal(m2.squad.length, 8);
  assert.equal(m2.squad.filter((s) => s.dayLabor).length, 5);
  assert.ok(m2.squad.filter((s) => s.dayLabor).every((s) => s.user.startsWith("labor:") && s.package === "Guard"));
  for (const s of m2.squad) assert.ok(!m.squad.some((x) => x.user === s.user && !s.dayLabor), "nobody is in two missions");
  const m3 = v.draft({ now, size: 8 });
  assert.ok(m3.aiOnly, "only tw:5 is left waiting: below 2, the mission stars AI");
  assert.equal(m3.squad.filter((s) => !s.dayLabor).length, 0);
});

test("draft order (fresh-first off): after a mission you go to the back; new enlistees count from enlist time", () => {
  const v = fresh({ freshFirstMs: 0 });
  v.enlist("tw:a", "@A", "S", 0);
  v.enlist("tw:b", "@B", "S", 1 * MIN);
  const m = v.draft({ now: 2 * MIN, size: 1, tier: 1 });
  v.apply({ mission_id: m.id, result: "success", squad: survive(["tw:a"]) }, 6 * MIN);
  v.enlist("tw:c", "@C", "S", 7 * MIN);
  for (const u of ["tw:a", "tw:b", "tw:c"]) v.noteChat(u, u, 8 * MIN);
  assert.deepEqual(v.waiting(8 * MIN).map((d) => d.user), ["tw:b", "tw:a", "tw:c"]);
});

test("tier choice: most waiting, ties to the longest wait, needs 2; max-skip guard", () => {
  const v = fresh({ maxSkip: 0 });
  const add = (u: string, vr: number, at: number) => { v.enlist(u, u, "S", at); setVr(v, u, vr); v.noteChat(u, u, 30 * MIN); };
  add("tw:a", 1000, 20 * MIN); add("tw:b", 1000, 20 * MIN);
  add("tw:c", 1300, 5 * MIN); add("tw:d", 1300, 25 * MIN);
  assert.equal(v.pickTier(30 * MIN).tier, 2, "2 v 2: T2's front viewer has waited longer");
  add("tw:e", 1000, 21 * MIN);
  assert.equal(v.pickTier(30 * MIN).tier, 1, "3 v 2: T1");
  // max-skip: T1 always has more waiting, but T3 may sit out at most 3 missions
  const g = new Vault(":memory:", { ...RULES, maxSkip: 3 }, 0);
  const add2 = (u: string, vr: number) => { g.enlist(u, u, "S", 0); setVr(g, u, vr); };
  for (let i = 0; i < 20; i++) add2("tw:t1_" + i, 1000);
  add2("tw:x", 1600); add2("tw:y", 1600);
  const tiers: number[] = [];
  for (let k = 0; k < 8; k++) {
    const now = (k + 1) * 10 * MIN;
    for (const d of g.active()) g.noteChat(d.user, d.handle, now);
    const m = g.draft({ now, size: 2 });
    tiers.push(m.tier);
    g.apply({ mission_id: m.id, result: "failed", squad: m.squad.map((s) => ({ user: s.user, alive: true })) }, now + MIN);
  }
  assert.deepEqual(tiers, [1, 1, 1, 3, 1, 1, 1, 3], "T3 runs once every 4 missions");
  assert.match(g.pickTier(90 * MIN).why, /T1 has|sat out/);
  assert.equal(fresh().pickTier(0).aiOnly, true, "empty vault: AI-only");
});

test("fresh-first (default on): viewers who haven't played in 4 h go before those who have", () => {
  assert.equal(RULES.freshFirstMs, 4 * 60 * MIN);
  assert.equal(RULES.maxSkip, 5);
  assert.equal(RULES.sessionGapMs, 2 * 60 * MIN);
  const v = new Vault(":memory:", { ...RULES, freshFirstMs: 4 * 60 * MIN }, 0);
  v.enlist("tw:old", "@Old", "S", 0);
  const m = v.draft({ now: MIN, size: 1, tier: 1 });
  v.apply({ mission_id: m.id, result: "success", squad: survive(["tw:old"]) }, 2 * MIN);
  v.enlist("tw:new", "@New", "S", 60 * MIN); // enlisted long after tw:old's mission
  for (const u of ["tw:old", "tw:new"]) v.noteChat(u, u, 61 * MIN);
  assert.deepEqual(v.waiting(61 * MIN).map((d) => d.user), ["tw:new", "tw:old"], "fresh-first");
  const host = fresh({ freshFirstMs: 0 });
  host.enlist("tw:old", "@Old", "S", 0);
  const m2 = host.draft({ now: MIN, size: 1, tier: 1 });
  host.apply({ mission_id: m2.id, result: "success", squad: survive(["tw:old"]) }, 2 * MIN);
  host.enlist("tw:new", "@New", "S", 60 * MIN);
  for (const u of ["tw:old", "tw:new"]) host.noteChat(u, u, 61 * MIN);
  assert.deepEqual(host.waiting(61 * MIN).map((d) => d.user), ["tw:old", "tw:new"], "host rule: longest since last mission");
});

test("results: +60 success, +20 failure, +20 MVP, ledger adds up, tier-up flagged", () => {
  const v = fresh();
  for (const u of ["tw:a", "tw:b", "tw:c"]) v.enlist(u, "@" + u.slice(3), "S", 0);
  setVr(v, "tw:c", 1240);
  let m = v.draft({ now: 1, size: 3, tier: 1 });
  const a = v.apply({ mission_id: m.id, result: "success", caps: 40, squad: [
    { user: "tw:a", alive: true, dmg: 100, obj_actions: 2, kills: 1 }, // 300: MVP
    { user: "tw:b", alive: true, dmg: 250, obj_actions: 0, kills: 4 }, // 250
    { user: "tw:c", alive: true, dmg: 0 } ] }, 2);
  assert.equal(a.mvp, "tw:a");
  assert.deepEqual(a.changes.map((c) => [c.user, c.delta, c.after]), [["tw:a", 80, 1080], ["tw:b", 60, 1060], ["tw:c", 60, 1300]]);
  assert.equal(a.changes[2].tierUp, 2);
  assert.equal(v.caps(), 40);
  m = v.draft({ now: 3, size: 2, tier: 1 });
  const f = v.apply({ mission_id: m.id, result: "failed", squad: survive(["tw:a", "tw:b"], { dmg: 0 }) }, 4);
  assert.equal(f.mvp, null, "nobody scored: no MVP");
  assert.deepEqual(f.changes.map((c) => c.delta), [20, 20]);
  const sum = (v.ledger("tw:a") as any[]).reduce((s, l) => s + l.delta, 0);
  assert.equal(sum, v.dweller("tw:a")!.vr, "ledger sums to VR");
  assert.equal(v.dweller("tw:a")!.missions, 2);
});

test("results: candidate killed loses dweller and VR, may enlist again at 1000; citizen downed is recovered at +0", () => {
  const v = fresh();
  v.enlist("tw:cand", "@Cand", "S", 0);
  v.setMember("tw:cit", true, "@Cit");
  v.enlist("tw:cit", "@Cit", "E", 0);
  assert.equal(v.dweller("tw:cit")!.kind, "citizen");
  setVr(v, "tw:cand", 1400);
  setVr(v, "tw:cit", 1400);
  const m = v.draft({ now: 1, size: 2, tier: 2 });
  const a = v.apply({ mission_id: m.id, result: "success", squad: [{ user: "tw:cand", alive: false, dmg: 900 }, { user: "tw:cit", alive: false, dmg: 50 }] }, 2);
  assert.equal(a.mvp, null, "MVP goes to survivors only");
  assert.deepEqual(a.changes.map((c) => [c.outcome, c.delta, c.after]), [["killed", -1400, 0], ["recovered", 0, 1400]]);
  assert.equal(v.dweller("tw:cand"), null);
  assert.equal(v.dweller("tw:cit")!.vr, 1400);
  const again = v.enlist("tw:cand", "@Cand", "L", 3);
  assert.equal(again.kind, "new");
  assert.equal(again.dweller.vr, 1000);
  assert.equal(again.dweller.job, "Salvage");
});

test("results: idempotent, unknown seats untouched, day labor earns nothing, bobbleheads citizen-only max 10", () => {
  const v = fresh();
  v.enlist("tw:a", "@A", "S", 0);
  v.setMember("tw:b", true);
  v.enlist("tw:b", "@B", "P", 0);
  v.enlist("tw:c", "@C", "E", 0);
  v.db.prepare("UPDATE dwellers SET p = 10, s = 9 WHERE user = 'tw:b'").run();
  const m = v.draft({ now: 1, size: 5, tier: 1 });
  const labor = m.squad.filter((s) => s.dayLabor).map((s) => s.user);
  const end: MissionEnd = { mission_id: m.id, result: "success", squad: [...survive(["tw:a", "tw:b"]), ...labor.map((user) => ({ user, alive: true, dmg: 9999 }))],
    bobbleheads: [{ user: "tw:a", stat: "S" }, { user: "tw:b", stat: "P" }, { user: "tw:b", stat: "S" }] };
  const a = v.apply(end, 2);
  assert.ok(a.mvp === "tw:a" || a.mvp === "tw:b", "day labor is never MVP");
  assert.equal(a.changes.find((c) => c.user === "tw:c")!.outcome, "missing");
  assert.equal(v.dweller("tw:c")!.vr, 1000);
  assert.equal(v.dweller("tw:c")!.onMission, null, "missing seat released");
  assert.deepEqual(a.bobbleheads.map((b) => [b.user, b.stat, b.value]), [["tw:b", "P", 10], ["tw:b", "S", 10]]);
  assert.equal(v.dweller("tw:a")!.special.S <= 10, true);
  const vrBefore = v.dweller("tw:a")!.vr;
  const again = v.apply(end, 3);
  assert.ok(again.duplicate);
  assert.equal(v.dweller("tw:a")!.vr, vrBefore, "a second report changes nothing");
  assert.throws(() => v.apply({ ...end, mission_id: "M99999" }, 4), /no such mission/);
});

test("abort releases the squad with no VR change; a restart aborts a mission left drafted and keeps presence", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-"));
  const file = path.join(dir, "vault.db");
  let v = new Vault(file, RULES, 0);
  v.enlist("tw:a", "@A", "S", 0);
  v.enlist("tw:b", "@B", "S", 0);
  const m = v.draft({ now: MIN, size: 2 });
  assert.ok(v.abort(m.id, 2 * MIN));
  assert.equal(v.dweller("tw:a")!.onMission, null);
  assert.equal(v.dweller("tw:a")!.lastMissionAt, null, "an aborted mission doesn't use up a turn");
  const m2 = v.draft({ now: 3 * MIN, size: 2 });
  v.close();
  v = new Vault(file, RULES, 4 * MIN);
  assert.equal(v.mission(m2.id)!.status, "aborted");
  assert.equal(v.dweller("tw:b")!.onMission, null);
  assert.ok(v.present("tw:a", 4 * MIN), "presence survives a restart");
  assert.equal(v.active().length, 2);
  v.close();
});

test("campaigns: candidates retire, citizens keep VR with a fresh roll and one 40-point respec", () => {
  const v = fresh();
  v.enlist("tw:cand", "@Cand", "S", 0);
  v.setMember("tw:cit", true);
  v.enlist("tw:cit", "@Cit", "I", 0);
  v.setMember("tw:lapsed", true);
  v.enlist("tw:lapsed", "@Lapsed", "A", 0);
  v.setMember("tw:lapsed", false);
  setVr(v, "tw:cit", 1800);
  setVr(v, "tw:cand", 1800);
  assert.throws(() => v.respec("tw:cit", { S: 4, P: 4, E: 4, C: 4, I: 10, A: 10, L: 4 }), /once, between campaigns/);
  const r = v.rollover(10, mulberry(3));
  assert.deepEqual([r.retired, r.kept, r.campaign], [2, 1, 2]);
  assert.equal(v.dweller("tw:cand"), null);
  assert.equal(v.dweller("tw:lapsed"), null, "lapsed membership: treated as a candidate (open question)");
  const c = v.dweller("tw:cit")!;
  assert.equal(c.vr, 1800);
  assert.equal(c.campaign, 2);
  assert.ok(c.special.I >= 8 && c.respecOpen);
  assert.throws(() => v.respec("tw:cit", { S: 10, P: 10, E: 10, C: 10, I: 1, A: 1, L: 1 }), /add up to 40/);
  assert.throws(() => v.respec("tw:cit", { S: 11, P: 5, E: 5, C: 5, I: 5, A: 5, L: 4 }), /1\.\.10/);
  const after = v.respec("tw:cit", { S: 4, P: 4, E: 4, C: 4, I: 10, A: 10, L: 4 });
  assert.equal(after.special.I, 10);
  assert.throws(() => v.respec("tw:cit", { S: 4, P: 4, E: 4, C: 4, I: 10, A: 10, L: 4 }), /once/);
  assert.equal(v.enlist("tw:cand", "@Cand", "L", 11).dweller.campaign, 2, "a retired candidate enlists fresh in the new campaign");
});

test("desk: chat line to card, spam guard, draft and result lines per platform", () => {
  const v = fresh();
  const said: [string, string, string][] = [];
  const desk = new Desk({ vault: v, say: (p, g, x) => said.push([p ?? "tw", g, x]), rnd: mulberry(5) });
  let t = 0;
  const msg = (id: string, name: string, text: string, yt = false): ChatMessage => ({ message_id: "m" + ++t, broadcaster_user_id: "b", chatter_user_id: yt ? "yt:" + id : id, chatter_user_login: name.toLowerCase(), chatter_user_name: name, message: { text }, ...(yt ? { platform: "yt" as const } : {}) });
  desk.onChat(msg("1", "Ann", "!str"), 0);
  desk.onChat(msg("1", "Ann", "!luck"), 500); // inside 1.5 s: ignored
  desk.onChat(msg("1", "Ann", "!luck"), 2000); // card
  desk.onChat(msg("1", "Ann", "!luck"), 4000); // card again inside 30 s: quiet
  desk.onChat(msg("UC2", "Bo", "!int", true), 0);
  desk.onChat(msg("3", "Cy", "hello"), 0);
  assert.equal(desk.stats.enlisted, 2);
  assert.equal(desk.stats.ignored, 1);
  assert.equal(desk.stats.cards, 1);
  assert.deepEqual(said.map((s) => s.slice(0, 2)), [["tw", "_enlist"], ["tw", "_card"], ["yt", "_enlist"]]);
  assert.match(said[0][2], /^@Ann: Vault Candidate, Power\./);
  assert.ok(v.present("tw:3", 0), "small talk counts as presence");
  said.length = 0;
  const m = desk.draftNext(10, 6);
  assert.deepEqual(said.map((s) => [s[0], s[1], s[2]]), [["tw", "Drafted, T1 Volunteer mission:", "@Ann (+4 day labor)"], ["yt", "Drafted, T1 Volunteer mission:", "@Bo (+4 day labor)"]]);
  said.length = 0;
  desk.applyEnd({ mission_id: m.id, result: "success", squad: [{ user: "tw:1", alive: true, dmg: 50 }, { user: "yt:UC2", alive: false }] }, 20);
  assert.equal(said[0][2], "Mission complete (T1). MVP @Ann · @Ann +80");
  assert.equal(said[1][2], "Mission complete (T1). Lost: @Bo (type a stat to enlist again)");
});

test("session wait (lever): a regular back after days waits from today's first line, not from their last mission", () => {
  const DAY = 24 * 60 * MIN;
  for (const [gap, want] of [[0, ["tw:reg", "tw:new"]], [120 * MIN, ["tw:new", "tw:reg"]]] as const) {
    const v = new Vault(":memory:", { ...RULES, sessionGapMs: gap }, 0);
    v.enlist("tw:reg", "@Reg", "S", 0);
    const m = v.draft({ now: MIN, size: 1, tier: 1 });
    v.apply({ mission_id: m.id, result: "success", squad: survive(["tw:reg"]) }, 2 * MIN);
    const t = 2 * DAY;
    v.enlist("tw:new", "@New", "S", t); // the newcomer types first today
    v.noteChat("tw:reg", "@Reg", t + 5 * MIN); // the regular shows up 5 min later
    assert.equal(v.sessionStart("tw:reg"), t + 5 * MIN, "a 2-day gap starts a new session");
    assert.deepEqual(v.waiting(t + 6 * MIN).map((d) => d.user), want, `gap ${gap}`);
    v.noteChat("tw:reg", "@Reg", t + 30 * MIN);
    assert.equal(v.sessionStart("tw:reg"), t + 5 * MIN, "chatting inside the gap keeps the session");
  }
});
