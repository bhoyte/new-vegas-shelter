// Tower's tools over MCP (src/tools.ts, src/tower-tools.ts, src/mcp.ts) against a fake game. Run by tests/check.sh.

import { test } from "node:test";
import assert from "node:assert/strict";
import { handleMcp, MCP_VERSIONS } from "../src/mcp.ts";
import { buildTools, type Deps } from "../src/tower-tools.ts";
import { checkArgs, refExpr, ToolError, type Game, type EvalData, type ToolCtx } from "../src/tools.ts";
import { Vault, RULES } from "../src/vault.ts";

// A tiny world: a fence (static, no name), a chair (furniture) and Sunny (npc); the fence comes back twice from GetRefs.
const WORLD = [
  { id: "0010A001", base: "00020001", btype: 0x20, name: "<no name>", edid: "FenceWood01", pos: [10, 20, 30], dist: 300 },
  { id: "0010A002", base: "00020002", btype: 0x27, name: "Chair", edid: "", pos: [1, 2, 3], dist: 120 },
  { id: "FF00131C", base: "00030003", btype: 0x2a, name: "Sunny Smiles", edid: "SunnySmiles", pos: [5, 5, 5], dist: 80 },
];
const LIST = ["0010A001", "0010A002", "FF00131C", "0010A001"];
function fakeGame(log: string[] = []): Game {
  const byExpr = (e: string) => WORLD.find((w) => e.startsWith(refExpr(w.id)) || e.includes(refExpr(w.id)));
  const num = (n: number) => ({ ok: true, data: { type: "number", num: n } as EvalData });
  const str = (s: string) => ({ ok: true, data: { type: "string", str: s } as EvalData });
  return {
    async eval(e) {
      log.push(e);
      let m: RegExpMatchArray | null;
      if (e === "player.GetPos X") return num(100);
      if (e.startsWith("ar_Size (player.GetRefs 0 0 0 ")) return num(LIST.length);
      if ((m = e.match(/^\(player\.GetRefs 0 0 0 [\d.]+\)\[(\d+)\]$/))) {
        const id = LIST[Number(m[1])], w = WORLD.find((x) => x.id === id)!;
        return { ok: true, data: { type: "form", form_id: id, form_type: w.btype === 0x2a ? 0x3b : 0x3a } };
      }
      const w = byExpr(e);
      if (w) {
        if (e.endsWith(".GetBaseObject")) return { ok: true, data: { type: "form", form_id: w.base, form_type: w.btype } };
        if (e.startsWith("GetName ")) return str(w.name);
        if (e.startsWith("GetEditorID ")) return str(w.edid);
        if (e.endsWith(".GetDistance player")) return num(w.dist);
        if (e.endsWith(".GetDisabled")) return num(0);
        if ((m = e.match(/\.GetPos ([XYZ])$/))) return num(w.pos["XYZ".indexOf(m[1])]);
      }
      if (e === "nonsense here") return { ok: false, err: "does not compile" };
      return { ok: false, err: "does not compile" };
    },
    async run(line) { log.push("run " + line); return { ok: true }; },
  };
}

function deps(over: Partial<Deps> = {}): Deps {
  const vault = new Vault(":memory:", RULES, 0);
  vault.enlist("tw:1", "@Alpha", "L", 0);
  vault.enlist("tw:2", "@Bravo", "S", 0);
  return {
    game: fakeGame(), gameUp: () => true,
    stage: () => ({ alive: true, state: "VAULT" }), brief: () => "TOWER BRIEF test",
    events: async () => ({ last: 0, events: [] }), vault, rules: () => ({}),
    cam: { state: () => ({ mode: "normal" }), toggle: async () => "t", overhead: async () => "o", leap: async () => "l", mark: async () => ({ mark: {}, text: "m" }), marksFile: "/nonexistent/marks.jsonl", marksDir: "/nonexistent" },
    shot: async () => ({ ok: false, err: "game not in front" }), snapsDir: "/nonexistent", note: () => ({}),
    ...over,
  };
}
const HOST: ToolCtx = { by: "test", scopes: ["host", "member"] };
const call = async (body: unknown, d = deps(), ctx = HOST) => (await handleMcp(body, buildTools(d), ctx)) as any;
const tool = (name: string, args: unknown = {}, d = deps(), ctx = HOST) => call({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, d, ctx);

test("initialize: echoes a known protocol version, else offers the newest; advertises tools", async () => {
  const r = await call({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } });
  assert.equal(r.result.protocolVersion, "2025-06-18");
  assert.ok(r.result.capabilities.tools);
  assert.equal(r.result.serverInfo.name, "tower");
  const r2 = await call({ jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "1999-01-01" } });
  assert.equal(r2.result.protocolVersion, MCP_VERSIONS[0]);
});

test("notifications get no answer; unknown methods and bad requests get JSON-RPC errors", async () => {
  assert.equal(await call({ jsonrpc: "2.0", method: "notifications/initialized" }), null);
  assert.equal((await call({ jsonrpc: "2.0", id: 3, method: "nope" })).error.code, -32601);
  assert.equal((await call({ id: 4, method: "ping" })).error.code, -32600);
  assert.deepEqual((await call({ jsonrpc: "2.0", id: 5, method: "ping" })).result, {});
  const batch = await call([{ jsonrpc: "2.0", id: 6, method: "ping" }, { jsonrpc: "2.0", method: "notifications/initialized" }]);
  assert.equal(batch.length, 1);
});

test("tools/list: every tool has a description and an object schema; member callers see only member tools", async () => {
  const r = await call({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  const names = r.result.tools.map((t: any) => t.name);
  for (const n of ["tower_brief", "game_eval", "game_run", "game_player", "game_refs_near", "game_ref", "game_screenshot", "cam_mark", "cam_marks", "vault_summary", "dweller_get"]) assert.ok(names.includes(n), n);
  for (const t of r.result.tools) {
    assert.ok(t.description.length > 20, t.name);
    assert.equal(t.inputSchema.type, "object", t.name);
    assert.equal(typeof t.annotations.readOnlyHint, "boolean");
  }
  const m = await call({ jsonrpc: "2.0", id: 1, method: "tools/list" }, deps(), { by: "site", user: "tw:1", scopes: ["member"] });
  assert.deepEqual(m.result.tools.map((t: any) => t.name), ["dweller_get"]);
  assert.equal((await tool("game_eval", { expr: "player.GetPos X" }, deps(), { by: "site", user: "tw:1", scopes: ["member"] })).error.code, -32602);
});

test("game_eval: numbers, compile errors as tool errors (isError), argument checks", async () => {
  const r = await tool("game_eval", { expr: "player.GetPos X" });
  assert.equal(r.result.isError, false);
  assert.equal(r.result.content[0].text.split("\n")[0], "100");
  assert.equal(r.result.structuredContent.num, 100);
  const bad = await tool("game_eval", { expr: "nonsense here" });
  assert.equal(bad.result.isError, true);
  assert.match(bad.result.content[0].text, /does not compile/);
  const missing = await tool("game_eval", {});
  assert.equal(missing.result.isError, true);
  assert.match(missing.result.content[0].text, /missing argument: expr/);
});

test("game tools refuse while the game isn't connected; Tower tools still answer", async () => {
  const d = deps({ gameUp: () => false });
  assert.match((await tool("game_player", {}, d)).result.content[0].text, /isn't connected/);
  assert.equal((await tool("tower_brief", {}, d)).result.content[0].text, "TOWER BRIEF test");
});

test("game_run: runs the line once by default; check refuses unknown commands; saving is refused", async () => {
  const log: string[] = [];
  const d = deps({ game: fakeGame(log) });
  assert.match((await tool("game_run", { line: "nonsense here", check: true }, d)).result.content[0].text, /doesn't know/);
  assert.ok(!log.includes("run nonsense here"));
  assert.equal((await tool("game_run", { line: "nonsense here" }, d)).result.isError, false);
  assert.equal(log.filter((l) => l === "run nonsense here").length, 1);
  assert.match((await tool("game_run", { line: "save mysave" }, d)).result.content[0].text, /refused/);
});

test("game_refs_near: de-duplicated, closest first, kinds named, BuildRef exprs for runtime refs", async () => {
  const r = await tool("game_refs_near", { radius: 1000 });
  assert.equal(r.result.isError, false, r.result.content[0].text);
  const refs = r.result.structuredContent.refs;
  assert.equal(r.result.structuredContent.total, 4);
  assert.deepEqual(refs.map((x: any) => x.ref), ["FF00131C", "0010A002", "0010A001"]);
  assert.deepEqual(refs.map((x: any) => x.kind), ["npc", "furniture", "static"]);
  assert.equal(refs[0].expr, "(BuildRef 255 4892)");
  assert.equal(refs[2].name, null); // statics have no name
  assert.equal(refs[2].editorId, "FenceWood01");
  assert.deepEqual(refs[2].pos, { x: 10, y: 20, z: 30 });
  const two = await tool("game_refs_near", { radius: 1000, limit: 2 });
  assert.equal(two.result.structuredContent.refs.length, 2);
});

test("dweller_get: a viewer bound to the call only ever gets their own dweller", async () => {
  const site: ToolCtx = { by: "site", user: "tw:1", scopes: ["member"] };
  const r = await tool("dweller_get", { user: "tw:2" }, deps(), site);
  assert.equal(r.result.structuredContent.dweller.user, "tw:1");
  const host = await tool("dweller_get", { user: "tw:2" });
  assert.equal(host.result.structuredContent.dweller.user, "tw:2");
  const none = await tool("dweller_get", { user: "tw:9" });
  assert.match(none.result.content[0].text, /no active dweller/);
});

test("checkArgs: types, ranges, enums, unknown keys, defaults", () => {
  const s = { type: "object" as const, properties: { n: { type: "integer" as const, minimum: 1, maximum: 5, default: 2 }, k: { type: "string" as const, enum: ["a", "b"] } }, additionalProperties: false };
  assert.deepEqual(checkArgs(s, {}), { n: 2 });
  assert.throws(() => checkArgs(s, { n: 1.5 }), /integer/);
  assert.throws(() => checkArgs(s, { n: 9 }), /at most 5/);
  assert.throws(() => checkArgs(s, { k: "c" }), /one of/);
  assert.throws(() => checkArgs(s, { z: 1 }), /unknown argument/);
  assert.throws(() => checkArgs(s, []), ToolError);
});
