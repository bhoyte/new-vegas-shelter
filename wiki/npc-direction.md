# NPC direction: telling one actor what to do

Host, 2026-12-06: "This show is narrative first. ... Can we do things like having NPC walk to a point on a map or
interact with an object or use a particular weapon etc? Give it a good look."

Tags: **[proven]** done in our own tests; **[doc]** the GECK wiki / function lists say so; **[data]** read from
FalloutNV.esm; **[open]** not tried.

## The pattern that already works here: a marker, a link, a package
The engine's own way to point a generic behaviour at a place is the **linked reference**: a package whose location or
target is "near linked ref" reads each actor's own link. So: place an XMarker (or use any ref), `actor.SetLinkedReference
marker`, `actor.AddScriptPackage <package>`. **[proven]** in holding-ground experiments 1-6 (guard posts, the gangers'
travel and patrol-during-combat), with our own markers placed by the bench and the player moved by `player_goto`.
- **[data]** FalloutNV.esm has 4,163 packages; **209 use the linked ref and have no conditions**, so they work on
  anyone: Patrol 52, Travel 64, Guard 33, Sleep 18, Sandbox 14, Ambush 10, Follow 10, Eat 5, UseItemAt 2, Dialogue 1.
  The generic ones (`Default*`), with what they do:
  | verb | package (form id) | notes |
  |---|---|---|
  | walk to a spot and stay | `DefaultTravelToLinkedPackage64` (0017BA1E) | Must Reach + Must Complete; **[proven]** |
  | run there | `DefaultTravelToLinkedPackage` (0011AFD7), `DefaultRuntoLinkedLocationNoFallout` (000AE211, weapon drawn) | |
  | go there, weapon out | `DefaultTravelToLinkedPackageWeaponDrawn` (00129269) | |
  | walk a route | `DefaultPatrolCasual` (00025482), `DefaultPatrolWeaponDrawn` (00023619), `DefaultPatrolRunning` (00164F7C) | a patrol follows the chain of linked refs: marker 1 linked to 2 linked to 3 |
  | push in while fighting | `DefaultPatrolDuringCombatWeaponDrawnRun` (00148403) | Continue During Combat; **[proven]** exp 5-6 |
  | march "as if in combat" | `DefaultPatrolForcedCombat(WeaponDrawn)` (00027846, 0009EE06) | Pretend In Combat |
  | hang around a spot (sit, lean, chat, use idle markers) | `DefaultSandboxLinkedMarker256/512/1024` (00123C90, 000F37D2, 000BAC87), `...NoSleepNoWander` | |
  | hold a spot in a fight | `DefaultGuardLinkedRef512StayAtEdLoc400`, `...1024StayAtEdLoc128` | **[proven]** exp 1-6 |
  | follow someone | `DefaultFollowLinkedClose` (000A471B), `...WeaponDrawn` (001615E5) | link to the actor to follow |
  | lie in wait | `DefaultAmbushPackage256/400Hide/1024Hide` (000A2569, 00027956, 00033B74) | |
  | sleep in a bed | `DefaultSleepAlwaysLinkedRef` (000765F2), `VFSSleepInLinkedBedPackage` | |
  | use a piece of furniture | `VFSKingGangMemberUseLinkedFurniturePackage` (001185F2, UseItemAt) | |
  | come and talk to the player | `DefaultTalkToPlayerPackage` (001059AA) | |
  | wander | `DefaultWanderEditorLocation128/512/2048` | |
- What we learned using it: a script package can be dropped when the actor re-evaluates unless it is Must Reach / Must
  Complete [doc] (our guard packages stayed anyway [proven]); in a fight the actor runs its combat AI and only packages
  with Continue During Combat keep steering it [doc, proven]; never delete a marker an actor is linked to while the
  package runs (crash 14:54) [proven]; markers go where the navmesh is (the bench's spawn check).

## One-off verbs: script commands, no package
From the game's own command list (mod.gib.me/fonv/functions.html) and the GECK wiki:
| verb | command | notes |
|---|---|---|
| shoot at someone or something, N times | `actor.UseWeapon Weapon WhereToStand Target Shots [CrouchToReload] [HoldFire] [AlwaysHit] [DoNoDamage] [TargetShouldBeHere]` | [doc] AlwaysHit is for scripted kills, DoNoDamage for long fake fights; the actor draws (or picks up nearby) the weapon. The staged firefight verb. |
| fire a projectile from any ref | `ref.FireWeapon Weapon` | [doc] turrets, "a shot from somewhere" |
| equip / unequip a weapon | `EquipItem Item [NoUnequip] [Silent]`, `UnequipItem`, `AddItem` first if needed | [doc] |
| weapon out / away | `SetAlert 1/0` | [doc] draws or holsters |
| use or open something | `objectRef.Activate actorRef` | [doc] doors, containers, switches, terminals "as if" that actor did it; `SetOpenState`, `Lock`/`Unlock` for doors directly |
| look at | `Look target [1 = turn to face]`, `StopLook` | [doc] head tracking; the cheapest "reaction" |
| gesture / act | `PlayIdle IdleName`, `PlayGroup Group Flag` | [doc] [data] **1,597 idles** in the master, 260 of them "Loose*" one-shot gestures: `LooseSalute`, `LooseWaveHello`, `LooseHandsUpNoHarm`, `LooseCowerIdles`, `LooseLaughAndPoint`, `LooseGesturePointBehind`, `LooseWildlyAngry`, `LooseCheeringClapping`, `LooseSmokingStanding`, `IdleSearch`, `LooseCrouchTalkA`, ... Idles carry conditions (weapon state, furniture); a probe will show which play on our troopers. JIP `PlayIdleEx` extends it. |
| fight / stop | `StartCombat target`, `StopCombat`, `StopCombatAlarmOnActor` | [doc] |
| run away | `ForceFlee [cell] [destRef]` | [doc] |
| back off from someone | `ForceTakeCover actor seconds` | [doc] |
| knocked down / out | `PushActorAway source force`, `SetUnconscious 1` | [doc] |
| frozen in place | `SetRestrained 1` | [proven] (perception tests) |
| run / sneak | `SetForceRun 1`, `SetForceSneak 1` | [proven] SetForceRun |
| be somewhere now | `MoveTo ref [x y z]`, `MoveToFade`; for the player `player_goto` | [proven] |
| speak a line | Tower's own lines above the head (line.ts) and voices | [proven]; vanilla `Say` / `SayTo` / `StartConversation` need dialogue topics, which live in a plugin file (ESP); not at run time |

## Changing a package's target per actor (when the linked ref isn't enough)
- xNVSE: `SetPackageTargetReference package ref`, `SetPackageLocationReference package ref`,
  `SetPackageLocationRadius`, JIP `SetPackageFlag` [doc]. These change the **base package**, shared by everyone running
  it, so per actor it needs its own copy: xNVSE `CloneForm` (not saved; we never save) / `TempCloneForm` [doc].
  **[open]** whether a cloned package's location/target data is its own or shared with the original.
- Rung 1 of the engine ladder (ADR-004) would be our own small ESP with director packages and dialogue topics. Not
  needed for anything above; worth it if we want vanilla `Say` with real topics.

## Probes proposed (one verb at a time, site 2, on F8, frame trace on)
1. **Walk / run to a point, then stand**: a marker 1,500 away, the travel package; time to arrive, distance at rest.
2. **A route**: 3 markers chained by linked refs, `DefaultPatrolCasual`; does it loop or stop at the end.
3. **Hang around**: `DefaultSandboxLinkedMarker256` by some furniture.
4. **Interact**: `door.Activate trooper` on a nearby door or container; does the trooper walk to it or does it just happen.
5. **Gestures**: 10 Loose idles on one trooper, weapon away (`SetAlert 0`) then out; which play (`IsIdlePlaying`).
6. **Staged shots**: `UseWeapon` trooper -> a ganger held in place, 5 shots, DoNoDamage, then AlwaysHit.
7. **Look**: `Look` at the player / another actor, with and without turning.
Each probe answers one question, logs what the game reports (current package, position, IsIdlePlaying, health), and
cleans up in the safe order (actors, then markers).

## Results

### Probe 1, 2026-12-06 21:50: walk to a point, then run to another (site 2; log `spikes/B-01-runs/2026-12-06-direct-p1.log`)
- Started by Tower on its own once the game read settled (host: "You can start the test yourself"). One NCR trooper,
  two markers placed by the bench (navmesh-snapped: A 1,365 east, B 1,451 west), frame trace on (no failure).
- **Walk** (`DefaultTravelToLinkedPackage64`): set off within a second, a steady ~97 units/s (walking pace), straight
  line, 1,269 in **19 s**; stopped **63 from the marker** (the package's 64 radius) and stood there for the 20 s
  watched, the package still current (Must Complete: it doesn't let go).
- **Run** (`DefaultTravelToLinkedPackage`, Always Run): ~375-425 units/s, 2,767 in **13 s**; stopped **14 from the
  marker** (radius 0) and stood.
- So "go there" is reliable and predictable on open ground: speed is the actor's own walk or run, the stop point is
  the package's radius, and the actor stays put afterwards until given something else. Timing a beat: walk ~100/s,
  run ~400/s.
- Not tested yet: around obstacles or buildings, through doors, a walker who meets an enemy on the way.

### Probe 2, 2026-12-06 21:56: walk a route (site 2; log `spikes/B-01-runs/2026-12-06-direct-p2.log`)
- One trooper, three markers ~1,450-1,600 apart (M1 north-east, M2 south-east, M3 south-west), chained by linked refs
  (walker -> M1 -> M2 -> M3), `DefaultPatrolCasual`. Started on the settled read; frame trace clean.
- **It walks the route without stopping, at walking pace (~90/s), no pause at the points** (our XMarkers carry no
  patrol idle data).
- **It joined the route at the nearest point, not at M1**: from the middle it went to M2 first (631 away), then M3.
- **Open chain: it turns back at the ends**: M2 8 s, M3 26 s, M2 43 s, M1 61 s, M2 78 s, M3 97 s. A beat between
  neighbouring points takes ~17 s.
- **Closing the loop (M3 -> M1) and starting the patrol again didn't make it go round**: M2 14 s, M1 31 s, M2 49 s,
  M3 68 s, M2 85 s, the same back and forth. Either FNV patrols always reverse, or a loop needs something our markers
  lack (patrol data on the refs). [open]
- So for "walk this way, then that way", a chain works and keeps the actor busy indefinitely. To end somewhere, the
  travel package (probe 1) is the tool; a route that ends = several travel legs one after another.

### Probes 3, 5, 6, 7, 2026-12-08 20:30 (Goodsprings, VaultStage 0.7.1, `VarNCRTrooper`)
- **Console syntax note:** runtime `FFxxxxxx` refs take raw hex in `script.run` (`FF001321.PlayIdle LooseSalute`), while
  `script.eval` takes `(BuildRef 255 4897).IsIdlePlaying`.
- **Probe 5 (weapon alert + gestures) — [proven]:**
  - `ref.SetAlert 1` -> `IsWeaponOut = 1`; `ref.SetAlert 0` -> `IsWeaponOut = 0`.
  - **9 of 10 `Loose*` gestures played (`IsIdlePlaying = 1`)** on an unarmed/holstered NCR Trooper: `LooseSalute`,
    `LooseWaveHello`, `LooseHandsUpNoHarm`, `LooseCowerIdles`, `LooseLaughAndPoint`, `LooseWildlyAngry`,
    `LooseCheeringClapping`, `LooseSmokingStanding`, `LooseCrouchTalkA`. Only `LooseGesturePointBehind` stayed `0`.
- **Probe 7 (`Look` / `StopLook`) — [proven]:**
  - `ref.Look player 0`: body heading unchanged (`288.0 -> 288.0`, head-only tracking).
  - `ref.Look player 1`: smooth body rotation toward target (`288.0 -> 313.9` over 1.4 s). `StopLook` releases it.
- **Probe 3 (`DefaultSandboxLinkedMarker256`) — [proven]:**
  - `ref.SetLinkedReference <marker>`, `AddScriptPackage DefaultSandboxLinkedMarker256`, `EvaluatePackage` immediately
    entered `package=DefaultSandboxLinkedMarker256` (`procedure=0`, traveling to marker to sandbox).
- **Probe 6 (`UseWeapon`) — partial / note:**
  - Passing runtime `FFxxxxxx` refs as `UseWeapon` arguments in `script.run` did not fire shots (`hp 50 -> 50` for both
    `DoNoDamage` and `AlwaysHit`), likely because `UseWeapon`'s `LocationRef`/`TargetRef` console args expect persistent
    refs or EditorIDs. Keep `StartCombat` / `StopCombat` for runtime-ref fights.
- **Wired into Tower (`tower/src/direct.ts`, `mind.ts`, `speech.ts`, `npc_direct` MCP tool):**
  - Allowlisted verbs (`draw`, `holster`, `look <id> [head]`, `stop_look`, `gesture <salute|wave|hands_up|cower|laugh|angry|cheer|smoke|crouch_talk>`,
    `walk_to <id>`, `run_to <id>`, `follow <id>`, `sandbox [id]`, `combat <id>`, `stop_combat`, `flee`) are now available
    both as an optional `"action"` field in `mind.ts` (`{thought, says, action}`) and via `npc_direct`.
