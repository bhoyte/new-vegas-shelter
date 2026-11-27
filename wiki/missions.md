# Missions: one machine, many templates

Host design 2026-11-22. Rule: **every mission is the same machine with different settings.** No per-mission scripts.
If an idea can't be expressed in the template fields, it doesn't ship (that is how CP2077 avoided story-puppetry debt).

## Shape of a mission (3-5 minutes of play)
1. **Briefing** over the Vault (overlay card: location, objective, squad of 6-8 with packages). OBS stinger covers the
   cell load.
2. **Insertion** at the location's start marker, isometric camera.
3. **Play:** the game's own AI fights. One or two **choice beats** pause for a decision.
4. **Extraction** or wipe. Results card back in the Vault: objective, MVP, VR changes, deaths, caps, bobbleheads.

## Objectives (the only four)
`clear` (kill all hostiles) · `grab` (reach a crate, carry it out) · `hold` (keep a point for N seconds) ·
`escort` (keep an NPC alive to the exit).

## Choice beats: gated by stats
- A beat offers 2-4 options. Each option may need a stat at a threshold (`[STR 8]`, `[INT 7]`, `[CHA 6]`); it is
  **unlocked if the squad's best value in that stat meets it**, and the dweller with that best value is the one who acts
  (named on screen). One option is always ungated.
- The squad picks: squad members type anything during a **30 s window**; `jev` maps each message to one of the
  unlocked options (or none under its confidence threshold); plurality wins; tie: highest VR; no votes: the ungated
  option. Day labor never votes.
- Code applies the outcome; there is no dice roll for unlocked options (the gate *is* the check). Outcomes are one of:
  `fight` (hostiles go aggressive), `bypass` (skip a section / hostiles stand down), `reward` (extra caps or a
  bobblehead chance), `ambush` (extra hostiles spawn), `trade` (spend the mission's caps for a bonus).
- As first designed, chatter text only selects an option. Reopened 2026-11-27: text made from it (censored,
  lore-accurate) is on the table ([`ADR-002`](decisions/ADR-002-models-and-viewer-text.md)).

## Template schema (data, validated)
```json
{
  "id": "t2-repconn-grab-01",
  "tier": 2,
  "location": {"cell": "<census id>", "start": "<marker>", "extract": "<marker>"},
  "objective": {"kind": "grab", "target": "<marker>", "time_limit_s": 240},
  "hostiles": [{"npc": "<census id>", "count": 6}],
  "beats": [
    {"at": "start", "prompt": "A ghoul on the catwalk waves a white rag.",
     "options": [
       {"text": "Talk him down.", "stat": "CHA", "min": 6, "outcome": "bypass"},
       {"text": "Hack the rocket-silo PA.", "stat": "INT", "min": 7, "outcome": "reward"},
       {"text": "Open fire.", "outcome": "fight"}]}
  ],
  "caps": 40,
  "lines": {"briefing": "...", "success": "...", "failure": "..."}
}
```

## LLM-written templates
- An LLM writes templates **offline, in batches**, from the census (real cells, markers, NPCs, items) and these rules.
- A validator checks every template (schema, ids exist in the census, tier difficulty budget, one ungated option per
  beat, text length, no forbidden content) before the host approves it into the pool.
- Tower shuffles the approved pool per tier, no repeat of a template within the last N missions.
- As first designed, nothing is generated live during a mission. Reopened 2026-11-27 (ADR-002).

## Difficulty by tier (starting values)
Hostile count and level from the tier; candidate-tier missions (T1-T2) tuned to be rarely lethal, so losing a dweller
is an event, not a routine.
