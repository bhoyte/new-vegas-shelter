# NPC perception: what the game knows about who sees whom

Started 2026-11-28 (host: "lets do npc perception, best in class"). The aim is NPCs as close to SkyrimNet's as we
can get (`now.md`, 2026-11-27): an NPC's words and choices should come from what it could plausibly know, so an
agent needs to ask the game "what does this NPC perceive right now?". This page records what the engine answers,
what we proved, and what's still out of reach.

## The tools (Tower, `tower/src/perception.ts`)
- `npc_perception {ref}`: one actor right now. Whether the game is running its senses, what it's doing (package
  editor ID, AI procedure by name, combat, fleeing, sneaking), the player (detection value, line of sight both ways,
  how far it would turn to face them), whom it detects and who detects it, combat targets and allies, light on it,
  navmesh under its feet. It answers in plain lines plus the full data.
- `npc_scene {radius, limit}`: every actor the game fully processes, closest first, with whom each detects, plus
  the player's detection state (unnoticed / caution / detected / danger; the game calls 0 "hidden", but it only means no one detects the player). It takes 1.5 s for 10 actors.
- `nav_nearest {x, y, z, max}`: the nearest navmesh point to a position, or none within `max`.
- `game_ref` now gives the package by editor ID and the procedure by name.
- **The bench** (2026-12-01, [`spikes/B-01`](spikes/B-01-perception-bench.md)): recipes that take one subject NPC through
  experiments with a second NPC as the stimulus, with checks, saved runs and NPC's-eye snapshots. `npc_packet` /
  `npc_mind` give everything one NPC knows, and a model's take on it.

All of it uses script commands only (ADR-004 rung 2): vanilla, xNVSE, JIP LN 57.30, JohnnyGuitar 5.28. No offsets
are used here.

## What we proved in game (Goodsprings, outside, daytime, 2026-11-28)
- **Only fully processed actors perceive.** These are JIP `GetActorProcessingLevel` 0 ("high process"); 10 actors
  were at that level, out to 6500 units. A disabled settler read -1, detection value -100 ("no data"), and no lists.
  So "who could know" starts with the game's own list (`GetActorsByProcessingLevel 0`).
- **Line of sight isn't detection.** Two bighorners had line of sight to the player (`GetLOS` 1) at 3872 and 6506
  units with detection values -25 and -35: they had not noticed. A raven at 2584 with line of sight had value 4,
  detected. The settler raking 1528 away went from -17 (no sight) to 42 (in sight) within a minute, then back to -13.
  Detection is a number the engine moves every few seconds. Read it as a snapshot, never as a fact that stays true.
- **Detection value** (JIP `GetDetectionValue`, the engine's `DetectionData +0x08`): > 0 detected, <= 0 not, and
  -100 means no data. `GetDetectedActors` / `GetDetectingActors` are the actor's own lists (HighProcess `+0x25C` /
  `+0x260`, the same offsets in JIP's `GameProcess.h` and the decomp's `HighProcess.h`, PDB-sourced), filtered to
  value > 0. The player appears in NPCs' "detected by" lists: the engine keeps detection data for the player too.
- **`GetDetectionLevel` reads one way only.** `player.GetDetectionLevel X` was 3 for the settler and the raven
  (both seeing the player) and 0 for a far bighorner: it reports how well X detects the player. Called the other way
  (`X.GetDetectionLevel player`) it read 0 even while X detected the player. Tower uses the player form only.
- **Vanilla `GetDetected`** agreed with the detection value (raven 1 at value 4, the settler 0 at -17, 1 at 42).
- **Procedures** (vanilla `GetCurrentAIProcedure`) follow JIP's `eProcedure` order. Seen: 7 wander (bighorners,
  raven), 46 use idle marker (the settler at a `DefaultRakingMarker`), 17 done (Easy Pete in
  `EasyPeteChairPackage8x4`). The decomp's `PACKAGE_PROCEDURE_TYPE` enum is a different, internal order: don't use it
  for script numbers.
- **Packages by editor ID** (xNVSE `GetCurrentPackage`): `GSSettlerSandbox`, `GSSettlerAAMSandbox6x16`,
  `EasyPeteChairPackage8x4`, `DefaultSandboxEditorLocation512`. These are worth more than any number: vanilla
  `GetCurrentAIPackage` gave 36 for every sandbox package and 14 for the chair package, which matches neither JIP's
  nor the decomp's package enum.
- **Light:** JIP `GetActorLightAmount` 100 on everyone in daylight, and `GetLightAmountAtPoint` 100 at the player.
  The scale and night values haven't been measured yet.
- **Navmesh** (JohnnyGuitar `GetPointInNavMesh x y z 0 <max>`): returns [x, y, z, distance] of the nearest navmesh
  point within `<max>`, or no array. Measured:
  - 0.4 under the player on the road.
  - 1001.9 from a point 1000 straight up.
  - Nothing within 50 of that point.
  - 142.6 from a point inside a rock.
  - **94.8 from the raking settler's feet:** the crop field may have no navmesh, so the settler stands off it at its
    marker. That's a guess, not checked.
  It searches loaded cells only.
- **Facing:** vanilla `GetHeadingAngle` (degrees to turn to face the target): the settler read -101.5 to the
  player. Whether the engine's detection uses a view cone wasn't tested.
- Empty JIP arrays come back as no array (`ar_Size` -1), not an empty one.
- `GetCurrentFurnitureRef` (JohnnyGuitar) returned 5.3e-318, a form ID's bits read as a number, so it's unusable
  through `script.eval`. Not used.

## Proven 2026-11-29: the detection records (VaultStage 0.4.0, Goodsprings, outside Doc Mitchell's)
- **The offsets are right.** In every pair compared in the same read, the record's `value` equaled script
  `GetDetectionValue`:
  - raven → player: -27 = -27;
  - settler → player: -31 = -31;
  - Victor → player: -35 = -35;
  - three readers → a perched raven: 86 = 86, 4 = 4 and 39 = 39.
  So the actor pointer at +0x00, the value at +0x08 and the list walk are all correct. No exceptions in the log.
- **Levels:** records with value > 0 read 3 "seen"; every one at <= 0 read 0 "lost". No 1 or 2 has been seen yet.
- **Location = the last position fix.** A seen target is placed exactly where it is (0 off).
  - A lost one keeps its old spot and drifts: a bighorner's record of a settler stayed at the same point while the
    settler walked away, 237 then 309 off.
  - The settler placed Victor 5441 off.
  - This is the "I saw you over there" data.
- **Never placed:** a record of a target the actor never located has position (0, 0, 0) and a NaN stamp. Tower
  shows these as a count, not as "73,000 units off".
- **The stamp (+0x18) is the time of the last position fix, in real-time seconds.** Over five reads about 7 s apart
  it rose by about 7 each time; the game clock rose about 215 game-seconds (timescale 30).
  - A stationary target isn't re-stamped: a perched raven kept -19.36 while seen.
  - A lost target's stamp freezes: 131.81.
  - The zero point isn't the save load (297 s after load the stamps were near 230), so it's still unknown. It may
    be a clock that pauses, or another start. Records restored from the save carry negative stamps.
  - Tower reports `staleBy`: how much older a fix is than the actor's freshest record.
- **Line of sight differs:** the record's `inLOS` was true for raven pairs where script `GetLOS` said 0. That's the
  engine's own sight flag against the script's check; which one detection uses isn't known.
- Cost: one `npc.detection` call is a single main-thread read of up to 2 × 64 records; `npc_perception` with names
  and positions answers in 1-2 s.

## Bench battery 1 (2026-12-01, two spawned settlers at Doc Mitchell's porch, VaultStage 0.5.0)
Runs in `tower/data/bench/`: `20261202-035441-sight-ladder`, `-035953-view-cone`, `-040539-light`, `-040758-sneak`,
`-041210-memory`, after `selftest` passed (`-035410`). Subject held on the porch steps facing east; the player
undetectable. One sample a second; 3 trials per arm.

**What held:**
- **Detection is instant and follows line of sight.** In sight, the value is there on the first sample after a move
  and stays flat; out of sight it drops below 0 within a second. No ramp-up was seen at any distance.
- **The value falls with distance (in sight, standing):**

  | Distance | Value (3 trials) | Record |
  | ---: | :--- | :--- |
  | 250 | 91, 91, 98 | level 3, 0 off |
  | 500 | 77, 77, 79 (98 at noon light in the memory run) | level 3, 0 off |
  | 2000 | 13 (trial 1, in sight; trials 2-3 lost sight) | level 3, 0 off |
  | 4000 | -29, -29, -30 (in sight, not detected) | level 0 |

  So in daylight a standing NPC is seen somewhere between 2000 and 4000; 2000 is close to the edge.
- **Lost = level 0, frozen.** The moment sight is lost the record drops to level 0, the value goes negative, and the
  believed position and the stamp freeze where it was last seen. Memory run: moved 2500 behind the subject, the
  record placed it 3000 off (its old spot) with the same stamp for all 60 s, in all 3 trials. Nothing decayed in 60 s.
- **The stamp is game time in seconds, of the last sighting** (it climbs about 1 a second while in sight, then stops).
- **Both NPCs read each other about equally** (`valueBack` 98 at 500, 113 at 250).

**What the spot spoiled (not results):**
- The porch is high. 1000 ahead the ground drops: the placed stimulus fell 250 units (z 8619 to 8369) and lost sight.
  So `light` (all at 1000) never had line of sight, and the 1000 rungs of the ladder are occluded, not far.
- `view-cone` at 750: every angle past 30 lands behind the house or down the slope; no sight at any angle after the
  first sample. Not a cone measurement.
- `sneak`: after the first `SetForceSneak 1` the stimulus stayed sneaking; `SetForceSneak 0` didn't stand it up, so
  every later "standing" arm was sneaking. Sneaking at 500 also lost sight (lower eyes behind the fence/porch line).
- The first sample after every move reads the old line of sight (true) with a value for the new spot; the next
  sample is right. Read arms from the second sample.

**Next, for these to mean something:** flat open ground with clear sight in every direction, `light` and `sneak` at a
distance that is in sight, a way to stand a sneaking actor up, and a memory watch longer than 60 s.

## Bench battery 2 (2026-12-01, site 1: open flat ground south of Goodsprings)
**Site 1:** about -72500, -5000, z 8315 (`site-` run `20261202-043411`). Surveyed with the actors: the stimulus 1000
away in 8 directions settled within 70 units of the subject's height, every placement landed exactly, and the
stimulus could see the subject from every direction. Runs: `20261202-043607-view-cone`, `-044609-light`,
`-044908-sneak`. Every arm read after a 2 s settle; 3 trials each.

**View cone: NPCs see about 90-105 degrees either side of where they face, and nothing behind.** At 1000:

| Angle off facing | 0 | 30 | 60 | 75 | 90 | 105 | 120 | 150 | 180 |
| :--- | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: | :-: |
| Right side, sight / value | yes 54 | yes 54 | yes 54 | yes 54 | yes 54 | no -18 | no -19 | no -19 | no -18 |
| Left side (-30 to -120) | yes 54 | yes 54 | yes 54 | yes 54 | yes 54 | no -19 | no -19 | | |

Identical in all 3 trials. `GetLOS` from an actor includes this cone: the stimulus behind the subject still saw the
subject (from 150-180), so the ground was clear. **Inside the cone the angle doesn't change the value**: 54 at 0 and
at 90 (trials 2-3). In trial 1 the value fell from 63 to 49 across the angles, but the light on the stimulus fell
from 90 to 77 at the same time: that was light, not angle. The edge sits between 90 and 105 (not narrowed further).

**Light lowers the value:** the stimulus straight ahead, in sight, light amount on it 100 at noon and 82 at midnight
(`GetActorLightAmount`; 82.353 = 210/255 looks like a floor):

| | 1000 | 2000 |
| :--- | :-: | :-: |
| Noon | 70, 70, 70 | 24, 24, 24 |
| Midnight | 54, 54, 54 | 15, 15, 15 |

About a quarter lower at 1000 and over a third lower at 2000. Every reading was flat for 12 s: the value is a
function of where things stand, not something that builds up.

**Value by distance at this site (noon, in sight, standing):** 500: 98, 1000: 70, 2000: 24 (sneak run, all 3 trials).

**Sneak: no data.** `SetForceSneak 1` ran on a freshly spawned, held stimulus and it never sneaked (`IsSneaking` 0 in
every "sneak" arm), so both stances read the same. In battery 1 the same command did crouch a stimulus that had
stood in place longer. Not investigated further.

## The Goodsprings tour (2026-11-29, 17:40-17:46, host walking, `tools/tour-logger.mjs`)
The host walked from Doc Mitchell's porch to the general store (Chet), out to Easy Pete, through the Pip-Boy (a
Weathered 10mm Pistol), into the schoolhouse (a fight with giant mantis nymphs) and back out. Every 3-5 s the
logger recorded the player and the three nearest NPCs. The log is in `.agent/out/tour-20261129/` (not in git).
- **An NPC that sees you places you exactly.**
  - Chet, 119 away in the store: detection 21, in sight, 0 off, for the whole conversation.
  - Easy Pete noticed the player at 306 away (value 129). At 90 away, talking, he read 154, 0 off.
- **Walking away, the fix lags, then freezes.** Pete still detected the player, but his record trailed: 82, then 198
  off. He lost the player at 2453, with his last fix 680 off. That's the "I saw you head off that way" data, and it
  behaves the way it should.
- **Line of sight still isn't noticing.** On the porch a settler 2992 away had line of sight and read -3. A raven
  noticed the player at 2636. Bighorners noticed at 2232-2612 once the player was out in the open.
- **Fights read high.** The mantis nymphs read 36-246 at 300-600 away, and their fixes trailed by 0-31 units.
- **The player record's level isn't the level.** For records of the player, `+0x04` read 0 in every read, even at
  value 154 and in sight. NPC-to-NPC records read 3 at value > 0. Tower labels from the value now ("detects" /
  "lost") and keeps the raw number as `engineLevel`. Maybe the player is tracked elsewhere; not investigated.
- **Conversations:** `MenuMode 1009` marks dialogue. The crosshair ref when it opens is the person being talked to
  (Chet, Easy Pete). What was said isn't read yet.
- **Another cell:** from inside the store, outdoor actors were still processed but read -100, with distance 3.4e38
  (FLT_MAX). Tower reports these as "elsewhere".
- **Known about the player through script:**
  - the outfit by name and editor ID (`Vault 21 Jumpsuit`, `VaultSuit21`), each slot through `GetEquippedObject`;
  - the weapon and whether it's drawn;
  - health, level, karma and caps;
  - sneaking, combat, first person;
  - the cell, the hour and the weather (`NVWastelandClear`);
  - the open menu.
  Colour isn't in the data.
- **Screenshots failed on every event:** Print Screen no longer reached the game. Fixed the same day: the screenshot
  is now a copy of the game window from the screen (`tools/cam-shot.ps1`, `now.md`).

## Toward SkyrimNet-level awareness — current state & remaining gaps (updated 2026-12-07)

Much of the original Nov 29 list is now built and proven live (Dec 2–6; details in [`detection-formula.md`](detection-formula.md) and [`now.md`](now.md)):
- **Proven sight/sound/notice formula:** `detect.ts`, `awareness.ts`, `npc_why`, `npc_awareness` (99% sample match, 12/12 sneak prediction, notice radius by Perception, creatures pass 1-2b).
- **Engine descriptions & landmarks:** `describe.ts` (sex, outfit, hat, weapon drawn/holstered, health band, crouched, combat target, faction relation, compass bearing, indoor/outdoor, 189 map markers from `FalloutNV.esm`, nearby named refs).
- **Witness & sensory memory:** `perception-log.ts` (`saw`, `noticed`, `lost_sight`, `lost_track`, `saw_change`) + `witness.ts` (`heard_shot`, `saw_death`, `heard_door` from VaultStage 0.6.0 `world.noise` / `world.death` / `world.open`), scoped to `bornAt` so reused `FF` IDs don't leak history.
- **Vision layer (member NPCs):** `vision.ts` projects targets into Tower's free camera, crops them (~$0.0002/look on GPT-6 Luna), caches by actor signature and place/dayPart, and attaches looks only to actors the NPC currently sees (honesty rule).
- **Mind & speech:** `mind.ts` + `speech.ts` + `line.ts` (above-head HUD subtitles triggered by `death > addressed > shot > new_face`, with `said` history).

### Remaining gaps to make NPCs "as aware as possible" (updated 2026-12-08)
1. **~~Overheard Tower speech (NPC-to-NPC)~~ — BUILT (2026-12-08):** `speech.ts` `onSaid` -> `witness.ts` `onTowerSpeech` broadcasts Tower-spoken lines into nearby live actors' `heard_speech` logs (earshot + cell + wall occlusion), `mind.ts` folds them into `"What you said or heard lately"`, and `speech.ts` adds a `heard_speech` cue with a `maxSpeechChain` (default 3) anti-ping-pong loop guard.
2. **~~Hits, friendly fire, activity state, crippled limbs, and corpses~~ — BUILT (2026-12-08):**
   - `witness.ts` now handles VaultStage 0.6.0 `world.hit` (throttled per pair, checks `GetFactionRelation` for friendly fire, records `"hit"` for victim + `"saw_hit"` for seeing witnesses, and triggers high-priority `hit` speech cues).
   - `describe.ts` (`actorFacts` / `actorLine`) and `perception-log.ts` (`enrich` / `line`) now include crippled limbs (`limbs[6]` <= 0), sit/sleep posture (`cSitSleepState`), and current AI activity (`GetCurrentAIProcedure`).
   - Corpse discovery (`found_corpse`): `scene.snapshot` reads `MiddleHighProcess::DeadDetectList` (`+0xC8`), `diffCorpses()` emits `found_corpse` log entries, and `speech.ts` cues `corpse`.
3. **~~Wall/room occlusion for hearing & richer scenery~~ — BUILT (2026-12-08):** `witness.ts` checks interior-cell mismatch + JIP `GetP2PRayCastRange` (`rayBlocked`) to scale effective hearing radius by `wallMult` (0.65) and annotate muffled sounds; `describe.ts` `placeFacts` batches reads and categorizes `doors`, `seating/stations` (`FURN`), and `staticHint` cover props (fences, sandbags, barricades, bar counter, jukebox, etc.).
4. **~~Vision fixes (seen Dec 6)~~ — BUILT (2026-12-08):** `server.ts` decouples vision calls from `plogTick` via an async `visionQueue`; deaths pass `urgent=true` to bypass `minGapS`; `vision.ts` anchors the prompt with engine posture (`standing|crouched|sitting|sleeping|lying dead`) + center-of-crop target disambiguation, and caches base-outfit archetype looks (`arch:<baseId>|<sig>`) for identical spawned mobs.
5. **~~Two-tier memory (SQLite)~~ — BUILT (2026-12-08):** `tower/src/memory-db.ts` (`CharacterMemory`, `node:sqlite`, `tower/data/character-memory.db`) stores persistent character profiles, death counts, nemesis scars (`ADR-006`), episodic memories, and relationships keyed by durable `charId` (with runtime `ref -> charId` binding surviving `FFxxxxxx` respawns). Automatically distills deaths, friendly-fire hits, and corpses from `plog.onAdd`, feeds `mind.ts` `packet({ longTerm })`, and is exposed via `npc_character`.
6. **~~Bulk VaultStage snapshot (`scene.snapshot`)~~ — PROVEN LIVE (2026-12-08, VaultStage 0.7.1):** 23 high-process actors read in **95 us**. Wired into `awareness.ts`, `witness.ts`, and `mind.ts`; steady-state `perception_watch` dropped from **350 ms / 149 cmds (9 actors)** to **46 ms / 1 cmd (12 actors, 132 pairs)**.
7. **~~Perception → engine-native acting~~ — BUILT & PROVEN (2026-12-08):** `npc-direction.md` Probes 3, 5, 7 proven live (9/10 `Loose*` gestures, `SetAlert`, `Look`, `DefaultSandboxLinkedMarker256`); allowlisted `tower/src/direct.ts` wired into `mind.ts` (`{thought, says, action}`), `speech.ts` (`onAction`), and `npc_direct`.
8. **~~Still unread from engine~~ — BUILT & PROVEN LIVE (2026-12-08, VaultStage 0.8.0):**
   - `nav.cover` (`nav_cover`): live loaded `NavMeshTriangle` cover bits (`0x0FBE0000`), open-edge normals, and threat-facing cover spots (~150 us across 24 navmeshes).
   - `nav.path` (`nav_path`): side-effect-free A\* reachability & shortest path over live loaded `NavMesh` triangles with cross-cell portal stitching (< 1 ms, zero actor movement).
   - `combat.cover` (`combat_cover`): live `CombatManager::pCoverMap` reservation count + every fighting actor's active `CombatProcedure` & `CombatProcedureBeInCover` state/positions (~2 us), wired into `mind.ts` `packet()` during combat.
   - `player.choice`: read-only `DialogMenu` observer (`strCurrTopicID` + `pSpeaker`) wired into `world-events.ts` and `mind.ts` `heardBy()`.

## Events spike: what was said (VaultStage 0.5.0, built 2026-11-29, proven 20:41)
The question: can Tower get each dialogue line, who said it and how, without an ESP or a hook of our own?
- **The route found:**
  - JohnnyGuitar NVSE 5.28 already hooks the engine where an NPC's response is shown (`0x7630FD`) and where the
    HUD shows a subtitle (`0x7052B8`).
  - It sends every one of its events to other plugins as an NVSE plugin message (`JohnnyMessageData.hpp`, the same
    at tag 5.28 and on master).
  - Those hooks are installed at load, whether or not a script listens.
  - So VaultStage only subscribes to the "JohnnyGuitarNVSE" messages, after every plugin has loaded (xNVSE won't
    register a listener for a plugin that isn't loaded yet). That's ADR-004 rung 3, but with no offsets and no hooks
    of our own.
- **What comes through** (`stage-protocol.md`):
  - `npc.said`: the response text, voice file, emotion and its value, the line number, and the speaker. The speaker
    is JIP `GetMenuTargetRef 1009`, the dialogue menu's partner, read on the next frame.
  - `world.subtitle`: an ambient line shown as a subtitle, with where it came from. Tower names the nearest
    processed actor as the probable speaker.
  - `actor.dying`.
  - `actor.process`: an actor starts or stops having its senses run.
- **Safety:**
  - The callback only copies the data, inside `__try`, into a queue of at most 256 entries, and returns. Events are
    written on the next main-loop frame.
  - It never takes the event lock, because a `script.run` inside the command drain could start dialogue and call
    back into it on the same thread.
  - Data of an unexpected size is dropped and logged.
- **Tower:** `tower/src/world-events.ts` keeps the last 500 entries with names, appends each to
  `tower/data/world-events.jsonl`, and serves them through the `world_events` tool.
- **The other routes, kept for later:**
  - xNVSE `CompileScript` compiles script files from `Data\NVSE\user_defined_functions\` while the game runs, so
    any script event handler (JIP `SetOnDialogTopicEventHandler`, JohnnyGuitar's `SetOn*EventHandler`, xNVSE
    `SetEventHandler`) can be used without an ESP.
  - ShowOff `TopicInfoGetResponseStrings` reads every line of a topic info.
- **Proven 2026-11-29 20:41 (host talked to Easy Pete):** every line came through word for word, in order, with
  the speaker named. For example:
  > Easy Pete: "Howdy. What can Easy Pete do for you?"
  > Easy Pete: "The one in the fancy suit seemed to be calling the shots, that's as much as I know. …"
  - Every line so far is emotion 0 (neutral) at value 50.
  - On load, `actor.process` fired once for every actor near the player (3 → 0 outside, 3 → 2 for people
    indoors).
  - No subtitle and no death came through yet: nobody muttered a line and nobody died.
  - No exceptions and nothing dropped (`vaultstage.log`).
  - Tower now reloads `world-events.jsonl` when it starts; a restart at 20:44 kept every line.
- **Not captured yet:** what the player chose to say (the topic). JohnnyGuitar sends only the NPC's side. JIP
  `SetOnDialogTopicEventHandler` works per topic, so it would need the runtime-compiled script route above.

## How it was built (VaultStage 0.4.0, 2026-11-28)
The "it last saw you by the truck" data, the best single lever for believable NPC talk. Script can't read it, so
VaultStage reads it (ADR-004 rung 3).
- **What it reads:** the command is `npc.detection` (`stage-protocol.md`); Tower's `npc_perception` shows it as
  "What it believes".
  - Each record gives the level (lost / unseen / noticed / seen), the value, line of sight, the location it holds
    for the other actor, and a timestamp.
  - Unlike JIP's lists, it includes the records with value <= 0, so "it lost track of you" shows too.
  - Tower adds how far the believed spot is from where the other actor really is.
- **Offsets** (each from two sources, in `stage/vaultstage/src/nvse_abi.h`):
  - actor process `+0x68` (decomp `MobileObject.h:24`, PDB);
  - process level `+0x28` (`BaseProcess.h:1107`);
  - the lists at HighProcess `+0x25C` / `+0x260` (`HighProcess.h:47-48`, PDB);
  - list node `{item, next}` (`BSSimpleList.h:7-8`);
  - the record, from JIP's `DetectionData` (0x24 bytes): `level +0x04`, `value +0x08`, `location +0x0C`,
    `fTimeStamp +0x18`, `inLOS +0x1E`. The decomp has the level enum only (`BaseProcess.h:425-436`).
- **Safety:**
  - The actor comes from a script expression, so no lookup address is needed.
  - Every read sits in `__try`, so a bad offset fails the command, not the game.
  - At most 64 records and 512 nodes are walked per list.
  - Tower still answers without the plugin and says "needs VaultStage 0.4.0".
- **Install:** `tools/install-vaultstage.ps1` with the game closed. It backs up the old DLL to
  `.agent/out/vaultstage-backup-*`; `-Undo` puts it back.
- **The probe** (run 2026-11-29, results above):
  1. **Values:** passed.
  2. **Position:** proven with seen ravens and bighorners. The player was in plain view on Doc Mitchell's porch, not
     sneaking, but no NPC was close: the nearest, a raven, was 562 away without line of sight, the settlers 3000+.
     So no record of the player was "seen". The game's state for that is "hidden" (no one detects you); I first
     misread it as the player being out of sight. Still to test: stand next to an NPC.
  3. **Clock:** real-time rate, zero point open.

## What the game knows that script can't reach
1. ~~Where an NPC believes a target is~~: built, see above.
2. **Hearing.** NPCs react to detection events (`DetectionEvent`: sound level, position, time, location ref; JIP
   `GameProcess.h`, the struct is 0x1C bytes). No script command reads them, so it's plugin work. Today Tower can only
   estimate "could have heard": distance, the same floor (z difference), and a doorway between them.
3. **Cover.** Navmesh triangles carry cover bits (`0x0FBE0000`, decomp `include/NavMeshTriangle.h:16`) and combat
   uses `CombatCoverMap`. No script reader exists.
4. **"Can it walk there?" without moving it.** JohnnyGuitar `PathToPoint` / `PathToRef` set a real path goal (the
   actor moves), and JIP `GetTargetUnreachable` reports a failed path after the fact. A side-effect-free query would
   need the engine's `PathingRequest` (decomp has `PathingRequest*.h`).

## Ideas this opens (not decided)
- NPC lines that name what they actually noticed ("you've been standing by that truck a while"), gated on
  detection > 0 and line of sight.
- Stealth beats on the show: chat sees the player's detection state and who's closest to noticing.
- For our own squad NPCs, perception tells the director who should react first.
