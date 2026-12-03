# B-01: the perception bench (one NPC, a battery of experiments)

Host, 2026-12-01: no broadcasting for now. Take one NPC through a battery of perception work and build capabilities
as we need them, the way cp2077-live went from a 1v1 duel to autonomous content. All tools are on the table
(OpenRouter, Hugging Face). This spike feeds S-10 (defenders noticing attackers) and S-15 (memories built only from
what the records showed) in [`roadmap.md`](../roadmap.md). A notebook entry, not a contract.

**Status: P0 green in game (2026-12-01); batteries 1 and 2 run.** Proven: sight ladder, memory freeze, view cone, light. Sneak answered 2026-12-02 and the sight model is now a formula ([`detection-formula.md`](../detection-formula.md)). Open: hearing (sound-level values), occlusion beyond line of sight, social, threat.

## The idea
- **Two roles, two NPCs.** The *subject* perceives; the *stimulus* is what it perceives. Both are spawned copies of
  ordinary Goodsprings settlers (`GSSettlerAM`, `GSSettlerAAM`), so the work is about NPCs perceiving each other.
- **The player only carries the camera.** The bench turns the player's detection off (`tdetect`), and the camera shots
  hide the body.
- **cp2077's lab rules, adapted:**
  - roles stand on their marks;
  - Reset puts them back with full health and out of combat;
  - the scene is ours to build and tear down: spawn, remove (`Disable` + `MarkForDelete`), clear, kill, revive.
- **No in-game Lua lab here.** Tower drives everything through `script.run` / `script.eval` (rung 2) and VaultStage's
  `npc.detection` (rung 3).

## Pieces
| Piece | Where |
| :--- | :--- |
| Runner (recipes, steps, samples, checks, saved runs) | `tower/src/bench.ts` |
| Recipes | `tower/bench/*.json`; a new file shows up without a restart |
| Runs | `tower/data/bench/<time>-<name>.json` (step log, samples, world events, snapshots, checks); snapshots in `data/bench/snaps/` |
| Routes | `GET /api/bench`, `GET /api/bench/roster`, `GET /api/bench/run?id=&wait=`, `POST /api/bench/run {recipe | steps, wait}`, `POST /api/bench/stop`, `POST /api/bench/reset` |
| MCP tools | `bench_status`, `bench_roster`, `bench_run`, `bench_result`, `bench_reset`; `npc_packet`, `npc_mind` |
| Camera | `camPose` in `server.ts`: the free camera at an absolute eye pose, with `camOverhead`'s mechanics. The bench computes shots relative to the roles: `pov` (the NPC's-eye view), `closeup`, `two` (side-on), `overhead` |
| The mind | `tower/src/mind.ts`: `packet` (everything one NPC knows and nothing else) and `think` (OpenRouter: a thought and a line) |
| UI | Tower page, Perception bench. **Scene:** spawn any base into a named role (by the player or by another role), place one role relative to another, a live roster (dead, disabled, combat, held, off mark, health) with per-role POV / Close-up / Overhead / Reset / Hold / Kill-Revive / Hide / Delete, and Marks = here, Reset all, Clear scene, Hide player, Camera back, Snap (keys R and S). Every button is a one-off bench run, so it lands in the run log. Also: a top-down map, recipe buttons, the live reading, the last run with thumbnails |
| Tests | `tower/test/bench.test.ts`, `tower/test/mind.test.ts` (fake game; every shipped recipe uses only known steps) |

**Step kinds:**
- AMM-style kit: `spawn`, `remove`, `clear`, `kill`, `revive`, `place`, `face`, `marks`, `reset`, `hold`, `sneak`, `outfit`, `idle`, `package`, `time`,
  `weather`, `player`.
- Raw game access: `console` (runs once, no pre-check), `eval`.
- Measuring: `sample`, `watch`, `expect`, `snap`, `cam`, `mind`.
- Flow: `wait`, `note`, `each`.

The full list with arguments: `GET /api/bench` or `bench_status`.

**A reading** (`PairRead`) holds:
- distance;
- the subject's detection of the stimulus and the reverse;
- line of sight both ways;
- facing angle;
- the light on the stimulus;
- the subject's process level;
- whether the stimulus is sneaking and whether the subject is in combat;
- the subject's engine record of the stimulus: value, line of sight, where it believes the stimulus is, how far off
  that is, and the stamp.

## The battery
Every arm is 3 trials. Record the levers that don't move the number.

| Recipe | Question | Proven when |
| :--- | :--- | :--- |
| ~~`kit-probe`~~ | Retired 2026-12-01: it "checked" commands by running them on the player (see Results) | Its answer is in `engine-facts.md` |
| `selftest` (P0) | Spawn, place, hold, read, camera, reset all work | All checks pass twice in a row, with the pov and two-shot snapshots |
| `sight-ladder` (P1) | How detection depends on distance (250-4000) | A value curve with spread per distance |
| `view-cone` (P2) | Is there a view cone, and how wide | Value by angle |
| `light` (P3) | Noon against midnight at 1000 | Light's effect, or a recorded "no effect" |
| `sneak` (P4) | Standing against sneaking at 500 and 1000 | How much sneaking delays detection |
| `memory` (P6) | How a lost target's record decays | The believed position, value and stamp over 60 s |
| P5 occlusion, P7 hearing, P8 social, P9 threat | Need spots measured in Goodsprings first (a wall, a doorway, a hostile base) | Written once P0 and P1 are green |

## Probes the kit depends on (status 2026-12-01)
- **Known to the game:** every kit command (list in [`engine-facts.md`](../engine-facts.md)).
- **Proven by selftest and battery 1:** spawn (and spawn-replaces-old), place, face, hold, marks, reset, `tdetect`
  leaving NPC-to-NPC detection on, the `pov` / `two` / `leap` camera shots, the detection record between NPCs.
- **A held (`SetRestrained`) subject still perceives** (values and records in every run). It doesn't turn its body:
  `facing` stayed at the placement angle in the view cone.
- **Doesn't work as used:** `SetForceSneak 0` leaves a sneaking NPC crouched (held actor; untested unheld).
- **Not yet tried in game:** remove, clear, kill, revive, outfit, idle, package, weather, `mind`; whether the player
  parked at the camera spot is perceived.

## Results
**2026-12-01, first in-game runs (VaultStage 0.5.0, Goodsprings): stopped at the first failure, as the host asked.**
- `kit-probe` (`20261202-023718-kit-probe`): 1 pass, 0 fail; all 27 kit lines are known (list in
  [`engine-facts.md`](../engine-facts.md)). **But the probe is wrong as built:** `script.eval` runs what it compiles,
  so every line ran on the player. Player checked afterwards: alive, enabled, 200 health; tdetect was toggled once,
  so its real state is unknown. Reload the save rather than keep this state.
- `selftest` #1 (`20261202-023728-selftest`): **failed at step 6**, `hold subject`: "the game doesn't know:
  FF00131C.SetRestrained 1". Steps 1-5 worked: two settlers spawned (FF00131C, FF00131D), the stimulus placed 500
  in front, the subject turned to heading 326.4. Cause: the bench's pre-check (`line()` in `bench.ts`) evals the
  console line with the hex ref, which the expression compiler rejects; and because eval runs, the pre-check would
  also run each checked line twice. No samples, checks or snapshots. `selftest` #2 not run.
- **Then the game broke** (host, minutes later): the falling-death look, the player pulled down at high speed and
  flattened; the screen became a heavy motion-blurred close-up of the Vault suit sleeve
  (`tower/data/snaps/game-20261202T024041-crash-state.jpg`). The game still ran (60 fps, VAULT, answering) and
  reported the player not dead, 200 health, in Goodsprings at z 8694. Most likely cause: kit-probe's `player.Kill`
  then `player.Resurrect 0` (and `Disable` / `Enable` / `MarkForDelete`) run on the player in one burst. Not
  proven; the fix is to stop running probe lines on the player, not to probe this further. The host reloads without
  saving.
- **Fix (host's call):** no pre-check. Bench lines run once through the console path; kit-probe and the `compiles`
  step are gone; `game_run`'s check is off by default. Stale `roles.json` (IDs from before the reload) and the
  `tdetect` memory were reset by hand before the next run.
- `selftest` #1 after the fix (`20261202-030558-selftest`, Doc Mitchell's porch): **ran to the end, 3 pass, 1 fail.**
  - Fail: distance **414**, expected 420-580. `place` put the stimulus 500 in front, but the marks taken 0.6 s later
    already show it about 411 away horizontally. Cause not known (the engine may have moved it off the slope or the
    fence; not probed). Stopped here as asked; `selftest` #2 not run.
  - Passes: the subject's AI runs at process level 0; the detection value came back, **103 both ways**, line of sight
    both ways, facing 5 degrees off; the record exists at **level 3, value 103, 0 off** on every sample.
  - Snapshots: `pov` (`snaps/20261202-030558-selftest-01-pov.jpg`) is a clean NPC's-eye shot, the stimulus in the
    middle of the frame, no head in the way; `two` (`-02-two.jpg`) frames both side-on, subject on the porch steps,
    stimulus beyond the fence. Camera back and reset worked.
- `selftest` #2 (`20261202-035410-selftest`): **4 pass, 0 fail.** The distance check now only asks that a distance
  was measured (host: the stimulus landing at 414 or 451 instead of 500 is placement, not perception). The reading:
  451 apart, value 80 / 101 back, record level 3, 0 off. P0 is green.
- **Battery 1** (sight ladder far to near, view cone, light, sneak, memory; 3 trials each, all ran to the end): the
  findings and the arms the porch spoiled are in [`perception.md`](../perception.md#bench-battery-1-2026-12-01-two-spawned-settlers-at-doc-mitchells-porch-vaultstage-050).
  Usable: sight ladder (250, 500, 2000, 4000) and memory. Not usable from this spot: light, view cone, sneak.
- **Battery 2 at site 1** (open flat ground south of town, -72500, -5000): view cone and light answered; sneak gave
  no data (the stimulus never crouched). Findings in [`perception.md`](../perception.md). Recipes now wait 2 s
  after each move and assume the roles stand at an open site.

