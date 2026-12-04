import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createBench, forward, headingTo, atLeast, type CamPose } from "../src/bench.ts";
import type { Game, EvalData } from "../src/tools.ts";
import { buildTools } from "../src/tower-tools.ts";

type P = { x: number; y: number; z: number; h: number };

// A fake Goodsprings that tracks where actors stand: PlaceAtMe makes actors, SetPos/SetAngle move them, and detection
// follows distance (seen within 1000).
function fakeGame() {
  const actors = new Map<string, P>([["00000014", { x: 0, y: 0, z: 8000, h: 0 }]]);
  let next = 0x800;
  const lines: string[] = [];
  const state = new Map<string, { disabled?: boolean; dead?: boolean }>();
  const baseOf = new Map<string, string>(); // runtime ref -> base editor id; base forms evaluate to "BASE:<editor id>"
  const form = (id: string) => ({ ok: true, data: { us: 1, type: "form", form_id: id, form_type: 0x2a } as EvalData });
  const idOf = (e: string) => {
    if (e === "player") return "00000014";
    const m = e.match(/\(BuildRef (\d+) (\d+)\)/);
    return m ? (((Number(m[1]) << 24) | Number(m[2])) >>> 0).toString(16).toUpperCase().padStart(8, "0") : e.toUpperCase();
  };
  const num = (n: number) => ({ ok: true, data: { us: 1, type: "number", num: n } as EvalData });
  const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  const game: Game & { actors: typeof actors; lines: string[] } = {
    actors, lines,
    async eval(x) {
      let m = x.match(/^(.+)\.PlaceAtMe (\w+) 1 (\d+) (\d)$/);
      if (m) {
        const id = (0xff000000 + next++).toString(16).toUpperCase();
        const pl = actors.get(idOf(m[1]!))!, f = forward(pl.h);
        actors.set(id, { x: pl.x + f.x * Number(m[3]), y: pl.y + f.y * Number(m[3]), z: pl.z, h: 0 });
        state.set(id, {});
        baseOf.set(id, m[2]!);
        return { ok: true, data: { us: 1, type: "form", form_id: id, form_type: 0x3b } as EvalData };
      }
      if ((m = x.match(/^(.+)\.GetBaseObject$/))) { const b = baseOf.get(idOf(m[1]!)); return b ? form(`BASE:${b}`) : { ok: false, err: "no" }; }
      if (/^[A-Za-z]\w*$/.test(x) && x !== "player") return form(`BASE:${x}`);
      if ((m = x.match(/^GetName (\(BuildRef \d+ \d+\))$/))) return { ok: true, data: { us: 1, type: "string", str: "Goodsprings Settler" } as EvalData };
      if ((m = x.match(/^(.+)\.GetPos ([XYZ])$/))) { const a = actors.get(idOf(m[1]!)); return a ? num(m[2] === "X" ? a.x : m[2] === "Y" ? a.y : a.z) : { ok: false, err: "no" }; }
      if ((m = x.match(/^(.+)\.GetAngle Z$/))) { const a = actors.get(idOf(m[1]!)); return a ? num(a.h) : { ok: false, err: "no" }; }
      if ((m = x.match(/^(\(BuildRef \d+ \d+\))\.(GetDistance|GetDetectionValue|GetLOS|GetHeadingAngle) (\(BuildRef \d+ \d+\))$/))) {
        const a = actors.get(idOf(m[1]!))!, b = actors.get(idOf(m[3]!))!, d = dist(a, b);
        if (m[2] === "GetDistance") return num(d);
        if (m[2] === "GetDetectionValue") return num(d < 1000 ? 40 : -25);
        if (m[2] === "GetLOS") return num(1);
        return num(0);
      }
      if (/\.(GetActorLightAmount)$/.test(x)) return num(100);
      if ((m = x.match(/^(.+)\.(GetDisabled|GetDead)$/))) { const st = state.get(idOf(m[1]!)) ?? {}; return num((m[2] === "GetDead" ? st.dead : st.disabled) ? 1 : 0); }
      if (/\.GetAV Health$/.test(x)) return num(state.get(idOf(x.split(".")[0]!))?.dead ? 0 : 100);
      if (/\.(GetActorProcessingLevel|IsSneaking|IsInCombat)$/.test(x)) return num(0);
      if (/Bogus/.test(x)) return { ok: false, err: "does not compile" };
      return { ok: true, data: { us: 1, type: "number", num: 0 } as EvalData }; // lines compile
    },
    async run(l) {
      lines.push(l);
      if (/^\w+\.MarkForDelete$/.test(l)) baseOf.delete(l.split(".")[0]!.toUpperCase());
      const k = l.match(/^(\w+)\.(Disable|Enable|MarkForDelete|Kill|Resurrect)\b/);
      if (k) {
        const id = k[1]!.toUpperCase(), st = state.get(id) ?? {};
        if (k[2] === "Disable") st.disabled = true;
        if (k[2] === "Enable") st.disabled = false;
        if (k[2] === "Kill") st.dead = true;
        if (k[2] === "Resurrect") st.dead = false;
        if (k[2] === "MarkForDelete") actors.delete(id);
        state.set(id, st);
      }
      const m = l.match(/^(\w+)\.(SetPos|SetAngle) ([XYZ]) (-?[\d.]+)$/);
      if (m) {
        const a = actors.get(m[1]!.toUpperCase());
        if (a) { if (m[2] === "SetAngle") a.h = Number(m[4]); else (a as any)[m[3]!.toLowerCase()] = Number(m[4]); }
      }
      return { ok: true };
    },
    async detection(e) {
      const me = actors.get(idOf(e))!;
      const detected = [...actors.entries()].filter(([id]) => id !== idOf(e)).map(([id, p]) => ({
        form_id: id, level: 0, value: dist(me, p) < 1000 ? 40 : -25, pos: [p.x + 5, p.y, p.z] as (number | null)[], time: 100, los: true,
      }));
      return { ok: true, data: { us: 1, process: 0, detected, detecting: [] } };
    },
  };
  return Object.assign(game, { state });
}

function setup(recipes: Record<string, unknown> = {}, plugin = "0.5.0") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bench-"));
  const recipeDir = path.join(dir, "recipes");
  fs.mkdirSync(recipeDir);
  for (const [n, r] of Object.entries(recipes)) fs.writeFileSync(path.join(recipeDir, n + ".json"), JSON.stringify(r));
  const g = fakeGame();
  const poses: CamPose[] = [];
  const shots: string[] = [];
  const bench = createBench({
    game: g, stageAlive: () => true, pluginVersion: () => plugin,
    shot: async (out) => { shots.push(out); fs.writeFileSync(out, "jpg"); return { ok: true }; },
    cam: { pose: async (p) => { poses.push(p); return "posed"; }, leap: async () => "leapt" },
    dataDir: path.join(dir, "data"), recipeDir,
  });
  return { g, bench, poses, shots, dir };
}

const SELF = {
  about: "spawn two settlers, stimulus 500 in front of the subject, read",
  needs: "0.4.0",
  steps: [
    { do: "spawn", role: "subject", base: "GSSettlerAM" },
    { do: "spawn", role: "stimulus", base: "GSSettlerAAM", dist: 600 },
    { do: "place", role: "stimulus", from: "subject", dist: 500, angle: 0 },
    { do: "face", role: "subject", toward: "stimulus" },
    { do: "marks" },
    { do: "sample", label: "near" },
    { do: "expect", field: "value", gt: 0, note: "sees it at 500" },
    { do: "expect", field: "record.off", lt: 20, note: "places it" },
    { do: "each", in: [1500, 3000], var: "d", steps: [{ do: "place", role: "stimulus", from: "subject", dist: "$d" }, { do: "sample", label: "far" }] },
    { do: "expect", field: "value", lt: 0, of: "all", label: "far", note: "not detected far away" },
    { do: "snap", label: "end" },
  ],
};

test("bench geometry: headings are clockwise from north", () => {
  assert.equal(headingTo({ x: 0, y: 0 }, { x: 0, y: 100 }), 0);
  assert.equal(headingTo({ x: 0, y: 0 }, { x: 100, y: 0 }), 90);
  assert.equal(headingTo({ x: 0, y: 0 }, { x: 0, y: -100 }), 180);
  const f = forward(90);
  assert.ok(Math.abs(f.x - 1) < 1e-9 && Math.abs(f.y) < 1e-9);
  assert.ok(atLeast("0.5.0", "0.4.0") && atLeast("0.4.0", "0.4.0") && !atLeast("0.3.9", "0.4.0") && !atLeast(null, "0.1.0"));
});

test("bench: a recipe spawns, places, samples and checks; the run is saved", async () => {
  const { g, bench, shots } = setup({ selftest: SELF });
  const r = await bench.run({ recipe: "selftest", wait: 30 });
  assert.equal(r.status, "done", r.error);
  assert.deepEqual(r.checks, { pass: 3, fail: 0 });
  assert.equal(r.samples.length, 3);
  const near = r.samples[0]!.pair;
  assert.equal(near.dist, 500);
  assert.equal(near.record!.off, 5);
  assert.deepEqual(r.samples.slice(1).map((s) => s.pair.dist), [1500, 3000]); // $d substituted
  assert.equal(r.snaps.length, 1);
  assert.equal(shots.length, 1);
  assert.equal(bench.roles().length, 2);
  const subj = bench.roles().find((x) => x.role === "subject")!;
  assert.ok(subj.marks && subj.marks.heading === 0); // faced the stimulus straight north
  assert.ok(bench.getRun(r.id)); // saved to disk
});

test("bench scene: spawning into a taken role deletes the old actor; remove, clear, kill, revive, roster", async () => {
  const { g, bench } = setup();
  let r = await bench.run({ name: "scene", wait: 30, steps: [
    { do: "spawn", role: "a", base: "GSSettlerAM" },
    { do: "spawn", role: "b", base: "GSSettlerAM", near: "a", dist: 200 },
    { do: "marks" },
    { do: "kill", role: "b" },
  ] });
  assert.equal(r.status, "done", r.error);
  const [a, b] = bench.roles().map((x) => x.ref);
  let ros = await bench.roster();
  assert.deepEqual(ros.map((x) => [x.role, x.dead, x.disabled, x.health]), [["a", false, false, 100], ["b", true, false, 0]]);
  assert.equal(Math.round(Math.hypot(ros[1]!.pos!.x - ros[0]!.pos!.x, ros[1]!.pos!.y - ros[0]!.pos!.y)), 200, "spawned by a, not the player");
  r = await bench.run({ name: "scene2", wait: 30, steps: [{ do: "revive", role: "b" }, { do: "spawn", role: "a", base: "GSSettlerAAM" }] });
  assert.equal(r.status, "done", r.error);
  assert.ok(g.lines.includes(`${a}.Disable`) && g.lines.includes(`${a}.MarkForDelete`), "the old a was deleted");
  assert.ok(g.lines.indexOf(`${a}.RemoveAllItems`) >= 0 && g.lines.indexOf(`${a}.RemoveAllItems`) < g.lines.indexOf(`${a}.MarkForDelete`), "inventory emptied before the delete (scripted-ref list crash)");
  assert.equal(g.state.get(b)!.dead, false);
  r = await bench.run({ name: "clear", wait: 30, steps: [{ do: "spawn", role: "spare1", base: "X" }, { do: "clear", prefix: "spare" }] });
  assert.equal(r.status, "done", r.error);
  assert.deepEqual(bench.roles().map((x) => x.role).sort(), ["a", "b"]);
  r = await bench.run({ name: "hide", wait: 30, steps: [{ do: "remove", role: "b", how: "disable" }, { do: "spawn", role: "c", base: "X", reuse: true }] });
  assert.ok(g.lines.includes(`${b}.Disable`) && !g.lines.includes(`${b}.MarkForDelete`));
  assert.deepEqual(bench.roles().map((x) => x.role).sort(), ["a", "c"]);
});

test("bench scene: a stale role whose id now belongs to another role is dropped, not deleted", async () => {
  const { g, bench, dir } = setup();
  let r = await bench.run({ name: "s1", wait: 30, steps: [{ do: "spawn", role: "subject", base: "GSSettlerAM" }] });
  assert.equal(r.status, "done", r.error);
  const subj = bench.roles()[0]!.ref;
  // After a game reload the saved stimulus id is stale, and the game has handed that id to the subject's new actor
  // (seen in game 2026-12-02). Tower restarts with that roles.json.
  const dataDir = path.join(dir, "data");
  fs.writeFileSync(path.join(dataDir, "roles.json"), JSON.stringify([...bench.roles(), { role: "stimulus", ref: subj, base: "GSSettlerAAM", name: null, marks: null }]));
  const bench2 = createBench({
    game: g, stageAlive: () => true, pluginVersion: () => "0.5.0",
    shot: async () => ({ ok: true }), cam: { pose: async () => "posed", leap: async () => "leapt" },
    dataDir, recipeDir: path.join(dir, "recipes"),
  });
  r = await bench2.run({ name: "s2", wait: 30, steps: [{ do: "spawn", role: "stimulus", base: "GSSettlerAAM" }] });
  assert.equal(r.status, "done", r.error);
  assert.ok(!g.lines.includes(`${subj}.MarkForDelete`), "the subject's actor was not deleted");
  const refs = bench2.roles().map((x) => x.ref);
  assert.equal(new Set(refs).size, 2, "two roles, two actors");
});

test("bench: refuses an old plugin, an unknown recipe, and a second run", async () => {
  const old = setup({ selftest: SELF }, "0.3.0");
  await assert.rejects(old.bench.run({ recipe: "selftest" }), /needs VaultStage 0.4.0; the game runs 0.3.0/);
  const { bench } = setup({ selftest: SELF, slow: { steps: [{ do: "wait", secs: 2 }] } });
  await assert.rejects(bench.run({ recipe: "nope" }), /no recipe "nope"/);
  const first = await bench.run({ recipe: "slow", wait: 0 });
  await assert.rejects(bench.run({ recipe: "selftest" }), /a run is going/);
  await bench.stop();
  const done = bench.getRun(first.id)!;
  assert.ok(done.status === "stopped" || done.status === "done");
});

test("bench: a failing step ends the run with the reason; a console line runs once and is never evaluated", async () => {
  const { g, bench } = setup();
  const evals: string[] = [];
  const ev = g.eval.bind(g);
  g.eval = async (x) => { evals.push(x); return ev(x); };
  const r = await bench.run({ name: "once", steps: [{ do: "console", line: "tdetect" }, { do: "player", detect: false }], wait: 10 });
  assert.equal(r.status, "done", r.error);
  assert.equal(g.lines.filter((l) => l === "tdetect").length, 1, "the console line ran once");
  assert.equal(g.lines.filter((l) => l === "player.SetAV Invisibility 1").length, 1, "player detect false = Invisibility, not tdetect");
  assert.deepEqual(evals, [], "nothing was evaluated as a check");
  const r2 = await bench.run({ name: "norole", steps: [{ do: "sample" }], wait: 10 });
  assert.match(r2.error!, /no role "subject"/);
});

test("bench camera: pov sits at the subject's eyes looking its way; reset puts roles back on their marks", async () => {
  const { g, bench, poses } = setup({ selftest: SELF });
  await bench.run({ recipe: "selftest", wait: 30 });
  const r = await bench.run({ name: "cam", steps: [{ do: "cam", shot: "pov" }, { do: "cam", shot: "two" }, { do: "cam", shot: "leap" }], wait: 10 });
  assert.equal(r.status, "done", r.error);
  const subj = bench.roles().find((x) => x.role === "subject")!;
  const pov = poses[0]!;
  assert.equal(pov.heading, 0);
  assert.equal(pov.z, subj.marks!.z + 118);
  assert.ok(Math.abs(pov.y - (subj.marks!.y + 25)) < 0.2); // a little forward of its face
  const two = poses[1]!;
  assert.equal(two.heading, 270); // side-on from the east, looking west at the pair
  const id = subj.ref;
  await g.run(`${id}.SetPos X 999`);
  const rs = await bench.run({ name: "reset", steps: [{ do: "reset" }], wait: 10 });
  assert.equal(rs.status, "done", rs.error);
  assert.equal(g.actors.get(id)!.x, subj.marks!.x);
});

test("bench tools are registered and report a run in plain text", async () => {
  const { g, bench } = setup({ selftest: SELF });
  const tools = buildTools({ game: g, bench, gameUp: () => true } as any);
  const ctx = { by: "test", scopes: ["host"] } as any;
  const st = await tools.call("bench_status", {}, ctx);
  assert.match(st.text, /0 roles .*1 recipes \(selftest\)/);
  const run = await tools.call("bench_run", { recipe: "selftest", wait: 30 }, ctx);
  assert.match(run.text, /selftest .*: done; checks 3 pass, 0 fail/);
  const id = (run.data as any).id;
  const res = await tools.call("bench_result", { id }, ctx);
  assert.match(res.text, /dist 3000, value -25/);
});

test("the shipped recipes (tower/bench) parse and use only known step kinds", async () => {
  const { STEP_HELP } = await import("../src/bench.ts");
  const dir = path.join(import.meta.dirname, "..", "bench");
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json"));
  assert.ok(files.length >= 6);
  const walk = (steps: any[], where: string) => {
    for (const s of steps) {
      assert.ok(s.do in STEP_HELP, `${where}: unknown step "${s.do}"`);
      if (s.do === "each") walk(s.steps ?? [], where);
    }
  };
  for (const f of files) walk(JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")).steps, f);
});
