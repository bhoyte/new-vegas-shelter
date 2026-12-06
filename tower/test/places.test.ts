import { test } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { World, siteLine } from "../src/places.ts";

// A 3 x 3 cell world: flat at 4000 except a ramp in cell 1,1 (height rises 4 per unit of x across the cell).
function makeWorld() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "places-"));
  const cells: Record<string, string> = {}, info: any[] = [];
  for (let gx = 0; gx < 3; gx++) for (let gy = 0; gy < 3; gy++) {
    const b = Buffer.alloc(33 * 33 * 2);
    for (let r = 0; r < 33; r++) for (let c = 0; c < 33; c++) b.writeInt16LE((4000 + (gx === 1 && gy === 1 ? c * 128 * 0.05 : 0)) / 4, (r * 33 + c) * 2);
    cells[`${gx},${gy}`] = b.toString("base64");
    info.push({ gx, gy, land: true, navm: 1, water: -2300, hmin: 4000, hmax: 4000, tall: 0, small: 0, trees: 0, cover: 0, doors: [], actors: gx === 2 && gy === 2 ? ["Settler"] : [], creatures: [], markers: [] });
  }
  fs.writeFileSync(path.join(dir, "world-land.json"), JSON.stringify({ world: "000DA726", unit: 4, cells }));
  fs.writeFileSync(path.join(dir, "world-cells.json"), JSON.stringify({ world: "000DA726", cells: info }));
  fs.writeFileSync(path.join(dir, "map-markers.json"), JSON.stringify([{ name: "Test Ranch", type: "settlement", x: 100, y: 100, z: 4000, world: "000DA726" }, { name: "Test Ranch Well", type: "landmark", x: 12000, y: 12000, z: 4000, world: "000DA726" }]));
  return World.load(dir)!;
}

test("ground: flat, interpolated on a ramp, null off the map", () => {
  const w = makeWorld();
  assert.equal(w.ground(2000, 2000), 4000);
  assert.ok(Math.abs(w.ground(4096 + 2048, 4096 + 100)! - (4000 + 2048 * 0.05)) < 4);
  assert.equal(w.ground(-10, 5), null);
});

test("find: exact name first, then the shortest containing it, any case", () => {
  const w = makeWorld();
  assert.equal(w.find("test ranch")!.name, "Test Ranch");
  assert.equal(w.find("well")!.name, "Test Ranch Well");
  assert.equal(w.find("nowhere"), null);
});

test("read: relief, residents, nearest marker, a line", () => {
  const w = makeWorld();
  const r = w.read(6144, 6144)!;
  assert.ok(r.relief > 0 && r.navmesh && r.dry > 6000);
  assert.equal(r.actors, 1);
  assert.match(siteLine(r), /navmesh/);
  assert.equal(w.read(100, 100), null); // the 2,000 circle runs off the map
});
