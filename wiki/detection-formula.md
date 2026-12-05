# The detection formula (read from fnv_decomp, confirmed in game 2026-12-02)

How an NPC's detection value of another actor is computed, from the decomp: `Actor::GetDetectionLevelAgainstActor`
(0x008a0d10, `src/fallout/ai/actor.cpp`) gathers the inputs, `AiFormulas::GetActorDetectedTarget` (0x00642ed0,
`src/fallout_shared/aiformulas.cpp`, named `ComputeDamageResult` there: a wrong placeholder name; the PDB parameter
names are right) does the arithmetic. The game settings are the defaults, read in the running game
(`.agent/out/401-gmst.log`). Python version: [`tools/perception/detect_formula.py`](../tools/perception/detect_formula.py).

**Checked against every bench sample so far: 1,809 of 1,832 within 1** (the misses are the known first-sample-after-a-move
artifact and the porch sneak run). **Then used to predict the sneak arms before running them: 12 of 12 exact** (run
`20261203-022826-sneak-formula`).

## The formula
```
value = fSneakBaseValue (-35) + SOUND + VISUAL + SKILL        (0 < value < 1 counts as 1; > 0 = detected)

range R    = fSneakMaxDistance 2500  x fSneakExteriorDistanceMult 2 if the OBSERVER is outdoors   (5000 out, 2500 in)
att        = max((R - distance) / R, 0) ^ fSneakDistanceAttenuationExponent 2
VISUAL     = [line of sight AND in the view cone AND target not invisible]
             x att x (1 + 0.01 moving + 0.2 running) x (light on target + fDetectionSneakLightMod 0) x fSneakLightMult 1.4
             x (large-actor size factor, 1 for people)
SOUND      = att (x fSneakSoundLosMult 0.1 without line of sight) x fSneakSoundsMult 1.6
             x (fSneakActionMult 2 x action sound + [moving] (fSneakBootWeightBase 12 + 0.5 x boot weight) x (1.5 running))
SKILL      = fSneakSkillMult 0.5 x ( P x att  -  [target sneaking] x (target Sneak + 5 x (target level - observer level)
                                                  + max(50 - 10 x target level, 0) - armour penalty) )
P          = lerp(10, 90, observer Perception / 10) x (1 + 0.2 observer in combat - 1 asleep - 0.4 busy with another target
                                                       + 2.5 ambush-package target)
view cone  = fDetectionViewCone 190 (95 either side; we measured the edge between 90 and 105)
```
Hard stops before any of that: **-100 if either actor is 8192 or more from the player**, or has no 3D loaded. A player
teammate uses the player's Sneak if it's higher. Perk 0x45 (Improved Detection) lets an observer see through walls at
0.25 x distance.

## What it means
- **Distance, light and Perception are all there is to sight**, and it's instant: no build-up, no memory in the value.
- **Sneaking never hides you from sight.** It only subtracts a constant from SKILL: for a level-1 settler with Sneak 16,
  exactly 28 points at any distance. A crouched settler in plain view is still seen to about 1900 by day.
- **Light is linear.** Night light on a target outdoors bottoms out around 82 (a floor, as measured).
- **Out of sight, footsteps barely count** (x0.1); nothing standing still out of sight is ever detected (SKILL alone
  peaks at 0.5 x P = 25 for Perception 5, below the base of -35).
- **Hearing is a second channel, and much narrower than sight** (bench P7, 2026-12-02, below).
- Detection radius (value = 0) for a Perception-5 settler watching another, outdoors:

  | | day (light 100) | night (light 82) |
  | :-- | --: | --: |
  | standing | 2,700 | 2,500 |
  | sneaking (Sneak 16, level 1) | 1,900 | 1,650 |

  Indoors every radius is half.

## Knobs this gives the show
Every number above is a game setting (`SetGameSetting` live, or the ESP for good). Defenders who notice attackers
sooner: raise `fSneakMaxDistance` or lower the exponent. A sentry trait: Perception. "Lights out" as a siege event:
target light drops VISUAL straight away.

## Side findings from the same session
- **`tdetect` turns off every actor's detection**, not just detection of the player. The bench used it to hide the
  player; its saved toggle state had been inverted since the kit-probe incident. With detection off, an NPC keeps no
  records at all. Fixed: the bench's `player detect false` now sets `player.SetAV Invisibility 1` (the formula zeroes
  VISUAL for an invisible target): in game the subject's value of the player went 114 -> -12 at 400 in plain view while
  it kept detecting the stimulus and a bighorner.
- **`SetForceSneak` works on an actor that isn't restrained:** release the hold, set sneak, wait 3 s, hold again; it
  stays crouched (`IsSneaking` 1 in every sneak sample).
- **Bench spawn could delete the wrong actor after a game reload:** a stale role id got reused by the next PlaceAtMe.
  Fixed: a role's actor is only deleted if no other role holds that id and its base is still the role's base (test
  added, 61/61).

## Hearing (bench P7, 2026-12-02)
Read in the decomp first: noises are detection *events* on the noise-maker's process (`BaseProcess::AddDetectionEvent`,
script `CreateDetectionEvent`). In the NPC-to-NPC detection loop (`HighProcess`, `highprocess.cpp` ~3010) an event is
weighed only when **(1) the listener doesn't already see the target (level <= fSneakSeenMin 0), (2) the target has an
active event, (3) the listener is hostile to the target.** If the event's score (`AiFormulas::GetDetectedEvent`
0x00642bc0) beats the current level and fSneakNoticedMin (-20), the level becomes **fSneakNoticedMin + 1 = -19**:
"noticed", never "seen". Events expire after fDetectionEventExpireTime (10 s).

In game:
- **Friends don't listen.** Two settlers, the noise-maker 500-3000 behind the listener, every loudness: no change at
  all (run `20261203-033614-hearing`).
- **Enemies do, and it looks exactly like the decomp says.** NCR trooper listening, Powder Ganger (enemy faction,
  `GetShouldAttack` 100) behind it, both held: after a noise the trooper's value of the ganger goes to **exactly -19**
  for about 10 s, then back. That's the signature of "heard": -19, even when it's *lower* than the value before
  (-14 at 500 from the Perception term: the engine overwrites it). No position fix (the record isn't placed), no
  combat while held. Runs `20261203-034337-hearing-hostile`, `20261203-040014-noise-probe`.
- **Loudness: `CreateDetectionEvent` makes one fixed noise** (2026-12-03, runs `*-loudness`, `*-sound-arg`; held
  trooper, Perception 5, ganger behind it, tested beyond the notice radius so -19 can only mean "heard"):
  first argument 0-500 and the optional third argument (engine default 3; 0-3 tried) make no difference. Heard
  **always at 1500** (23/23), **rarely at 2500** (4/23, no pattern in the arguments), **never at 3500** (11/11). The
  scatter at 2500 looks like a threshold edge, not loudness. Earlier "loudness" results at 500 sat inside the notice
  radius, where the value was already near -19: not usable. Real gunfire (the weapon's own sound level) is untested.
- **What an unheld listener does** (2026-12-03, flat site 1, fresh NCR trooper + Powder Ganger per arm, both held,
  ganger behind the trooper facing away, trooper released 2 s before the noise; runs `*-hc-t*`, `*-hw-t*`):
  - **At 1500 (calm before every arm), 3/3 each:** no noise: nothing. Noise 200: combat at ~1 s, **turned toward the
    ganger at ~2 s, saw it at 2-3 s, moved 1000-1470 to engage.** Hearing an enemy sends the listener after it.
  - **At 500 and 1000: combat about 1 s after release, with no noise and no sight. Explained, and predicted
    (2026-12-03, runs `*-sw-t*`, `*-nt-t*`): the engine's "noticed" level.** Out of sight, the value is just
    base + SKILL = -35 + 0.5 x P x att. Once that's above **fSneakNoticedMin (-20)** the hostile is *noticed*, and a
    noticed hostile puts a free NPC in combat within ~1 s; it turns and goes looking. So **Perception alone lets an NPC
    sense an enemy behind it** inside a radius: Perception 5 outdoors, -35 + 25 x att > -20 inside **~1127**.
    Sweep: 1100 combat 3/3, 1200/1300/1400 calm. Predicted, then run: **1110 combat 3/3 (value -19), 1150 calm 3/3
    (value -20), and Perception set to 8 at 1500: combat 3/3 (value -16, formula -16)**, where Perception 5 stays calm.
  - **The rule underneath everything above: whatever lifts a hostile's value above -20 starts the hunt.** Sight
    (value > 0), a heard noise (sets it to -19), or Perception alone within the notice radius. A held NPC notices but
    can't act; released, it fights.
  - **Notice radius by Perception** (P = 10 + 8 x Perception; radius = R x (1 - sqrt(30 / P)); outdoors R = 5000,
    indoors 2500; observer not in combat or asleep):

    | Perception | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
    | :-- | --: | --: | --: | --: | --: | --: | --: | --: | --: |
    | outdoors | none | 303 | 773 | 1127 | 1405 | 1629 | 1817 | 1974 | 2113 |
    | indoors | none | 152 | 387 | 564 | 703 | 815 | 909 | 987 | 1057 |

    Only the 5 and 8 columns are measured; the rest is the formula.
  - **Sneaking gets an attacker inside the notice radius** (2026-12-03, runs `*-sn-t*`; Powder Ganger Sneak 14 level 3,
    NCR trooper Perception 5 level 5, ganger 1000 behind): standing, value -19, noticed, hunted after release 3/3.
    Crouched (`IsSneaking` 1): predicted -31 (sneaking subtracts 0.5 x (14 + 5 x (3 - 5) + (50 - 30)) = 12), measured
    **-31 and the trooper stayed calm**, 2/3. The third arm read -27 and fought at once: that trooper was already in
    combat while held (cause unknown), and the formula with the in-combat multiplier (fSneakAlertMod, P x 1.2) gives
    **exactly -27**. So the observer-in-combat term is confirmed too: an NPC in combat is 20% more perceptive. Not yet known: how the "noticed" combat compares
    with the auto-detect radius in sneaking or in combat states (the P multipliers change it).
  - **`SetActorsAI 0` doesn't make an actor passive:** gangers with it kept acting and walked 1000+ while "held".
    The first unheld runs (`*-hu-t*`) used it and are not valid.
  - Also read from the exe: the "both actors within N of the player" cutoff is 8192 (0x01084d28).

## Tools built on the formula (2026-12-03)
- **`tower/src/detect.ts`**: the formula, notice/sight radius search, live-input reader (script commands only), and a
  plain-language explanation. Unit tests (`tower/test/detect.test.ts`) use values measured in game. Note: the engine
  works in 32-bit floats, so a distance exactly on a boundary can round differently (1000.0 behind gives -18.99 here,
  -19 in game); real distances are never exact.
- **MCP tool `npc_why {observer, target}`**: formula value next to the engine's, the state (seen / noticed / unaware),
  why (view cone, line, light, invisible), each term, and how far "noticed" and "seen" reach. Reads moving/running;
  flags a target in combat (the engine then scores higher than the formula's inputs explain: 147 against 98 at 500,
  2026-12-03); boot weight and armor penalty aren't read.
- **Bench step `why {subject?, stimulus?, tol?, state?, sneaking?}`**: the same comparison as a check. `sneaking`
  makes a sneak arm fail if the target isn't really crouched.
- **Recipe `perception-regression`** (~1 min, 20 checks): trooper vs a standing ganger at 4 distances x 4 angles, and
  a crouched ganger in front and behind. Run 2026-12-03 (`20261204-035737`): **19/20**; the trooper happened to be in
  combat and the in-combat multiplier held on all 16 standing checks. The miss: a crouched ganger moved from in front
  to behind at 1001 still read its in-front value (61 for -27); the same move at 500 updated at once. One occurrence,
  open (combat memory, fCombatDetectionLostTime 15 s, is a candidate, not shown).
- Crouching gangers: `SetForceSneak` only took when the ganger was crouched right after spawning, before the trooper
  existed; released later near an enemy it stayed standing (2 runs).

## Awareness map (2026-12-03/04)
- **`tower/src/awareness.ts`**, MCP tool **`npc_awareness {refs?, radius?, limit?}`**, endpoint **`GET
  /api/awareness?scope=roles|scene&radius=`**, and an **Awareness map** section on Tower's page (top down, north up:
  each actor's view cone out to where it would see a standing target in daylight, a dashed ring where it notices
  anyone by Perception alone, arrows for "sees" (green) and "notices" (amber), red ring where formula and engine
  disagree; live refresh every 3 s). Reads each actor once and only line of sight + the engine value per pair:
  3 actors in 0.7 s, 5 in 1.4 s.
- **Bench actors (held NCR trooper + two Powder Gangers, one crouched): formula and engine agree on all 6 pairs**,
  after adding the observer's combat target: an observer in combat with someone else is "busy"
  (fSneakCombatMod, Perception x0.8): formula -33 = engine -33 for the crouched ganger behind a fighting trooper.
- **Open (ambient scene, 5 readings with a wandering Young Bighorner and Victor nearby):**
  - a moving creature as the *target* reads 10-20 higher in the engine (footsteps); `IsMoving` missed it, so
    awareness now also measures speed from two position reads (> 10 u/s moving, > 200 running), which narrows but
    doesn't close the gap (the bighorner stops and starts within the read);
  - a creature as the *observer* doesn't fit at all (bighorner -> trooper: formula -24, engine 63): creatures may not
    perceive through the Perception AV;
  - the "busy" rule isn't simply "combat target is someone else": the same trooper -> crouched ganger pair later read
    -26 (alert, not busy) while our read still said busy;
  - `IsRunning` reads 1 for a held trooper in combat.

## Perception log: what each actor noticed, saw and lost (2026-12-04)
- **`tower/src/perception-log.ts`**, MCP tools **`npc_memory {ref?, limit?, since?}`** and **`perception_watch {on,
  scope, radius, every}`**, endpoints **`GET /api/perception-log?ref=&limit=&since=`** and **`POST
  /api/perception-log/watch`**, and a **Memories** box under the Awareness map ("record" checkbox, newest lines first).
- A watcher runs the awareness read every few seconds (default 3; scope auto = bench roles if 2+, else nearby actors)
  and writes only **changes**, per ordered pair: `saw`, `noticed` (sensed without seeing), `lost_sight`, `lost_track`.
  The engine's own value decides the state (the formula is the fallback). A change counts once it holds for **two
  reads** (one-read flickers are dropped). The first read is a baseline: only "already sees/notices" is news.
- **What the observer knows, not what is true now:** `lost_sight` carries where the target was last *seen*,
  `lost_track` where it was last *sensed*; bearings are 8-point compass from the observer (north = +y).
- **`saw` is enriched** with what the target is doing: weapon (drawn or carried), outfit, crouched, moving/running, in a
  fight and with whom (script commands; up to 8 per read).
  Example line: `Powder Ganger: saw NCR Trooper (FF001320) 918 away to the north: carrying a Service Rifle, wearing NCR Bandoleer Armor`.
- On disk: `tower/data/perception-log.jsonl` (append-only, the last 2000 kept in memory). Memory of pair states resets
  on a new game boot and on a Tower restart (so a restart re-announces who already sees whom).
- **Live, 2026-12-04 (bench: held trooper facing north, standing ganger, crouched ganger 900 south of it facing it;
  game time 21:00, night):** all four kinds came out as expected. The crouched ganger turning its back gave
  `lost_sight ... last seen 918 away to the north`, turning back gave `saw` again; moving the standing ganger 3000 away
  gave `lost_track ... last sensed 600 away` on both sides. Changes logged 2-6 s after they happened (two 2 s reads).
  At night the trooper only *noticed* the standing ganger at 600-930 ahead (formula agreed: light).
- Seen once: a held ganger drifted ~275 units and the trooper logged `lost_track` at 1176, just past its notice radius,
  before we moved anything. The log was right; "hold" doesn't fully pin an actor.

## Engine noise records (VaultStage 0.6.0, 2026-12-04)
- Each high-process actor keeps the last noise it made: `HighProcess +0x3dc` (a `DetectionEvent`, 0x1C bytes: action
  value, location, combat-timer stamp, type, ref; layout from the decomp's constructor 0x008fdb10 and
  `HighProcess::SetActorsDetectionEvent` 0x00903e40). VaultStage reads every high actor's record ~20 times a second
  (ProcessLists 0x011e0e80, high band of the process array) and sends each new one as `world.noise`.
- Settings read in game: iSoundLevelLoud 100, iSoundLevelNormal 50, iSoundLevelSilent 10, fSneakSoundLosMult 0.1,
  fSneakActionMult 2. The action values seen are exactly these levels.
- **Live (4 trooper-vs-ganger fights, free, ~30 s each):** quiet for 15 s before the fight: no noise records (walking
  NPCs don't leave one). In fights: 4, 8, 10 records from the trooper; 0, 0, 1, 0 from the ganger (it landed 0-8 hits).
  Only 50 (normal) and 10 (silent) so far, never 100. Type always -1, ref always empty.
- **The location is not the shooter's position:** 50s sat 125-870 from where the trooper ended, 10s 160-7750. Reading:
  50 = the shot, 10 = where the round landed (a miss can land far away). Unproven; next probe: one shooter, held,
  firing at a wall at a known spot.
- xNVSE `OnFire` never arrived for these unscripted weapons: the engine only marks it for weapons with a script. So the
  noise record, not `world.fire`, is the hearing layer's source.
- Other events seen (same runs): `world.combat` (who, at whom), `world.hit` (victim, attacker; dynamite also "hits"
  fences and plants), `world.death` (who, killer), `world.open` (a gate, but "by" itself: who opened it isn't given).
- **Pinned down 2026-12-04 night (host's 3 aimed shots + 3 more fights behind the saloon):**
  - **The player's shots leave no noise record** (3 shots at bottles/wall, F11 marks before and after): the player
    isn't in the high-process band read, or doesn't get one. Their hits do arrive, with the *projectile* as attacker
    (NPC hits name the actor).
  - Tower now reads the maker's position when a noise arrives (`fromSource`). **The record is never at the maker:**
    260-900 away when the shots hit (the target stood 400-800 off), 2000-9150 when they missed. So the record is where
    the round landed: the impact the engine lets others hear, at its sound level (100, 50 and 10 all seen; not
    "50 = shot, 10 = impact" as guessed). The gunshot itself isn't a record: in the detection formula it is the
    shooter's own "action" term, heard by whoever is near the shooter.
  - So each `world.noise` means two sounds for our layer: the impact at `pos` (its action level) and the shot at the
    maker's position (from the maker's weapon).
  - Spacing matters: at 1000 apart behind the saloon (buildings in the way) trooper and ganger never fought in 3 x 30 s;
    at 400 apart they fought at once.
- **Confirmation run (2026-12-04 23:40, site 1, open flat ground; 4 fights; `tools/perception/noise-confirm.ps1`,
  log `spikes/B-01-runs/2026-12-04-noise-confirm.log`).** For each record Tower read the shooter's position and its
  combat target's position on arrival; the job places the record against the shooter-to-target line.
  - **Confirmed: every record (34 with positions, 39 in all) lies ahead of the shooter along its line of fire**, never at
    the shooter: 0.65 to 13.5 times the shooter-target distance out, 32-1026 off the line (median ~60), 62-6324 from
    the target. That is where rounds end up: on the ground near and past the target, or far beyond on misses.
  - **Timing:** the trooper fires every ~250 ms; records and hits on the ganger interleave on that cadence (runs of
    misses give records 249 ms apart). 4 records came within 20 ms of a hit, so a hit may also leave one: open.
  - **Level vs place:** 10 = always at ground level (10-186 below the shooter), mostly near the target; 100 = always at
    body height (+57-78) within 100-820 of the target; 50 = both (far misses, and body height near the target).
    Reading: the level is the impact's own loudness by what was struck (body, ground, other): a hypothesis, not shown.
  - **Not confirmed:** whether every shot leaves a record (NPC ammo doesn't go down: 26 -> 26, so shots can't be
    counted that way; `GetEquippedCurrentAmmo` returned nothing), and what decides the level.

## Bystanders react to gunfire (hearing.ts, 2026-12-05) — STOPPED, a dead end
**Stopped by the host 2026-12-05 11:00 (jerky, robotic; rewriting the engine for effect). Code reverted on main, kept
on branch `experiment/bystander-cues`; lessons in [`dead-ends.md`](dead-ends.md). The notes below are history.**
**Host, 2026-12-04: "when an NPC fires it draws attention the way it would in the real world or any modern game."**
Vanilla only lets the shooter's enemies react. Tower's `hearing.ts` (tool `hearing {on, ...}`, `npc_turn`): each
`world.noise` (or a hit naming an actor) is a shot at the shooter; every fully processed NPC within 5000 (2500
indoors) that isn't fighting reacts: people with a weapon draw it (`SetAlert 1`), everyone turns to face the shooter
(`SetAngle Z` in 30-degree steps over 0.6 s). One shot per shooter per 2 s, one reaction per listener per 10 s.
Logs: `spikes/B-01-runs/2026-12-05-bystander-reactions.log`.
- **Reaction primitives, tested first:** `Look <ref>` does not turn a free NPC's body (0/9, NCR trooper standing
  still); `SetAlert 1` draws the weapon (9/9) but doesn't turn; a restrained actor doesn't turn by itself;
  `SetAV Confidence 0` + `StartCombat <shooter>` makes a settler run (134 -> 1040 in 7 s) but puts it in combat with the
  shooter (not usable as is).
- **Live, hearing off vs on (site 1, trooper vs ganger):**
  - **Weapon drawn after the shot: on 6/6, off 0/6** (Goodsprings settler bystander, 650-2800 from the shooter).
    Reaction 0.5-1.9 s after the first record (Tower reads each listener in turn).
  - **Facing: not shown.** A second NCR trooper as bystander turns to the fight by itself (the engine: it's the ganger's
    enemy), so it can't be a control. Spawned settlers walk off on their own (back to where they were spawned, or
    toward the fight) and their own walking sets their facing within a second, with or without our turn. So the turn
    command runs, but a moving NPC's AI overrides it.
  - It also reached the ambient actors: Victor, the Goodsprings settler in town (4100-4400 away), Young Bighorners
    (creatures: turn only, no weapon; fixed after the first run listed them as "weapon drawn").
- **Next:** make attention *hold*: stop and face the shots for a few seconds (a package via AddScriptPackage, or
  re-applying the turn while the listener is alert), then investigate (walk toward) for armed NPCs and take cover or
  flee for civilians. Control bystander: one the engine leaves alone and that stands still on its own.
- **Performance, not simulation (host 2026-12-05 00:23: "think of them as performers ... it just has to look good").**
  So the listener now **stops and holds** (`SetRestrained 1` for `freezeS` = 4 s, released after; never releases an
  actor someone else restrained), draws, and turns to the shots.
  **Live A/B (settler spawned where it stands, 2500 east; 3 trials each): hearing on: faced the shooter after the
  shot and kept facing it (3, 3, 42 degrees off at the end; weapon out) 3/3; off: faced away (80-175 off) 3/3.**
  Each reaction takes ~2.1 s end to end (reads, alert, 0.6 s turn): to speed up.
- **Faster, and holds its mark (00:50).** Tower now keeps a roster of the processed actors (refreshed every 1.5 s:
  position, dead, fighting, restrained, indoors; name/person/armed once), reacts to the raw stage event before
  logging it, and sends freeze + draw + turn at once. **The cue starts 250-350 ms after the shot** (was ~2 s+). While
  frozen, the listener is put back on the shots every 0.7 s if anything turned it away (v5 had 1 of 3 turned away).
  **A/B v6 (3 each): on, facing the shots within 2-20 degrees through the freeze, weapon out, 3/3; off, facing away
  123-154 degrees, 3/3** (one control swung round on its own 8 s later).

## Creatures, measured by behavior (pass 1, 2026-12-05, site 1, n = 1 per type)
Engine values only (`GetDetectionValue` both ways), no formula. Each creature held facing north, a held Powder Ganger
placed in front / behind at 500-2500, then the creature released with the ganger 1200 behind. Script
`tools/perception/creatures-pass1.ps1`, log `spikes/B-01-runs/2026-12-05-creatures-pass1.log`.

| creature (Per) | front 500 / 1000 / 1500 / 2500 | behind 500 / 1000 / 1500 / 2500 | released, ganger 1200 behind |
|---|---|---|---|
| Coyote (8) | 130 / 95 / 65 / 15 | -5 / -11 / -16 / -25 | combat at 2 s, moved *away* (1413 -> 2138) |
| Giant Rat (4) | 95 / 67 / 43 / 5 | -17 / -21 / -24 / -29 | nothing in 10 s |
| Giant Mantis (3) | 114 / 83 / 55 / 10 | -21 / -24 / -26 / -30 | nothing in 10 s |
| Gecko (5) | 94, then 67 on every reading | 67 on every reading | gecko dead |
| Radscorpion (4) | 91 on every reading | 91 on every reading | both dead |

- Coyote, rat and mantis give clean ladders: in front they *see* the ganger past 2500 (value > 0); behind, the notice
  cutoff (-20) falls between 1500 and 2500 for the Perception-8 coyote, at about 500-1000 for the Perception-4 rat, and
  below 500 for the Perception-3 mantis. By eye that is the NPC pattern (notice radius by Perception, 1127 at Per 5);
  not checked against the formula.
- Unaware stays put: the released rat and mantis, below -20 for a ganger 1200 behind, didn't react in 10 s.
- **Confounded, redo:** gecko and radscorpion went into combat at the first placement (a constant value on every
  reading is combat memory), and creatures and gangers died while both were held: the held ganger still has dynamite
  and a gun, and the coyote's "moving away" may be fleeing it. Pass 2: an unarmed target (RemoveAllItems), IsInCombat
  logged with every reading, 3 runs per type.

## Creatures pass 2 (2026-12-05, 3 runs per type, unarmed held target, combat flag per reading)
Script `tools/perception/creatures-pass2.ps1`, log `spikes/B-01-runs/2026-12-05-creatures-pass2.log`.
- **Repeatable ladders (runs with no combat flag):** Coyote (Per 8) 3/3 identical: front 108 / 78 / 51 / 8, behind -5 /
  -11 / -16 / -25. Giant Rat (Per 4) 2/2: front 95 / 67 / 43 / 4-5, behind -17 / -21 / -24 / -29. Giant Mantis (Per 3)
  3/3 behind -21 / -24 / -26 / -30; its front values fell run by run (83 -> 62 at 500, 1 -> -3 at 2500): evening light
  coming on is the candidate, not checked. Behind, the "noticed" cutoff (-20) sits between 1500 and 2500 for the coyote,
  500-1000 for the rat, under 500 for the mantis: the same as pass 1.
- **Seeing isn't charging:** released with the unarmed ganger 1500 in front and seen (25-51), the aggression-1 creatures
  mostly stayed put for 10 s (rat 2/2, coyote 2/2 clean runs; the mantis started toward it at 8-9 s in 2 of 3).
- **Gecko and radscorpion (aggression 2) died in every run, killed by our own leftover settlers.** The world log names
  the killers: "Gecko died, killed by Goodsprings Settler FF001329" (and FF001321, FF001325, 00104F03 from town). The
  settlers were bench roles from the witness tests: `bench_reset` resets the run, it does *not* remove roles, so four
  test settlers stayed at site 1 and hunted every hostile creature we spawned. Cleared with the bench's
  `clear {how: "disable"}`. Gecko and radscorpion need a rerun.
- **Pass 2b, gecko and radscorpion rerun with site 1 clear (3 runs each, each run ends with the bench `clear`):**
  Gecko (Per 5): front 82 / 57 / 35 / 0, behind -14 / -19 / -22 / -28 (runs 2-3; run 1 started in combat).
  Radscorpion (Per 4) 3/3 identical: front 78 / 54 / 33 / -1, behind -17 / -21 / -24 / -29.
  Both (aggression 2) go into combat the moment the target is in front at 500, and **released with the unarmed target
  1500 in front they charge and kill it, 6/6**: gecko 1500 -> ~100 in 3-5 s, radscorpion in 4-5 s.

### What a siege can use (passes 1-2b)
| creature | Per | aggression | noticed from behind out to | seen in front out to | on seeing an NPC 1500 away |
|---|---|---|---|---|---|
| Coyote | 8 | 1 | 1500-2500 | ~2500 | stays put (10 s) |
| Gecko | 5 | 2 | 1000-1500 | ~2500 | attacks, charges in 3-5 s |
| Giant Rat | 4 | 1 | 500-1000 | ~2500 | stays put |
| Radscorpion | 4 | 2 | 500-1000 | just under 2500 | attacks, charges in 4-5 s |
| Giant Mantis | 3 | 1 | under 500 | ~2000-2500 | stays put, or starts late (8-9 s) |
- Aggression decides who attacks; Perception decides how far behind they notice (the same steps as NPCs: a Per-5 NPC
  notices to ~1127). Daylight, site 1, one target kind (a held, unarmed Powder Ganger); other targets and night untested.
