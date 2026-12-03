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
- **Hearing is a second channel:** noises become detection *events* (`BaseProcess::AddDetectionEvent`, with a sound
  level), judged by `AiFormulas::GetDetectedEvent` (0x00642bc0) with the same distance falloff and the same x0.1
  out of sight; an event lasts `fDetectionEventExpireTime` 10 s. What each sound level is worth isn't measured yet:
  that's what the hearing arm of the bench should measure.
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
