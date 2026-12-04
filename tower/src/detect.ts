// The engine's NPC detection formula, ported from fnv_decomp and confirmed in game (wiki/detection-formula.md).
//   Actor::GetDetectionLevelAgainstActor 0x008a0d10 gathers the inputs; AiFormulas::GetActorDetectedTarget 0x00642ed0
//   (decomp placeholder name ComputeDamageResult) does the arithmetic. Bench check 2026-12-02/03: 1,809 of 1,832 samples
//   within 1; sneak, light, view cone, notice radius, in-combat multiplier all predicted before running.
// Pure functions here; readInputs/readSettings talk to the game through script expressions (rung 2, no offsets).
import { type Game, evalNum, evalForm, refExpr } from "./tools.ts";

/** Game settings the formula uses, with the defaults read from the running game on 2026-12-02. */
export const DEFAULT_SETTINGS = {
  fSneakBaseValue: -35, fSneakMaxDistance: 2500, fSneakExteriorDistanceMult: 2, fSneakDistanceAttenuationExponent: 2,
  fSneakSoundsMult: 1.6, fSneakSoundLosMult: 0.1, fSneakActionMult: 2, fSneakLightMult: 1.4, fDetectionSneakLightMod: 0,
  fSneakLightMoveMult: 0.01, fSneakLightRunMult: 0.2, fSneakBootWeightBase: 12, fSneakBootWeightMult: 0.5,
  fSneakRunningMult: 1.5, fSneakSkillMult: 0.5, fSneakPerceptionSkillMin: 10, fSneakPerceptionSkillMax: 90,
  fSneakAlertMod: 0.2, fSneakSleepMod: -1, fSneakCombatMod: -0.4, fDetectionViewCone: 190,
  iSneakStartBonus: 50, iSneakLevelBonus: 5, iSneakStartBonusLevelPenatly: 10,
  fSneakNoticedMin: -20, fSneakSeenMin: 0,
};
export type Settings = typeof DEFAULT_SETTINGS;

export interface Inputs {
  dist: number;
  /** Clear line between the two (either direction). */
  los: boolean;
  /** Target inside the observer's view cone. */
  inCone: boolean;
  /** Light on the target (GetActorLightAmount: 100 daylight, ~82 floor at night outdoors). */
  light: number;
  perception: number;
  exterior: boolean;
  targetSneaking?: boolean;
  targetSneak?: number;
  targetLevel?: number;
  observerLevel?: number;
  armorPenalty?: number;
  moving?: boolean;
  running?: boolean;
  bootWeight?: number;
  actionSound?: number;
  observerInCombat?: boolean;
  observerAsleep?: boolean;
  observerBusy?: boolean;
  targetInvisible?: boolean;
}

export interface Parts { base: number; sight: number; sound: number; perception: number; sneak: number; att: number; range: number; P: number }
export type State = "seen" | "noticed" | "unaware";

export function detect(i: Inputs, s: Settings = DEFAULT_SETTINGS): { value: number; state: State; parts: Parts } {
  const range = s.fSneakMaxDistance * (i.exterior ? s.fSneakExteriorDistanceMult : 1);
  const att = Math.max((range - i.dist) / range, 0) ** s.fSneakDistanceAttenuationExponent;
  const moving = i.moving ? 1 : 0, running = i.running ? 1 : 0;
  const attSound = i.los ? att : att * s.fSneakSoundLosMult;
  const step = i.moving ? (s.fSneakBootWeightBase + s.fSneakBootWeightMult * (i.bootWeight ?? 0)) * (i.running ? s.fSneakRunningMult : 1) : 0;
  const sound = Math.max(attSound * s.fSneakSoundsMult * (Math.trunc(s.fSneakActionMult) * (i.actionSound ?? 0) + step), 0);
  const sees = i.los && i.inCone && !i.targetInvisible ? 1 : 0;
  const sight = Math.max(sees * att * (1 + moving * s.fSneakLightMoveMult + running * s.fSneakLightRunMult) * (s.fDetectionSneakLightMod + i.light) * s.fSneakLightMult, 0);
  const P = (s.fSneakPerceptionSkillMin + (s.fSneakPerceptionSkillMax - s.fSneakPerceptionSkillMin) * i.perception / 10)
    * (1 + (i.observerInCombat ? s.fSneakAlertMod : 0) + (i.observerAsleep ? s.fSneakSleepMod : 0) + (i.observerBusy ? s.fSneakCombatMod : 0));
  const tl = i.targetLevel ?? 1, ol = i.observerLevel ?? 1;
  const deduction = i.targetSneaking
    ? (i.targetSneak ?? 0) + s.iSneakLevelBonus * (tl - ol) + Math.max(s.iSneakStartBonus - tl * s.iSneakStartBonusLevelPenatly, 0) - (i.armorPenalty ?? 0)
    : 0;
  const perception = s.fSneakSkillMult * P * att, sneak = -s.fSneakSkillMult * deduction;
  const c = s.fSneakBaseValue + sound + sight + perception + sneak;
  const value = c > 0 && c < 1 ? 1 : Math.trunc(c);
  const state: State = value > s.fSneakSeenMin ? "seen" : value > s.fSneakNoticedMin ? "noticed" : "unaware";
  return { value, state, parts: { base: s.fSneakBaseValue, sight, sound, perception, sneak, att, range, P } };
}

/** Largest distance (to 1 unit) at which the inputs still reach `state`, everything else held; null if never. */
export function radius(i: Inputs, state: "seen" | "noticed", s: Settings = DEFAULT_SETTINGS): number | null {
  const ok = (d: number) => { const r = detect({ ...i, dist: d }, s).state; return state === "noticed" ? r !== "unaware" : r === "seen"; };
  const max = s.fSneakMaxDistance * (i.exterior ? s.fSneakExteriorDistanceMult : 1);
  if (!ok(0)) return null;
  let lo = 0, hi = max;
  while (hi - lo > 1) { const m = (lo + hi) / 2; if (ok(m)) lo = m; else hi = m; }
  return Math.round(lo);
}

/** Bethesda heading (degrees, 0 = +y, clockwise): how far off the observer's facing the target is. */
export function offFacing(o: { x: number; y: number; heading: number }, t: { x: number; y: number }): number {
  const a = (Math.atan2(t.x - o.x, t.y - o.y) * 180) / Math.PI;
  return ((a - o.heading + 540) % 360) - 180;
}

/** The game's current values for the settings above (unknown names keep the default). */
export async function readSettings(g: Game): Promise<Settings> {
  const out: Settings = { ...DEFAULT_SETTINGS };
  await Promise.all(Object.keys(out).map(async (k) => {
    const v = await evalNum(g, `GetNumericGameSetting "${k}"`).catch(() => null);
    if (v !== null) (out as Record<string, number>)[k] = v;
  }));
  return out;
}

export interface Live { inputs: Inputs; facing: number | null; engine: number | null; names: { observer: string | null; target: string | null }; unknown: string[]; targetInCombat?: boolean }

/** Everything the formula needs, read from the game for observer -> target. Unknowns are listed, not guessed silently. */
export async function readInputs(g: Game, observerHex: string, targetHex: string): Promise<Live> {
  const o = observerHex === "00000014" ? "player" : refExpr(observerHex);
  const t = targetHex === "00000014" ? "player" : refExpr(targetHex);
  const n = (e: string) => evalNum(g, e).catch(() => null);
  const [dist, losOT, losTO, light, per, sneak, tl, ol, sneaking, combat, interior, invis, cham, ox, oy, oh, tx, ty, engine] = await Promise.all([
    n(`${o}.GetDistance ${t}`), n(`${o}.GetLOS ${t}`), n(`${t}.GetLOS ${o}`), n(`${t}.GetActorLightAmount`),
    n(`${o}.GetAV Perception`), n(`${t}.GetAV Sneak`), n(`${t}.GetLevel`), n(`${o}.GetLevel`), n(`${t}.IsSneaking`),
    n(`${o}.IsInCombat`), n(`${o}.IsInInterior`), n(`${t}.GetAV Invisibility`), n(`${t}.GetAV Chameleon`),
    n(`${o}.GetPos X`), n(`${o}.GetPos Y`), n(`${o}.GetAngle Z`), n(`${t}.GetPos X`), n(`${t}.GetPos Y`),
    n(`${o}.GetDetectionValue ${t}`),
  ]);
  const [moving, running, tCombat] = await Promise.all([n(`${t}.IsMoving`), n(`${t}.IsRunning`), n(`${t}.IsInCombat`)]);
  const ct = combat === 1 ? await evalForm(g, `${o}.GetCombatTarget`).catch(() => null) : null;
  const busy = !!ct && !/^0+$/.test(ct.id) && ct.id.toUpperCase() !== targetHex.toUpperCase(); // in combat with someone else: fSneakCombatMod
  const unknown: string[] = [];
  const need = <T,>(v: T | null, name: string, dflt: T): T => { if (v === null) { unknown.push(name); return dflt; } return v; };
  const facing = ox !== null && oy !== null && oh !== null && tx !== null && ty !== null ? offFacing({ x: ox, y: oy, heading: oh }, { x: tx, y: ty }) : null;
  const inputs: Inputs = {
    dist: need(dist, "distance", 0),
    // GetLOS from an actor includes its own view cone (bench P2), so the clear-line test is either direction.
    los: (losOT ?? 0) === 1 || (losTO ?? 0) === 1,
    inCone: facing === null ? (losOT ?? 0) === 1 : Math.abs(facing) <= DEFAULT_SETTINGS.fDetectionViewCone / 2,
    light: need(light, "light", 100), perception: need(per, "perception", 5), exterior: !(interior === 1),
    targetSneaking: sneaking === 1, targetSneak: need(sneak, "target Sneak", 0), targetLevel: need(tl, "target level", 1),
    observerLevel: need(ol, "observer level", 1), observerInCombat: combat === 1, observerBusy: busy,
    targetInvisible: (invis ?? 0) > 0 || (cham ?? 0) > 0,
    moving: (moving ?? 0) > 0, running: (running ?? 0) > 0,
  };
  if (losOT === null && losTO === null) unknown.push("line of sight");
  unknown.push("boot weight (assumed 0)", "armor penalty (assumed 0)");
  const [on, tn] = await Promise.all([g.eval(`GetName ${o}`), g.eval(`GetName ${t}`)]);
  const nm = (r: Awaited<ReturnType<Game["eval"]>>) => (r.ok && r.data?.type === "string" ? String(r.data.str) : null);
  return { inputs, facing, engine, names: { observer: nm(on), target: nm(tn) }, unknown, targetInCombat: tCombat === 1 };
}

/** Plain-language explanation of one observer -> target pair. */
export function explain(l: Live, s: Settings = DEFAULT_SETTINGS): string {
  const i = l.inputs, r = detect(i, s), p = r.parts, f = (x: number) => (x >= 0 ? "+" : "") + x.toFixed(1);
  const who = `${l.names.observer ?? "observer"} -> ${l.names.target ?? "target"}`;
  const why = !i.inCone ? `outside its view cone (${Math.round(Math.abs(l.facing ?? 180))} deg off facing; cone is ${s.fDetectionViewCone / 2} either side)` : !i.los ? "in its view cone but no clear line (something in the way)" : i.targetInvisible ? "target invisible" : "in sight";
  const notice = radius(i, "noticed", s), seen = radius({ ...i, los: true, inCone: true }, "seen", s);
  const lines = [
    `${who}: ${r.state.toUpperCase()} (formula ${r.value}${l.engine !== null ? `, engine ${l.engine}${Math.abs(l.engine - r.value) > 1 ? " - MISMATCH" : ""}` : ""}), ${Math.round(i.dist)} apart, ${why}.`,
    `Terms: base ${p.base}, sight ${f(p.sight)} (light ${Math.round(i.light)}), sound ${f(p.sound)}, Perception ${f(p.perception)} (Perception ${i.perception}${i.observerInCombat ? (i.observerBusy ? ", in combat with someone else x0.8" : ", in combat x1.2") : ""}), sneak ${f(p.sneak)}${i.targetSneaking ? ` (target sneaking, Sneak ${i.targetSneak})` : ""}. Distance falloff ${p.att.toFixed(2)} of ${p.range}.`,
    `Thresholds: seen above ${s.fSneakSeenMin}, noticed above ${s.fSneakNoticedMin}. Noticed out to ${notice ?? "never"}; seen (if in view) out to ${seen ?? "never"}.`,
  ];
  if (l.targetInCombat) lines.push("Caution: the target is in combat. The engine scores a fighting target higher than this formula's inputs explain (seen 2026-12-03: 147 against 98 at 500); treat the formula as a floor.");
  if (l.unknown.length) lines.push(`Not read: ${l.unknown.join("; ")}.`);
  return lines.join("\n");
}
