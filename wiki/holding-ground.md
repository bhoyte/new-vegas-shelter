# Holding ground: can NPCs guard a stationary point in a fight? (research, 2026-12-06)

The host's question: can a group of NPCs stay on cue and reliably guard a stationary target, with solutions that
work with the engine, not against it? This page is the research; nothing here is built yet. Sources at the bottom.
Status tags: **[doc]** from documentation, **[data]** read from FalloutNV.esm or the exe, **[ours]** what our runs
showed, **[open]** not known yet.

## Why our troopers drifted (the short version)
- In a fight, an actor runs its **combat AI**, not its package; its package only shapes the fight if it asks to.
- A **combat style** has a **Combat Radius**: "the radius around the combat start location/last hit location that
  the actor should not pursue their targets beyond" [doc: geckwiki Combat Style]. NCR troopers' style `CSNCRTrooper`
  (00137AC1) has **2000** [data]; the default is 10000 [data]. Our troopers ended waves 430-2,900 from the hold [ours]:
  consistent with a 2,000 leash measured from wherever each one's fight started or was last hit, not from the hold.
- The troopers' own package (seen live) is `DefaultFollowLinkedClose`: Follow the linked ref within 128, with
  Continue During Combat and Defensive Combat set [data]. We linked them to an XMarker. Follow + Continue During
  Combat should keep a follower within package radius x fCombatFollowRadiusMult (3.0) or fCombatFollowRadiusMin (512),
  whichever is higher [doc: Combat Package Flags]. They still drifted [ours]: **[open]** whether Follow's leash works
  with a static marker as the "leader", or whether something else wins.

## The engine's own tools, most engine-native first

### 1. Guard package + Continue During Combat (what vanilla guard posts use)
- [doc] With Continue During Combat, a Guard package actor "engages targets without leaving the guard radius";
  guard radius = package radius x **fCombatGuardRadiusMult (1.5)** or **fCombatGuardRadiusMin (384)**, whichever is
  higher. (Pretend in Combat on a Guard package is advised against.)
- [data] FalloutNV.esm has 175 Guard packages, among them a family of generic guard posts:
  - `DefaultGuardLinkedRef1024StayAtEdLoc128` (0003E735), `...512StayAtEdLoc400` (0005AFCB),
    `...2048StayAtEdLoc128` (0002F572): stand near the **editor location** (radius 128/400), guard the **linked ref**
    out to 1024/512/2048, flags Continue During Combat, Defensive Combat, Weapon Drawn, No Warn/Attack, and the
    Guard flag "Remain near reference to guard" (type flags 6).
  - `DefaultGuardNPC` (000AA7A4): guard the linked ref within 128, Continue During Combat.
  - `DefaultGuardLinkedRef1024Pursue` (000E79D2): the same idea without Continue During Combat ("pursue").
- For a spawned actor the editor location is where it was placed [ours, 2026-12-03: spawn home = the spawn spot].
  So a trooper placed at its post and given a StayAtEdLoc guard package would hold that post (+-384) and guard the
  hold point it is linked to.
- [doc] Community report of exactly this (Guard + Continue During Combat + a marker): the NPC stands at the marker,
  starts toward the enemy when fighting, then "finds that he is running out of range and stands still or returns to
  his position".
- **Catch [doc]:** a package given with `AddScriptPackage` "will be removed the next time the actor reevaluates their
  package" unless it is Must Complete or Must Reach Location. The guard posts above are neither. **[open]** how soon
  that happens in practice (our travel package, Must Reach + Must Complete, stayed).
- **Defensive Combat [doc, two readings]:** the old GECK wiki says "Unused"; the current one says the actor won't
  attack anyone unless attacked first (Follow/Escort/Accompany join their target's fights). Vanilla guard posts all
  carry it. **[open]** whether it makes our defenders hold fire until the horde shoots.

### 2. The combat style's Combat Radius (the leash)
- [data] Values in FalloutNV.esm: Securitrons 20,000-30,000; most humans 10,000; `VFactionSquadCSDefault` (faction
  hit squads) 6,000; dogs, geckos, cazadors 3,000-4,000; **NCR troopers 2,000**; ravens 50.
- [doc] JIP's `SetCombatStyleTraitNumeric <style> 12 <value>` sets it at run time (trait 12 = Combat Radius). It
  changes the **form**, so every actor using that style is affected, for the session. Restore it after.
- Game settings involved [data, names from the exe; defaults from the GECK list]: fCombatRadiusMinMult 0.9,
  fCombatLocationTargetRadiusMin, fGuardPackageAttackRadiusMult 0.5, fCombatGuardFollowBufferDistance.

### 3. Travel / Patrol with Continue During Combat (for attackers pushing in, and for holding a spot)
- [doc] Travel + Continue During Combat: "keeps moving to the destination, firing at the target and using cover when
  possible". Patrol: travels to each patrol point in turn. Pretend in Combat on Travel moves cover to cover, using the
  destination as a fake target.
- [data] Vanilla Hoover Dam uses it to defend: `VHDColonelMooreDefendPackage` = Travel to a ref, radius 128, Must
  Reach + Must Complete + Always Run + Continue During Combat. Generic: `DefaultPatrolDuringCombatWeaponDrawnRun`
  (00148403) = Patrol the linked ref, Continue During Combat, No Combat Alert, Always Run.
- For the horde this is the "downhill slope": attackers that keep advancing on the hold while shooting, instead of
  stopping to duel at 2,000 (ours: contact always ~3 s after spawn, from ~2,500 out).

### 4. Use Weapon / Ambush (fixed firing positions)
- [data] Hoover Dam snipers: `VHDOliverRangerSniper...LanePackage` = Use Weapon at a lane ref, Continue During
  Combat, No Combat Alert; Legion sniper teams use Ambush packages. Vanilla Ambush packages
  (`DefaultAmbushPackage256/400/1024[Hide]`) wait at a spot for a target to come into a radius.

### 5. Excluding combat actions per actor (JIP, a "turret" mode)
- [data: JIP source] `ref.SetExcludedCombatActions mask` stores a per-actor mask the combat controller checks
  before each action. The actions (bit = id): 0x09 Move, 0x0A Move+melee, 0x0B Move+ranged attack, 0x0C Move+explosive,
  0x0D Move+grenade, 0x11 Search, 0x12 Investigate, 0x15 Flee, 0x18 Acquire line of sight, 0x19 Hide, 0x1A Approach
  target; plus the attacks (0x00-0x08), dodge, avoid threat, weapon switch, combat items.
- Excluding the move/approach/search/flee actions should give a defender that fights from where it stands. A
  published mod (Immersive Recoil NPC) switched from `SetRestrained` to `SetExcludedCombatActions` for its effect.
- It is per actor (no form changes), the most precise lever here, and the least vanilla.

### 6. Who stands and who runs (actor values)
- Confidence (fleeing), Aggression, Assistance decide whether an actor stays in a fight at all. Our Goodsprings
  settlers fled every fight [ours]; troopers stood [ours]. fAIFlee* settings and the combat style flag "flee based on
  personal survival" (0x4) feed the flee decision [data/doc].

## What doesn't fit
- **Snapping actors back with SetPos every frame**: Wasteland Defense did "100% stationary guards" this way; its author
  later wrote that "the game engine can't handle the stationary guard system fluidly". This is the Frankenstein road.
- **SetRestrained**: holds an actor in place, and in our one run a restrained member logged no sightings at all [ours].
- **Changing base package lists** (xNVSE `AddPackageAt`/`SetNthPackage`): possible, but it edits the base NPC form
  that every trooper of that kind shares. Only if script packages turn out not to stick.
- JIP's `ToggleNoMovementCombat` is a player control toggle (it hooks PlayerCharacter), not an NPC tool [data: source].

## Limits that matter at siege size
- `iAINumberActorsComplexScene` (default 20): how many actors get full AI processing; above it, extras may "stand
  around doing nothing" [doc, other games' mods]. `iNumberActorsInCombatPlayer`: how many can be in combat
  [doc]. Our wave 3 had 14 fighting and 10 bodies [ours]. **[open]** the live values; read them before scaling.

## Vanilla precedent: the Second Battle of Hoover Dam
The game's biggest set battle defends fixed points with these same tools [data]: Travel + Continue During Combat to
defensive spots (Colonel Moore), Use Weapon lanes for Ranger snipers, Guard packages with a 2,000 radius for
assaults, Ambush for Legion snipers, Securitron combat radius 20,000-30,000. That's the strongest sign this works
with the engine rather than against it.

## Experiments proposed (in order; one at a time, on F8, at site 1 from the save)
1. **Read only**: the live values of the settings above, `CSNCRTrooper`'s combat radius, each trooper's current
   package (`GetCurrentPackage`) every few seconds through a wave, and whether a script-added guard package survives.
2. **Guard posts**: troopers placed at posts around the hold, linked to the hold marker, given
   `DefaultGuardLinkedRef512StayAtEdLoc400` (or the 1024/128 one). Metric: distance from post and from the hold every
   2 s; whether the package is still current; whether Defensive Combat holds their fire.
3. **Combat radius**: the same with `CSNCRTrooper`'s radius set to ~600 for the test (restored after).
4. **Attackers that push**: the horde on Travel/Patrol with Continue During Combat toward the hold. Metric: how far
   in they get, wave length.
5. **Turret mode** for two "sandbag" troopers via SetExcludedCombatActions. Metric: they stay put and still fight.

## Results

### Experiment 1, 2026-12-06 14:52 (site 1, from the save, host at the keyboard; log `spikes/B-01-runs/2026-12-06-hold-exp1.log`)
- **The guard package held.** d1 and d2 got `DefaultGuardLinkedRef512StayAtEdLoc400` by `AddScriptPackage`. It stayed
  their current package through 60 s with no enemy (one blank read in 20), went to the combat state during the fight,
  and **came back as their package after the fight**, so it wasn't dropped by combat.
- **Distances in the fight (6 gangers, all dead in 26 s, no trooper lost):**
  | trooper | package | furthest from its spawn post | furthest from the hold |
  |---|---|---|---|
  | d1 | guard | 457 | 299 |
  | d2 | guard | 207 | 223 |
  | d3 | follow linked | 2,032 | 2,336 |
  | d4 | follow linked | 3,030 | 2,954 |
  | d5 | follow linked | 2,490 | 2,727 |
  The guard troopers stayed within the ~600 leash the settings predict (400 x fCombatGuardRadiusMult 1.5); the follow
  troopers chased 2-3k, like siege test 3.
- **The guard package's place is the linked ref (the hold), not the trooper's spawn post.** With no enemy, d1 and d2
  wandered around the hold (66-743 from it) rather than standing still; both guard the same spot.
- **Follow-linked troopers stand where combat leaves them.** With the linked ref a marker, `DefaultFollowLinkedClose`
  never moved them before the fight (0 from the post for 60 s) and never brought them back after it (d4 still 2,950
  out 20 s later). That package is no way to hold ground.
- **The troopers' combat style isn't CSNCRTrooper.** All five (NCRTrooperAM/CF/HM/AF/CM) run
  `DefaultCombatRangedstyle`. The 2000 radius read in part A is not theirs; read DefaultCombatRangedstyle next time.
- The engine settings read from the running game: see now.md 14:24 (they match the defaults in this page).
- **Crash at clean-up** (engine-facts.md 14:54): the bench deleted the hold marker first, while d1's follow package (and
  the gangers' travel package) still pointed at it; the AI thread crashed on d1 3 s later. The run's data was already in.

### Experiment 2, 2026-12-06 16:24 (site 2, south-east of Brooks Tumbleweed Ranch, after `player_goto`; host at the keyboard; log `spikes/B-01-runs/2026-12-06-hold-exp2.log`)
- Every trooper on a vanilla guard package, each linked to its own post marker (posts 250 from the hold): d1-d3
  `DefaultGuardLinkedRef512StayAtEdLoc400`, d4-d5 `DefaultGuardLinkedRef1024StayAtEdLoc128`. Ran clean start to
  finish, clean-up included (the new order: actors, then the markers they were linked to). No crash.
- The troopers' own combat style, `DefaultCombatRangedstyle`: combat radius **10,000**, take-cover 100.
- Distance from each trooper's own post (median / furthest), every 2-3 s:
  | trooper | package | quiet 60 s | in combat | after |
  |---|---|---|---|---|
  | d1 | 400 | 291 / 683 | 359 / 393 | 333 / 585 |
  | d2 | 400 | 295 / 500 | 138 | 263 / 381 |
  | d3 | 400 | 302 / 771 | 420 / 464 | 233 / 353 |
  | d4 | 128 | 123 / 338 | 322 / 413 | 136 / 221 |
  | d5 | 128 | 163 / 585 | 301 | 188 / 603 |
- **Both guard packages kept every trooper within ~470 of its own post in the fight**, the ~600 leash again, with a
  combat radius of 10,000 on their style: the package's leash wins over the style's radius. The 128 package keeps them
  about twice as close when nothing is happening (medians 123-163 vs 291-302). Both packages were current again right
  after the fight.
- **The fight lasted 5 s**: 6 gangers running in from 2,500 north died almost on arrival. Too short to say how the
  posts hold under pressure, and too short for a show. That is experiment 4's question (attackers that push).
- With no enemy the 400 troopers wander up to 770 from their post; they walk about, which reads as patrolling on
  camera (host: "doing their guard rotations or patrols").

### Experiment 4, 2026-12-06 19:37 (site 2, mem.trace on; log `spikes/B-01-runs/2026-12-06-hold-exp4-traced.log`)
- The garrison as in exp 2; 6 gangers from 2,500 north on `DefaultPatrolDuringCombatWeaponDrawnRun` (Continue During
  Combat, always run, weapon drawn) linked to the hold. (The two earlier tries crashed while placing; engine-facts.)
- **It didn't make them push**: 5 of 6 were dead at the first sample, all 6 in 4 s; the closest any got was 1,170
  from the hold. They die at range before the package matters. Wave length is set by the firepower and the open
  ground between them, not by the attackers' package.
- The garrison held its posts again (furthest in the fight ~630, all back within ~400 after).
- For a show-length fight the levers are elsewhere: more or tougher attackers, a closer or hidden start, cover on
  the way in, weaker or fewer defenders. Not tested yet.

### Experiment 5, 2026-12-06 19:56 (site 2; mem.trace once a frame; log `spikes/B-01-runs/2026-12-06-hold-exp5.log`)
- The garrison as before; 6 gangers placed 4,000 north (their own Health 40, unhurt this time), set to **Health 300**,
  on the patrol-during-combat package linked to the hold. (The first try placed them at 2,500 and they were shot
  while being placed; that run crashed, engine-facts.md 19:50.)
- **The gangers won.** Both sides were already in combat at the first sample with the gangers ~3,000 out (they see
  each other further than 2,500 here). The gangers pushed in this time: 3,000 -> ~1,300 at 5 s -> 250-300 from the
  hold at 16 s. Troopers died at ~21 s (2), 26 s, 34 s, 38 s; 2 gangers died. **Fight length ~38 s.** The surviving
  gangers then stood ~300 from the hold on their package. Wave B (Health 1000) was not run (no garrison left).
- **Under pressure the leash broke for some troopers**: d4 (128 package) went 1,190 from its post and d5 (128) 840,
  where every trooper had stayed under ~630 in exps 2 and 4. Fleeing (low health, morale) is the likely reason; not
  checked.
- So the attackers' package works once they live long enough to arrive. Ganger Health is a usable dial: 40 = the
  gangers die in 4-5 s far out; 300 = the garrison dies in ~38 s. A fight that lasts and can go either way is
  somewhere between, or both sides tougher.

### Experiment 6, 2026-12-06 20:07 and 20:39 (site 2; frame trace; logs `spikes/B-01-runs/2026-12-06-hold-exp6*.log`)
- Same garrison and wave as exp 5, fresh each round, gangers placed 4,000 north. Round 100 ran alone (the job then
  stopped on a script bug); 150 and 200 ran together. With exp 5 (300):
  | ganger Health | winner | length | troopers left | gangers left | closest to the hold |
  |---|---|---|---|---|---|
  | 40 (exp 4) | garrison | 4 s | 5/5 | 0/6 | 1,170 |
  | 100 | garrison | 27 s | 4/5 | 0/6 | 349 |
  | 150 | garrison | 22 s | 4/5 | 0/6 | 619 |
  | 200 | gangers | 38 s | 0/5 | 2/6 | 211 |
  | 300 (exp 5) | gangers | ~38 s | 0/5 | 4/6 | ~190 |
- **The fight turns between 150 and 200** for 6 gangers against 5 troopers. At 200 it was close (2 gangers left, the
  last trooper fell at ~36 s). One run per setting: Powder Ganger loadouts are leveled (rifles, dynamite, pool cues),
  so a round can go either way near the line.
- Fights with stakes run 20-40 s from contact, with contact at ~3,000 as soon as both sides are placed.
- Troopers still leave their posts under pressure (up to ~1,000 in rounds 150 and 200), more as the fight goes against
  them. Not yet known whether that is flight.
- After round 200 one surviving ganger was still in combat 30 s after the last trooper died (with no enemy left); the
  field was cleared with it in that state, and nothing went wrong.

## Sources
- Combat Package Flags (per package type, guard/follow radius formulas): https://geck.uesp.net/wiki/Combat_Package_Flags
- Package flags (Continue During Combat, Defensive Combat, ...): https://geckwiki.com/index.php/Category:Packages
- PACK record format (flags, Guard "Remain near reference"): https://tes5edit.github.io/fopdoc/Fallout3/Records/PACK.html
- CSTY record format (Combat Radius in CSSD): https://tes5edit.github.io/fopdoc/FalloutNV/Records/CSTY.html
- Combat Style fields: https://geckwiki.com/index.php/Combat_Style
- SetCombatStyleTraitNumeric (trait 12 Combat Radius): https://geckwiki.com/index.php/SetCombatStyleTraitNumeric
- SetPackageFlag (JIP): https://geckwiki.com/index.php/SetPackageFlag
- AddScriptPackage notes: https://geckwiki.com/index.php?title=AddScriptPackage
- Game settings defaults: https://geckwiki.com/index.php?title=Complete_List_of_GameSettings
- Guard + Continue During Combat in practice: https://forums.nexusmods.com/topic/12424588-geck-npc-protect-area/
- Wasteland Defense (stationary guards): https://www.nexusmods.com/newvegas/mods/38049 , http://www.gamesas.com/100-stationary-guards-t33175.html
- JIP LN source (SetExcludedCombatActions, CombatActions enum, ToggleNoMovementCombat): https://github.com/jazzisparis/JIP-LN-NVSE
- Immersive Recoil NPC (uses SetExcludedCombatActions): https://www.nexusmods.com/newvegas/mods/69971
- ITR NVSE (combat procedure events, cover queries): https://github.com/Into-The-Rough/itr-nvse
- iAINumberActorsComplexScene in practice: https://steamcommunity.com/sharedfiles/filedetails/?id=94084846
- FalloutNV.esm: packages and combat styles read with `tools/esm/esm-dump.py` (read only).
