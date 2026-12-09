// NPC direction (wiki/npc-direction.md, ADR-006): translates safe, allowlisted action verbs (from an NPC's mind
// `{thought, says, action}` or the `npc_direct` MCP tool) into proven Fallout: New Vegas console commands.
// Every gesture and verb here was live-probed against FalloutNV.exe 1.4.0.525 (2026-12-06 and 2026-12-08).
import { type Game } from "./tools.ts";

/** 9 live-proven Loose* idles (IsIdlePlaying=1 on NCR Trooper, 2026-12-08). */
export const GESTURES: Record<string, string> = {
  salute: "LooseSalute",
  wave: "LooseWaveHello",
  hands_up: "LooseHandsUpNoHarm",
  cower: "LooseCowerIdles",
  laugh: "LooseLaughAndPoint",
  angry: "LooseWildlyAngry",
  cheer: "LooseCheeringClapping",
  smoke: "LooseSmokingStanding",
  crouch_talk: "LooseCrouchTalkA",
};

const HEX8 = /^[0-9A-Fa-f]{8}$/;
function cleanTarget(raw: string | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim().replace(/^\[|\]$/g, "");
  if (s.toLowerCase() === "player" || s === "00000014") return "player";
  return HEX8.test(s) ? s.toUpperCase() : null;
}

export interface ActionPlan {
  verb: string;
  commands: string[];
  summary: string;
}

/** Parse one short action string (e.g. "gesture wave", "look FF00132A", "draw", "holster", "follow player")
 *  into exact console commands. Returns null if the action is unknown or unsafe (strict allowlist). Pure. */
export function planAction(actorRef: string, rawAction: string): ActionPlan | null {
  const ref = actorRef.trim().toUpperCase();
  if (!HEX8.test(ref)) return null;
  const parts = rawAction.trim().split(/\s+/);
  const verb = (parts[0] ?? "").toLowerCase();
  const arg = parts[1];

  if (verb === "draw") return { verb, commands: [`${ref}.SetAlert 1`], summary: `${ref} draws weapon` };
  if (verb === "holster") return { verb, commands: [`${ref}.SetAlert 0`], summary: `${ref} holsters weapon` };
  if (verb === "stop_look") return { verb, commands: [`${ref}.StopLook`], summary: `${ref} stops looking` };
  if (verb === "stop_combat") return { verb, commands: [`${ref}.StopCombat`], summary: `${ref} stops fighting` };
  if (verb === "flee") return { verb, commands: [`${ref}.ForceFlee`], summary: `${ref} flees` };

  if (verb === "look") {
    const t = cleanTarget(arg);
    if (!t) return null;
    const turn = parts[2] === "head" ? 0 : 1;
    return { verb, commands: [`${ref}.Look ${t} ${turn}`], summary: `${ref} looks at ${t}` };
  }
  if (verb === "gesture") {
    const g = GESTURES[(arg ?? "").toLowerCase()];
    if (!g) return null;
    return { verb, commands: [`${ref}.PlayIdle ${g}`], summary: `${ref} plays ${g}` };
  }
  if (verb === "walk_to") {
    const t = cleanTarget(arg);
    if (!t) return null;
    return {
      verb,
      commands: [`${ref}.SetLinkedReference ${t}`, `${ref}.AddScriptPackage DefaultTravelToLinkedPackage64`, `${ref}.EvaluatePackage`],
      summary: `${ref} walks to ${t}`,
    };
  }
  if (verb === "run_to") {
    const t = cleanTarget(arg);
    if (!t) return null;
    return {
      verb,
      commands: [`${ref}.SetLinkedReference ${t}`, `${ref}.AddScriptPackage DefaultTravelToLinkedPackage`, `${ref}.EvaluatePackage`],
      summary: `${ref} runs to ${t}`,
    };
  }
  if (verb === "follow") {
    const t = cleanTarget(arg);
    if (!t) return null;
    return {
      verb,
      commands: [`${ref}.SetLinkedReference ${t}`, `${ref}.AddScriptPackage DefaultFollowLinkedClose`, `${ref}.EvaluatePackage`],
      summary: `${ref} follows ${t}`,
    };
  }
  if (verb === "sandbox") {
    const t = cleanTarget(arg) ?? ref;
    return {
      verb,
      commands: [`${ref}.SetLinkedReference ${t}`, `${ref}.AddScriptPackage DefaultSandboxLinkedMarker256`, `${ref}.EvaluatePackage`],
      summary: `${ref} sandboxes near ${t}`,
    };
  }
  if (verb === "combat") {
    const t = cleanTarget(arg);
    if (!t) return null;
    return { verb, commands: [`${ref}.StartCombat ${t}`], summary: `${ref} attacks ${t}` };
  }
  return null;
}

/** Run an allowlisted action on an actor in the live game. Returns a summary or null if rejected. */
export async function executeAction(g: Game, actorRef: string, rawAction: string): Promise<string | null> {
  const plan = planAction(actorRef, rawAction);
  if (!plan) return null;
  for (const cmd of plan.commands) {
    const r = await g.run(cmd);
    if (!r.ok) throw new Error(`${cmd}: ${r.err ?? "failed"}`);
  }
  return plan.summary;
}
