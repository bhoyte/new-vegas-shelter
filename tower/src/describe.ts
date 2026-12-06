// Engine descriptions: what the game itself knows about a person, a creature or a place, as plain words for the mind.
// Engine facts first (always on, nearly free); a vision model adds looks later, once per person or place, and only
// when the engine says something changed (host 2026-12-05). Everyone is named with their id, "Powder Ganger
// [FF00132A]", so two people with one name stay two people (the raven that "detected Raven", 2026-12-04).
import { type Game, evalNum, evalStr, evalForm, refExpr } from "./tools.ts";

type Pos = { x: number; y: number; z: number };
export interface ActorFacts {
  ref: string; name: string | null; person: boolean; female: boolean | null; level: number | null;
  health: number | null; dead: boolean; weapon: string | null; weaponOut: boolean; outfit: string | null; hat: string | null;
  fighting: boolean; target: string | null; targetName: string | null; sneaking: boolean;
  pos: Pos | null;
}

const PLAYER = "00000014";
const expr = (id: string) => (id === PLAYER ? "player" : refExpr(id));
const num = (g: Game, e: string) => evalNum(g, e).catch(() => null);
const str = async (g: Game, e: string) => ((await evalStr(g, e).catch(() => null)) || null);

/** Everything the engine says about one actor right now (script commands only). */
export async function actorFacts(g: Game, id: string): Promise<ActorFacts> {
  const r = expr(id);
  const [name, type, female, level, health, dead, weapon, out, outfit, hat, fighting, sneaking, x, y, z] = await Promise.all([
    str(g, `GetName ${r}`), num(g, `GetType (${r}.GetBaseObject)`), num(g, `${r}.GetIsSex Female`), num(g, `${r}.GetLevel`),
    num(g, `${r}.GetHealthPercentage`), num(g, `${r}.GetDead`), str(g, `GetName (${r}.GetEquippedObject 5)`), num(g, `${r}.IsWeaponOut`),
    str(g, `GetName (${r}.GetEquippedObject 2)`), str(g, `GetName (${r}.GetEquippedObject 0)`), num(g, `${r}.IsInCombat`), num(g, `${r}.IsSneaking`),
    num(g, `${r}.GetPos X`), num(g, `${r}.GetPos Y`), num(g, `${r}.GetPos Z`),
  ]);
  let target: string | null = null, targetName: string | null = null;
  if (fighting === 1) {
    const t = await evalForm(g, `${r}.GetCombatTarget`).catch(() => null);
    if (t) { target = t.id; targetName = await str(g, `GetName ${expr(t.id)}`); }
  }
  const person = id === PLAYER || type === 42; // NPC_ (xNVSE FormType); creatures are 43
  return {
    ref: id, name, person, female: person && female !== null ? female === 1 : null, level, health: health === null ? null : Math.round(health * (health <= 1 ? 100 : 1)),
    dead: dead === 1, weapon, weaponOut: out === 1, outfit, hat, fighting: fighting === 1, target, targetName, sneaking: sneaking === 1,
    pos: x !== null && y !== null && z !== null ? { x, y, z } : null,
  };
}

/** "Powder Ganger [FF00132A]": the label the mind uses, never ambiguous. */
export const label = (name: string | null, ref: string) => `${name || "someone"} [${ref}]`;

const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
export function where(from: Pos | null, to: Pos | null): string {
  if (!from || !to) return "";
  const d = Math.round(Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z));
  const a = ((Math.atan2(to.x - from.x, to.y - from.y) * 180) / Math.PI + 360) % 360;
  return `${d} away to the ${COMPASS[Math.round(a / 45) % 8]}`;
}
const hurt = (h: number | null) => (h === null ? null : h >= 90 ? null : h >= 60 ? "lightly hurt" : h >= 30 ? "badly hurt" : "near death");

/** One actor as plain words. Pure. */
export function actorLine(f: ActorFacts, from?: Pos | null, rel?: string | null): string {
  if (f.dead) return `${label(f.name, f.ref)}, dead${from ? `, ${where(from, f.pos)}` : ""}`;
  const who = f.person ? (f.female === true ? "a woman" : f.female === false ? "a man" : "a person") : "a creature";
  const gear = [f.outfit && `in ${f.outfit}`, f.hat && `wearing ${f.hat}`, f.weapon && `${f.weaponOut ? "holding" : "carrying"} a ${f.weapon}${f.weaponOut ? "" : " (holstered)"}`].filter(Boolean).join(", ");
  const state = [hurt(f.health), f.sneaking ? "crouched" : null, f.fighting ? (f.targetName ? `fighting ${label(f.targetName, f.target!)}` : "in a fight") : null].filter(Boolean).join(", ");
  return [`${label(f.name, f.ref)}, ${who}${gear ? ` ${gear}` : ""}`, state, rel, from ? where(from, f.pos) : null].filter(Boolean).join("; ");
}

/** What would make a fresh look worth it: changes here mean the cached (vision) description is out of date. Pure. */
export const signature = (f: ActorFacts) => [f.dead ? "dead" : "alive", f.weapon ?? "-", f.outfit ?? "-", f.hat ?? "-", hurt(f.health) ?? "healthy"].join("|");

/** How the observer's faction stands with the other's: vanilla GetFactionRelation (0 neutral, 1 enemy, 2 ally, 3 friend). */
export async function relation(g: Game, observer: string, other: string): Promise<string | null> {
  const v = await num(g, `${expr(observer)}.GetFactionRelation ${expr(other)}`);
  return v === 1 ? "an enemy" : v === 2 ? "an ally" : v === 3 ? "a friend" : null;
}

export interface PlaceFacts { cell: string | null; inside: boolean | null; hour: number | null; weather: string | null; light: number | null; around: string[];
  /** Outside: where it is from the nearest map marker, "north-east of Goodsprings" (null inside or with no markers). */
  near?: string | null }

// ---- landmarks (host 2026-12-05: "the cardinal direction from the nearest landmark") ------------------------------
// The game's map markers, read from FalloutNV.esm once by tools/places/map-markers.py into tower/data/map-markers.json.
export interface Landmark { name: string; type: string; x: number; y: number; z: number; world: string | null }
let landmarks: Landmark[] = [];
export function setLandmarks(l: Landmark[]) { landmarks = l; }
const DIRS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
const AT = 600; // closer than this to a marker: "at" it
/** Towns and camps: within this far of their marker it's "in Goodsprings" (host 2026-12-05), not a direction. The
 *  marker types can't tell a town from a shack (Goodsprings is an "encampment" like Neil's Shack), so they're named.
 *  Radii are first guesses: Doc Mitchell's porch is 2,500 from the Goodsprings marker. */
export const TOWNS: Record<string, number> = {
  "Goodsprings": 3000, "Primm": 3000, "Nipton": 2500, "Novac": 2500, "Sloan": 2000, "Nelson": 2000, "Camp Searchlight": 3000,
  "Boulder City": 3000, "Bitter Springs": 2500, "Jacobstown": 2500, "Camp Forlorn Hope": 2000, "Mojave Outpost": 2000,
  "Camp McCarran": 4000, "Camp Golf": 2500, "Hoover Dam": 4000, "Nellis Air Force Base": 5000, "188 Trading Post": 1500,
  "Cottonwood Cove": 2500, "Red Rock Canyon": 3000, "Gibson Scrap Yard": 1500,
};
/** "in Goodsprings", "north-east of Goodsprings", "at Goodsprings Source", or null: inside a town's radius it's the
 *  town; otherwise the nearest marker in the same worldspace. Pure. */
export function nearLandmark(list: Landmark[], world: string | null, p: { x: number; y: number }, towns: Record<string, number> = TOWNS): string | null {
  let town: Landmark | null = null, td = Infinity;
  for (const m of list) {
    if (world && m.world && m.world !== world) continue;
    const r = towns[m.name], d = Math.hypot(m.x - p.x, m.y - p.y);
    if (r !== undefined && d <= r && d < td) { td = d; town = m; }
  }
  if (town) return `in ${town.name}`;
  let best: Landmark | null = null, bd = Infinity;
  for (const m of list) {
    if (world && m.world && m.world !== world) continue;
    const d = Math.hypot(m.x - p.x, m.y - p.y);
    if (d < bd) { bd = d; best = m; }
  }
  if (!best) return null;
  if (bd < AT) return `at ${best.name}`;
  const a = ((Math.atan2(p.x - best.x, p.y - best.y) * 180) / Math.PI + 360) % 360; // headings: 0 = north (+y), clockwise
  return `${DIRS[Math.round(a / 45) % 8]} of ${best.name}`;
}

/** The place around an actor: cell, time, weather, light, and the named things within `radius` (no actors). */
export async function placeFacts(g: Game, id: string, radius = 800): Promise<PlaceFacts> {
  const r = expr(id);
  const [cell, inside, hour, weather, light] = await Promise.all([str(g, `GetName (${r}.GetParentCell)`), num(g, `${r}.IsInInterior`),
    num(g, "GameHour"), str(g, "GetEditorID (GetCurrentWeather)"), num(g, `${r}.GetActorLightAmount`)]);
  // JIP GetRefs around this actor: form type 0 = any, depth 1 = its cell and the ones next to it
  const list = `(${r}.GetRefs 0 1 0 ${radius})`;
  const n = Math.min(80, (await num(g, `ar_Size ${list}`)) ?? 0);
  const names: string[] = [];
  for (let i = 0; i < n; i++) {
    const f = await evalForm(g, `${list}[${i}]`).catch(() => null);
    if (!f || f.type === 0x3b || f.type === 0x3c) continue; // actors are described as people, not scenery
    const nm = await str(g, `GetName ${expr(f.id)}`);
    if (nm) names.push(nm);
  }
  const counts = new Map<string, number>();
  for (const nm of names) counts.set(nm, (counts.get(nm) ?? 0) + 1);
  const around = [...counts].map(([nm, c]) => (c > 1 ? `${c} x ${nm}` : nm));
  let near: string | null = null;
  if (inside === 0 && landmarks.length) {
    const [x, y, w] = await Promise.all([num(g, `${r}.GetPos X`), num(g, `${r}.GetPos Y`), evalForm(g, `${r}.GetParentWorldspace`).catch(() => null)]);
    if (x !== null && y !== null) near = nearLandmark(landmarks, w?.id ? w.id.toUpperCase() : null, { x, y });
  }
  return { cell, inside: inside === null ? null : inside === 1, hour, weather, light, around, near };
}

/** The place as plain words. Pure. */
export function placeLine(p: PlaceFacts): string {
  const clock = p.hour === null ? null : `${String(Math.floor(p.hour)).padStart(2, "0")}:${String(Math.floor((p.hour % 1) * 60)).padStart(2, "0")}`;
  const dark = p.light === null ? null : p.light < 20 ? "dark" : p.light < 50 ? "dim" : null;
  const name = p.inside === false && p.near ? p.near : p.cell || "somewhere"; // outside, the cell is usually just "Mojave Wasteland"
  return [`${name}${p.inside === true ? " (inside)" : p.inside === false ? " (outside)" : ""}`, clock && `${clock}`,
    p.weather && `weather ${p.weather}`, dark, p.around.length ? `around you: ${p.around.slice(0, 12).join(", ")}` : null].filter(Boolean).join("; ");
}
