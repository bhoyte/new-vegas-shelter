# Engine facts (FalloutNV.exe 1.4.0.525), checked against `fnv_decomp`

Checked 2026-11-21 against `momusdigital/fnv_decomp` `main` (70,611 of 70,611 in-scope functions match byte for byte).
The decomp's names are partly machine-proposed and its README says they "can be wrong", so each fact below says what
was actually seen. **A fact is only "proven" once a probe in the running game confirms it** (move it to the Proven
column then).

How to look things up: `build/units.json` maps every original address to its decorated name and source unit;
`include/<Class>.h` has recovered layouts with offsets; `src/generated/global_object_initializers*.cpp` names the game
settings (with PDB string evidence).

| Brief says | What the decomp shows | Consequence | Proven in game |
| :--- | :--- | :--- | :--- |
| "Breaking the 20-NPC freeze cap: hook `ProcessLists::Update`" | The 20 is a **game setting**: `iAINumberActorsComplexScene`, default `20` (`g_011cde2c`, PDB: `AiFormulas.obj`). `ProcessLists` (global at `0x011e0e80`) keeps `Actor* m_apActorCache[50]` at `+0x88` with the count at `+0x150`; a function in `src/fallout/ai/processlists.cpp` sorts it and trims the count down to that setting. | No hook. Override the GMST in the ESP (or `SetGameSetting`) and **measure** (S-03). The array is 50 long, so 50 is a hard ceiling without a real patch. What the cache gates (which actors get full AI work) is the spike's first question: "freeze" is unverified. | |
| `NiCamera::m_kViewFrustum.m_bOrtho = true` | `NiFrustum` has `union { bool ortho; bool m_bOrthographic; }` (`include/NiFrustum.h:13`). | Field exists. Ortho stays experimental: shadows, LOD fades and portal culling were built for perspective. | |
| `APP_CULLED (0x0001)` on roof meshes | `NiAVObject`: `enum { APP_CULLED = 1 }` (`include/NiAVObject.h:209`). | Confirmed. Only needed for vanilla interiors; our own Vault puts ceilings on an enable-parent layer instead. | |
| `RoomMarker` occlusion portals | `BSMultiBoundRoom`, `BSPortal`, `BSPortalGraph`, `ExtraRoom`, `ExtraPortal` all present. | Native. **Risk:** room/portal culling is decided from the camera position. A telephoto camera 3,500 units outside the rooms may see rooms culled. Test in S-02 before building the Vault around portals. | |
| Toggle a `DISABLED` flag on `NavMesh` triangles | `NavMeshTriangle` flags seen: edge bits 0-2, `0x10` (no large creature), `0x40`, `0x200` (water), `0x0FBE0000` (cover). No "disabled" bit. | Don't plan on it. Gate unbuilt wings with a locked door or an enable-parented barrier (native AI respects those), confirm in a probe. | |
| `HitData` / bone targeting for called shots | `HitData` is only forward-declared (`class HitData;` in `Actor.h`, `BaseProcess.h`, `Projectile.h`, `VATSCommand.h`); no recovered layout. | v1 called shots don't need it: roll the hit in code, then apply the outcome with vanilla actor values (`PerceptionCondition` head, `LeftMobilityCondition` legs, `RightAttackCondition` arm, ...) and a drop for disarms. | |
| `GlobalTimeMultiplier = 0.10f` | `GameTimerRecord::SetGlobalTimeMultiplier(float, bool)`, plus `QGlobalTimeMultiplier` / cache / restore. Console `sgtm` uses the same path. | Exists. Soak-test it (CP2077's time dilation crashed the render thread). Audio pitch drops with it. | |
| Lip-sync from PCM amplitude via `BSFaceGenAnimationData` | Has `SetPhonemeValue(int, float)`, `SetExpressionValue`, `SetCustomMorphValue`, `UpdateMorphs`. | Possible, but invisible from an isometric camera at 3,500 units. Deferred. | |
| `TESObjectTRIG` quest triggers | No such class. Triggers are references with a `BGSPrimitive` (box/plane/sphere). | Wording fix: disable trigger *references* (primitives). | |
| Engine-native slow-mo kill shots | `BGSCameraShot` records carry `m_fTimeMultiplier` (VATS/kill cams). | Research lead for "Hitchcock" beats using the game's own camera shots. | |
| `ProcessLists` threading | Has `RecursiveSpinLock m_kActorListLock` and `kUpdateLock`, `ActorTaskManager` (AI linear task threads). | Confirms the brief's rule: touch actors only from the main thread (xNVSE `MainGameLoop` callback). | |

## Proven in the running game (S-01, 2026-11-26)
Through the xNVSE 6.4.9 plugin API only (no offsets): see [`spikes/S-01-stage-bridge.md`](spikes/S-01-stage-bridge.md).
- `kMessage_MainGameLoop` fires every frame **from the main menu on** (first call 3.9 s after launch), on one thread.
- It **does not fire during a loading screen**: a save load silenced it for 4.5 s and ~3-4 s. Anything that needs to
  look alive across loads must not depend on the main loop alone (VaultStage's IO-thread keepalive).
- `kMessage_PreLoadGame` / `kMessage_PostLoadGame` bracket a save load; `PostLoadGame`'s success bool is the pointer
  value itself (`ref/xNVSE/nvse/nvse/Serialization.cpp:763`). `kMessage_ExitGame` fires on a normal quit (from the
  menu); a Task Manager kill gives no message.
- With the window unfocused the game runs at ~20 fps (60 focused), and while it isn't the foreground window it
  doesn't render at all (OBS game capture shows nothing); the host's machine froze hard once in that state.
- **Crash (2026-11-26):** `MarkForDelete` on 8 actors, then `PlaceAtMe` in the same cell seconds later reused one of
  the freed ref IDs and the game crashed in cell processing (`0x0040117A`). Hypothesis: freed-ID reuse vs pending
  deletion; not investigated further (spikes/S-02-squad-fight.md).
- **`TESForm::iFormID` is at +0x0C, the form type at +0x04** (decomp `include/TESForm.h:19-27`, xNVSE `GameForms.h:333`):
  proven by `script.eval player` -> `00000014`, type 59 (S-02a).
- xNVSE `NVSEConsoleInterface::RunScriptLine2` returns **true for an unknown command**: no error signal from the
  console path. `CompileExpression` does fail (returns null) on bad syntax. A cached expression evaluates in ~9 us.
- **`script.eval` compiles and then runs the expression** (`stage/vaultstage/src/plugin.cpp:320-327`: `SehCompile`,
  then `SehCall`). There is no compile-only check: an eval of `player.Kill` kills the player. Found 2026-12-01 by the
  bench's kit-probe, which ran its whole list on the player (Kill, Resurrect, Disable, Enable, MarkForDelete, tdetect,
  AddItem, ...); the player came out alive, enabled, 200 health.
- **A runtime ref written as hex (`FF00131C.SetRestrained 1`) does not compile in an expression**; it needs
  `(BuildRef 255 4892)`. The console path (`script.run`) takes the hex form. (B-01 selftest, 2026-12-01.)
- **Known to the compiler (kit-probe 2026-12-01, VaultStage 0.5.0):** StopCombat, ResetHealth, EvaluatePackage,
  SetRestrained, SetActorAlpha, AddItem, EquipItem, AddScriptPackage, `set GameHour to`, ForceWeather,
  ReleaseWeatherOverride, tdetect, SetForceSneak, SetForceRun, GetDetectionValue, GetActorLightAmount,
  GetActorProcessingLevel, GetHeadingAngle, Disable, Enable, MarkForDelete, Kill, Resurrect, GetDisabled, GetDead,
  GetRestrained, GetAV, PlayIdle, StartConversation. **Not known:** SetCameraTranslate, FireWeapon (with these
  arguments).
- **An NPC's detection record of another NPC uses engine levels** (B-01 selftest, 2026-12-01): two settlers 414
  apart in sight, the subject's record of the stimulus read level 3, value 103, believed position 0 off. The
  player's records stayed at level 0 even while detected (2026-11-30), so level 0 is a player-record quirk, not a
  broken reader. NPC-to-NPC detection worked with the bench's `tdetect` set (its real state was uncertain that run).
- **`SetForceSneak 0` did not stand a sneaking NPC back up** (B-01 sneak run, 2026-12-01): after `SetForceSneak 1`,
  `IsSneaking` stayed 1 through 20 later arms that sent `SetForceSneak 0`. A held (`SetRestrained`) actor; untested
  without the hold.
- **An actor's `GetLOS` includes its field of view**: about 90-105 degrees either side of its heading, nothing behind
  (B-01 view cone, 2026-12-01, held NPC, 3 trials). Inside the cone the angle doesn't change the detection value;
  light on the target does (100 -> 82 light: 70 -> 54 at 1000, 24 -> 15 at 2000).
- **`SetForceSneak 1` on a freshly spawned, held NPC didn't make it sneak** (`IsSneaking` stayed 0, B-01 battery 2).
- **A detection record's stamp is game time in seconds of the last sighting**; it stops when sight is lost, and the
  believed position freezes with it (B-01 memory run).

- **Raycast from a script expression (2026-11-27):** JIP LN 57.30 `GetP2PRayCastRange x1 y1 z1 x2 y2 z2 [layer]`
  (source `functions_jip/jip_fn_miscellaneous.h`, `Cmd_GetP2PRayCastRange_Execute`: default layer 6; returns the
  distance from the hit to point 2, 0 when nothing is hit). `script.eval` returns it as a number in ~1 ms. In the
  Prospector saloon a vertical ray gave ceiling = feet + 254 and floor = feet - 3.5, the same from two start heights.
  Expressions need literal numbers (no arithmetic inside the call was tried). Outside in Goodsprings, a ray straight
  up that hit nothing returned **0.000984**, not 0: Tower counts anything under 1 as no hit.

- **Listing what's around the player (2026-11-27, Goodsprings, outside, game in the background):** xNVSE
  `player.GetRefs 0 0 0 <radius>` (form type 0 = any, depth 0 = this cell, max distance from the calling ref;
  `Commands_MiscRef.cpp` `GetRefs_Execute`) returns an array; `ar_Size (...)` and `(...)[i]` read it through
  `script.eval`. 41 refs within 1200 came back with full detail in 1.4 s (evals sent 12-24 at a time), 172 within 6000.
  **Editor IDs are kept for base objects**: `GetEditorID ((BuildRef 0 n).GetBaseObject)` gave `NVFencePickBurntMid01`,
  `NVFencePickBurntPost01`, `NVFencePickBurntCor02` for the burnt picket fence, `NVFencePickBurntGate` (a door, named
  "Gate"), `DefaultRakingMarker` (idle markers), `GSSettlerCF`. `GetName` returns the literal `<no name>` for statics
  and markers. Disabled refs are listed too: a Goodsprings settler 2358 away had `GetDisabled` 1. Form types from the
  eval's `form_type` match xNVSE `GameForms.h` (0x20 static, 0x1c door, 0x2a npc, 0x30 idle marker, 0x0d sound).

- **Reading the free camera's position without a getter (2026-11-27):** no installed command returns the camera
  position as a value (JohnnyGuitar `GetCameraTranslation` writes into named script variables; ShowOff `SetFlyCamera`
  is an empty stub in source). JIP `GetReticlePos <layer>` (array; `(GetReticlePos 6)[0]` works in `script.eval`)
  and `GetReticleRange <layer> <max> 1` (distance from the camera) both cast from the main camera, the free camera
  included. Layer 15 usually hits nothing (no hit seen yet), so it returns the point at max range on the same ray: two points on the ray plus
  the distance give the camera position and angle. The check is exact (the two points were 49465.8 apart, as
  predicted). Seen in the saloon: rays from above still hit the ceiling's collision, though the ceiling isn't drawn
  from above.
- JohnnyGuitar `GetPlayerCamFOV <0 viewmodel | 1 world | 2 current>` through `script.eval` gave inconsistent readings:
  0 read 70 under the free camera after `fov 70`; in first person after `fov 75`, 1 read 75 once, then 0, 1 and 2
  all read 56.76 a minute later. Not understood; Tower records the fov it set instead.
- **First-person camera height: 118 above the feet** (saloon, two-point reticle method; four ranges on one ray agreed).
- Cell names: `GetName (player.GetParentCell)` -> "Prospector Saloon", `GetEditorID (player.GetParentCell)` ->
  "GSProspectorSaloonInterior". `(player.GetParentCell).GetName` doesn't evaluate.

- **Perception readers (2026-11-28, Goodsprings):** detection value, detection lists, `GetLOS`, `GetDetected`,
  `player.GetDetectionLevel X`, procedures (JIP's `eProcedure` order, not the decomp's `PACKAGE_PROCEDURE_TYPE`),
  package editor IDs, light, `GetPointInNavMesh`. Proven values and caveats are in [`perception.md`](perception.md).
  The HighProcess detection-list offsets `+0x25C` / `+0x260` agree between JIP's `GameProcess.h` and the decomp
  (`include/HighProcess.h:47-48`, PDB).
- **Proven 2026-11-29 (VaultStage 0.4.0 `npc.detection`):**
  - The layout is right: actor process `+0x68`, process level `+0x28`, HighProcess detection lists `+0x25C` /
    `+0x260` (`BSSimpleList` {item, next}).
  - JIP's `DetectionData` layout holds: value `+0x08` equaled script `GetDetectionValue` in 6 of 6 pairs; level
    `+0x04` reads 3 for value > 0 and 0 otherwise.
  - Location `+0x0C` is the last position fix: (0, 0, 0) if the target was never placed.
  - Time `+0x18` is real-time seconds at that fix, NaN if never placed; its zero point is unknown.
  - **Except for records of the player:** `+0x04` read 0 in every read on the tour, even at value 154 and in sight.
    Don't use the level; use the value.
  - Script `GetDistance` returns 3.40282e+38 (FLT_MAX) for an actor in another cell.
  - Details in [`perception.md`](perception.md).

## Version pin

- The decomp is the **Steam** release **1.4.0.525**. Its README: the Steam file as installed has its code encrypted on
  disk, so matching needs a plain copy (`build/image_check.json` holds SHA-256 probes per code range).
- xNVSE and the 4GB patcher also target 1.4.0.525. GOG/Epic copies: check before anything else (S-00).
- The decomp contributors' own work is CC0; that never covers the game itself. Use it as a reference for addresses
  and layouts, and never ship code copied from it into a public plugin without thinking about that line.

## 2026-12-02: detection
- The detection value is `AiFormulas::GetActorDetectedTarget` (0x00642ed0, misnamed `ComputeDamageResult` in the decomp)
  fed by `Actor::GetDetectionLevelAgainstActor` (0x008a0d10). Full formula and its check in [`detection-formula.md`](detection-formula.md).
- `tdetect` turns off all actors' detection (proven in game). Use `player.SetAV Invisibility 1` to hide the player.
- Detection returns -100 when either actor is >= 8192 from the player (decomp; not probed).

## 2026-12-02: second delete-then-spawn crash, now with a named stack
- Bench arm 2 of the unheld-hearing run: `clear` (Disable + MarkForDelete of an NCR trooper and a Powder Ganger, both
  from leveled lists), then an immediate `spawn` of a new pair. `EXCEPTION_ACCESS_VIOLATION` on the main thread.
  Log: [`spikes/B-01-runs/2026-12-02-crash-delete-scripted-then-spawn.log`](spikes/B-01-runs/2026-12-02-crash-delete-scripted-then-spawn.log).
- The decomp names the stack: `Main_OnIdle` -> `TES_RunScripts` -> `TESObjectCELL::RunScripts` (0x0054c740) ->
  `TESObjectREFR_RunScript` (0x00565870) -> `ExtraDataList::GetScript` (0x00418800) -> `GetExtraData` -> crash. The
  game's per-frame object-script pass over the cell's references touched one that had just been deleted.
- Same shape as the S-02 crash (2026-11-26: delete, then spawn at once, crash in cell processing). Twice now, both with
  actors that carry object scripts (NCR troopers, Powder Gangers). Settlers were deleted and respawned all evening
  without a crash. Not proven that scripts are the factor; it fits the stack.

## 2026-12-03: the delete-then-spawn crash, explained from the decomp (fix untested in game)
- **Third crash, same stack** (bench arm A: NCR trooper + Powder Ganger, delete with a 5 s gap before the next spawn,
  crashed at cycle 4; `CrashLogger.2026-12-03-19-22-28.log`). So the gap doesn't matter. Freed IDs are reused every
  cycle (`FF00131C`/`D` each time) without crashing, so ID reuse isn't the cause either.
- **Mechanism (read in the decomp):**
  1. `TESObjectCELL::RunScripts` (0x0054c740) walks the cell's *scripted-reference list* (loaded cell data +0x4c) every
     frame and runs each reference's scripts, disabled ones too.
  2. `TESObjectREFR::AddReferenceItem` (0x00574b30) / `AddBoundObjectItem`: when an item **with a script** goes into
     the inventory of a reference **with no script of its own**, the reference is added to that list
     (`TESObjectCELL::AddScriptedRef` 0x00545560).
  3. `TESObjectCELL::RemoveReference` (0x0054ca90) only calls `RemoveScriptedRef` if **the reference itself has a
     script**. An unscripted actor carrying a scripted item is never taken off.
  4. `MarkForDelete` on a runtime reference queues it on `Script::ReferencesToDelete`; the per-frame script-action pass
     (0x005aa720) does a bare `delete`. The cell's list now holds freed memory; the next `RunScripts` reads it.
  Fits every observation: settlers (no scripted items) never crashed; troopers and gangers (leveled-list gear) did.
- **Fix in the bench, using the engine's own commands:** `RemoveAllItems` before `Disable` + `MarkForDelete`;
  `TESObjectREFR::RemoveItem` calls `RemoveScriptedRef`.
- **Proven in game 2026-12-03:** with the inventory emptied first, 40 delete/spawn cycles of NCR trooper + Powder
  Ganger pairs with **no gap** (80 spawns in 149 s, every new actor reusing a freed ID 0.3-0.7 s after its delete): no
  crash; then 20 settler cycles, no crash; game still at 60 fps (runs `20261204-004122-ds-E-scripted-emptied-gap0`,
  `20261204-004351-ds-B-settlers-gap0`). The old way crashed at cycle 1-4 in all three tries.

## 2026-12-05: crash: a travel package whose linked marker we deleted (strong evidence, NOT reproduced)
- Probe 506 sent a settler to a mark: `PlaceAtMe XMarkerHeading` -> `SetLinkedReference <marker>` ->
  `AddScriptPackage DefaultTravelToLinkedPackage64` (FalloutNV.esm 0017BA1E). It worked (walk ~97 u/s, run with
  SetForceRun ~370 u/s, stops 60 from the mark). At the end the bench removed the settler and then the job ran
  `Disable` + `MarkForDelete` on the marker. The game crashed at once on an AI linear task thread:
  `TESPackage::GetLocationCoord` (0x00675de0, package.cpp) <- `HighProcess::UpdateActorStateWithOptions` <-
  `HighProcess::Update`, with the settler still high-process and still on that package (crash log in
  `spikes/B-01-runs/2026-12-05-crash-deleted-linked-marker.log`). The package's location is the linked ref; it was gone.
- **Evidence, not proof:** the crash came 1 s after the marker's delete, and the log shows the AI resolving that exact
  package's location for that settler. Never reproduced. Also unexplained: the settler was still high-process with the
  package, though the bench had removed it 2 s earlier.
- **What it suggests:** a marker must not be deleted while an actor's package still uses it as its location (here, the
  linked ref of a travel package). A marker nothing refers to is an ordinary reference. (An earlier line here said
  "never delete a marker": that over-generalized the one cause, corrected 2026-12-05.) Before that, release the actor: `RemoveScriptPackage`,
  reset its linked ref (`SetLinkedReference` with no target), `EvaluatePackage`, and only then anything else.

## 2026-12-05 11:33: crash in a bighorner's sandbox scan (cause NOT isolated)
- During the witness test (job 516) the game crashed on an AI linear task thread: a vanilla Young Bighorner
  (00107077, package DefaultSandboxEditorLocation16) choosing a sandbox activity: `ScanSandboxTargets` (0x009f54d0)
  -> `TESDataHandler::GetReferencesInArea` -> `TESWorldSpace::EnumReferencesCloseToPoint` ->
  `TESObjectCELL::EnumReferencesCloseToPoint` (0x0054da20) read through a bad pointer (eax = ecx = 0x401990D0, which the
  crash logger couldn't name). Log: `spikes/B-01-runs/2026-12-05-crash-sandbox-scan.log`.
- **What the evidence does and doesn't say:** none of our actors (FF...) or markers appears anywhere in the crash log.
  Our last deletions were at the end of job 515, about 2 minutes before; job 516 crashed mid-fight, before its own
  removals. Jobs 510-515 had spawned settlers outside the bench (a marker's PlaceAtMe, so they'd stand where asked)
  and removed them with the bench's order (RemoveAllItems, Disable, MarkForDelete) but not through the bench (no
  stillOurs check, no roster). A first write-up called our deletes "the likeliest cause" and set a rule; the host
  rejected both: it's a theory, not an isolated cause. Open.
- Isolating it needs a reproduction, not a rule (plan in now.md).

## 2026-12-05 16:11: crash on the main thread, heap free-list during end-of-frame deallocation (recorded, not explained)
- Stack: `Main_OnIdle` -> `Main_Swap` (0x0086ff70..) -> `BSNiAllocator::Deallocate` -> `MemoryManager_Deallocate` ->
  `AbstractHeap::CoalesceFreeBlocks` -> `RemoveBlockFromFreeList` -> `HeapFreeBlock::RemoveFromFreeList` (0x00aaa60a):
  the heap's free list was already damaged when a block was freed. Log `spikes/B-01-runs/2026-12-05-crash-heap-mainswap.log`.
- `crash_check`: no register or stack value inside any of the 354 references the bench recorded; no runtime ref named.
- The last commands the game acknowledged (VaultStage events + command files, now printed by `crash_check`):
  a spawn-at of a Powder Ganger with Tower's free camera up: marker placed, Disable + MarkForDelete on the marker,
  GetName / GetBaseObject on the new ganger, `SetAngle Z 180`, `SetRestrained 1` at 21:11:27.081 UTC; then nothing; the
  heartbeat at 21:11:30.2 showed fps 0, stalled 3045 ms. Heap damage shows up later than its cause, so these are the
  last things that ran, not a cause.

## 2026-12-05 16:32: crash on the main thread while disabling a bench trooper (recorded; first crash the lifecycle log names)
- Stack: `Main_OnIdle` -> `TESMain_OnIdle_PostThreadsProcess` -> `Script_RunDelayedScriptActionsOnReferences`
  (0x005aa720, the queue that runs console/script Disable and MarkForDelete after the AI threads) ->
  `TESObjectREFR::Disable` -> `ProcessLists::NullOutTargetRef(Actor*, bool)` (0x0096f600, crash at 0x0096fc01).
  Log `spikes/B-01-runs/2026-12-05-crash-disable-nullouttarget.log`.
- `crash_check`: two stack values point into **FF001321, the NCR Trooper the bench spawned at 21:32:19 and was removing**
  (+0x0 and +0x94); the log names it (flags DISABLED, TARGETED). Last commands acknowledged: the bench's removal of it,
  `RemoveAllItems` at 21:32:50.359 and `Disable` at 21:32:50.458; then the heartbeat stalled.
- Context: Tower's free camera was up; the trooper and a Powder Ganger (enemies) were both held 150 apart. The same
  removal ran many times today without a crash. NullOutTargetRef clears other actors' references to the one being
  disabled; why it failed here isn't known.

## 2026-12-05 17:11: crash on the main thread projecting a decal onto a ganger spawned 4 s earlier (recorded)
- Stack: `BGSDecalManager::AddProjectedDecalRecurse` (0x004a2070, twice) -> `NiAVObject::Update` (0x00a59c60, crash at
  0x00a59c81). The log names the 3D root (a BSFadeNode) of **FF001323, a Powder Ganger the bench spawned 4.1 s before
  the crash** (as "stimulus", at the start of a fight). No register or stack value pointed at the reference itself:
  the path went through its 3D node. Log `spikes/B-01-runs/2026-12-05-crash-decal-newganger.log`.
- Last commands acknowledged: the perception watcher's reads (GetLOS, GetDetectionValue, GetCombatTarget), all
  read-only, in the same frame.
- Decals are blood and bullet marks; the fight had just started. Why projecting one onto this actor failed isn't known.
- Diagnostics added after: crash_check gives each named runtime ref's lifecycle story and how long before the crash it
  was spawned (it had only listed the id).

## 2026-12-05 17:45: crash on an AI linear task thread while blending a walk animation, our trooper on the stack (recorded)
- Thread `[FNV] AI Linear Task Thread 1`, access violation in `InterlockedDecrement` called from 0x00a3066b. The stack
  holds a `NiControllerSequence` named `__TempBlendSequence__`, a `NiTransformInterpolator`, a `BSAnimGroupSequence`
  `Characters\_Male\Locomotion\Male\mtforward.kf`, a `NiControllerManager`, and (slot 35) the `Character`
  **FF001322, an NCR Trooper the bench spawned 7.9 s before** (role "subject"). Log
  `spikes/B-01-runs/2026-12-05-crash-anim-blend-trooper.log`.
- What was happening: subtitle spike 2, third run (the first stopped on a script error, the second completed). The trooper was spawned held (SetRestrained 1), a
  Powder Ganger was spawned, and the trooper was released (SetRestrained 0) about 1 s before the crash, so it had just
  started walking/fighting. Tower was placing a HUD text tile over its head (SetUIFloat on our injected
  `HUDMainMenu/VSBubble`) twice a second, and reading its position.
- Last commands acknowledged: the perception watcher's reads and the spike's GetPos reads of the two actors, then
  SetUIFloat x/y on the tile, then a GetPos X (the crash came in that frame).
- Why blending this walk animation failed isn't known.

## 2026-12-05 20:26: crash on the main thread updating the HUD's compass icons while the horde was being spawned (recorded)
- Main thread, access violation at 0x00a5e378 (called from 0x00a5db3e, 0x00a59c89, 0x00713ea2). `ebx` is the
  `HUDMainMenu` NiNode (25 children; two show as "(null)"); the stack holds `MenuRoot` and a `compass_npc_icon` node
  (the compass's group had 10 NPC icons). Log `spikes/B-01-runs/2026-12-05-crash-hud-compass-horde.log`.
- What was happening: horde test run 1 (`2026-12-05-horde-run1.log`), Doc Mitchell's porch, overhead camera with the
  vanilla HUD hidden by `SetHUDVisibilityOverride 0` (the compass is hidden, not removed). Three defenders up (a member
  settler, two troopers; the member's line tile injected into HUDMainMenu earlier in the session); the bench was
  spawning 6 Powder Gangers one after another. Three were up (FF001325, FF001327, FF00132D, the last ~1 s old); the
  last command acknowledged was the fourth one's `PlaceAtMe VarPowderGangerAll` on its spawn marker (FF00132C), in
  the frame of the crash. The perception watcher's
  reads (GetPos, GetName, GetCombatTarget, GetRefs for the place) were in the same frames.
- crash_check matched `edx` (0x401d306c) to markers deleted an hour earlier (FF00131C/FF00131D): an address reused
  since, so not taken as ours. No runtime ref named in the log.
- Why updating a compass icon failed isn't known.

## 2026-12-05 20:39: crash on the main thread while the bench cleared a dead ganger's items (recorded)
- Main thread, calltrace 0x004ab128 <- 0x004ab057 <- 0x004ac4c2 <- 0x00605e14 <- 0x0057119b <- 0x008f6c97 (the logger
  flags the stack as possibly corrupt). The stack holds the `Character` **FF001320** (a Powder Ganger the bench spawned
  as horde1 69 s before, dead by then), its `ExtraDataList`, its `TESNPC`, and head parts: a `NiNode` "Hair CowboyHat02
  (001083E0)", `FaceGenHairHat` and `FaceGenHairNoHat` shapes, `BSFaceGenNiNodeBiped`. Log
  `spikes/B-01-runs/2026-12-05-crash-clear-removeitems-hat.log`.
- What was happening: the end of horde test run 3: the bench's `clear` was removing the roles one by one (member,
  two troopers done); the last command acknowledged was `FF001320.RemoveAllItems`, in the frame of the crash.
- crash_check's ecx/02 match (0x401940d0) is a spawn-marker address reused all through the run; slots 27/41 are
  FF001320 itself.
- Why removing this dead actor's items failed isn't known.

## 2026-12-06 08:57: crash on an AI linear task thread loading an animation for a settler spawned 0.6 s earlier (recorded)
- Thread `[FNV] AI Linear Task Thread 1`, calltrace 0x00a2ee20 <- 0x00a31d70 <- 0x004ad22a <- 0x00a32cb4 <- 0x0040b46d
  <- 0x0040f6f3 <- 0x00490af4. `ebx` a `NiMultiTargetTransformController`; the stack holds a `BSAnimGroupSequence`
  `Characters\_Male\sneakh2hattack7up.kf`, a `NiControllerManager`, and the 3D root (`BSFadeNode`) of a
  **Goodsprings Settler**: FF00131E, which the bench had spawned as "member" **0.6 s before** (crash_check named it from
  the log; no register or stack value matched our recorded addresses). Log
  `spikes/B-01-runs/2026-12-06-crash-anim-newsettler.log`.
- What was happening: the start of the fixes check (a fresh game session, Doc Mitchell's porch, overhead): the member
  settler had just been placed, its spawn marker deleted, and the bench was placing the next marker
  (`player.PlaceAtMe XMarkerHeading`) for the first trooper.
- Why this animation failed to load on the new settler isn't known.

## 2026-12-06 10:19 (game time): the game hung after a script compile exception (recorded; no crash log)
- VaultStage.log: `script.eval compile EXCEPTION: ar_Size (GetPointInNavMesh -72500.0 -4750.0 8311.1 0 600.0)`, then
  nothing: the main loop went silent (heartbeats stopped; Tower: STALLED, loop silent 194 s and counting). The plugin
  caught the access violation (0xC0000005) inside `CompileExpression`; the frame never finished. No crash log.
- What was happening: the start of siege test 1 at site 1. The player had just been moved there (SetPos X/Y/Z, then
  4 s), made invisible (the bench's `player` step), and the bench was snapping the first trooper's spawn point to the
  navmesh (`GetPointInNavMesh`, the same expression form used for every spawn so far). A job before it (607) was
  stopped by hand right after the same teleport.
- Why compiling that expression faulted this time isn't known.
- Diagnostics added after: crash_check now notices when the game kept talking well after the newest crash log and
  reports a hang (VaultStage.log's last lines, the last commands) instead of analysing an old crash.

## 2026-12-06 10:42: crash on the main thread in the memory heap, the first spawn of a test started as the save loaded (recorded)
- Main thread, calltrace all in 0x00aa2xxx-0x00aaaxxx (0x00aaa60a top); a `MemoryHeap` on the stack, a water node
  (`WaterP1x4`), a TileText, the PlayerCharacter. No ref of ours named or matched. Log
  `spikes/B-01-runs/2026-12-06-crash-heap-first-spawn.log`.
- What was happening: siege test 1's third try, which had been queued to start the moment a new game session reached
  VAULT. It started as the save finished loading (Tower read 52 fps, not yet 60), moved the player to site 1, then
  placed the first trooper; the last commands were that trooper's `PlaceAtMe` and its spawn marker's `Disable`.
- The host's point (2026-12-06): tests that start the instant the game is up don't give it, or the host, a chance to
  settle (pop-ups not cleared). Not shown to be the cause; it can't help. Jobs no longer start on a new session.

## 2026-12-06 11:35: the same heap crash, the second trooper, right after the teleport to site 1 (recorded)
- Main thread, the same frames as 10:42 (top 0x00aaa60a, 0x00aa9e73, 0x00aaa6bd, ... 0x00aa22e2), then 0x00c45c4b,
  0x00c45a9e; a `MemoryHeap`, a `BSCullingProcess`, the `Sun`, `NiDX9Renderer`, the "WorldRoot Camera", the scene
  graph, the PlayerCharacter. No ref of ours named or matched. Log `spikes/B-01-runs/2026-12-06-crash-heap-second-trooper.log`.
- What was happening: siege test 1 started on the host's F8 with the game settled (5+ steady reads, no menu). The job
  moved the player from Doc Mitchell's porch to site 1 (~6,500 units, `SetPos` X/Y/Z), waited 4 s, made the player
  invisible, and placed the garrison. The first trooper was up; the last commands were the second trooper's
  `PlaceAtMe` and its marker's `Disable`. The host saw a trooper's weapon appear in mid-air with no body, then the crash.
- **Observed, not explained:** the three tries of this test all failed in its first seconds, at the same point (the
  teleport, then the first or second trooper): 10:19 hang compiling the first trooper's navmesh check, 10:42 and 11:35
  this heap crash. Spawns elsewhere today (the porch, earlier site-1 runs reached by walking or a short move) ran
  hundreds of times. What differs here is a long teleport just before. To learn from it, the next run waits after the
  teleport until the game reads settled again (the same check as F8's), then places the garrison.

## 2026-12-06 11:57: the heap again, this time with a trooper's rifle and shell-casing models on the stack (recorded)
- Main thread, 0x00aa9a41 <- 0x00aa9c1c <- 0x00aa9953 <- 0x00aa7b5b <- 0x00aa4136 <- 0x00aa22e2 (the same allocator
  frames as 10:42 and 11:35) <- 0x00aa1480 <- 0x00a5ecfa ... A `MemoryHeap`; two "Scene Root" nodes holding shell-casing
  models (357default, 9mm, 10mm, 44magdefault, 45_70default, mm5_56default); a `HighProcess` of an NCR Trooper; a
  `TESObjectWEAP` Service Rifle; and the extra data of **FF001326, the garrison trooper d5, spawned 17 s before**.
  Log `spikes/B-01-runs/2026-12-06-crash-heap-trooper-firing.log`.
- What was happening: siege test, 5th start, on F8. This time the teleport was followed by a settle wait (settled in
  10 s, nothing in the way), the camera went to option 3, the hold marker and garrison were placed and linked, wave 1
  (4 gangers) spawned and ran in; the fight started ~3 s later. The crash came ~10 s into the first firefight.
- The logger's memory picture, the five crashes since yesterday evening: virtual 1.84-1.92 of 4 GiB, pools 60-67 %
  of 132 MiB, physical ~800 MiB in every one. **"Failed to get stats for heap 0" appears in the three site-1 heap
  crashes (10:42, 11:35, 11:57) and not in the two before (20:39, 08:57)**; those three also had 35 cells loaded, the
  two before 25. Observed, not explained.
- So the settle wait after the teleport didn't stop it here: it got further (into the fight) and fell over in the heap.
- For reference: the game runs on its own heaps; xNVSE's nvse_config.ini sets DefaultHeapInitialAllocMB = 500 and
  FileHeapSizeMB = 64; no heap replacer (NVHR) is installed.
- Diagnostics added after: crash_check prints the logger's memory picture (virtual, pools, heap 0, loaded cells).

## 2026-12-06 12:35: the heap again, on an AI thread with the audio manager, 1 s after the teleport, nothing spawned (recorded)
- `[FNV] AI Linear Task Thread 2`, 0x00aaa60a <- 0x00aa9e73 (the same top frames as 10:42 and 11:35) <- 0x00aa9213 <-
  0x00aa7b33 <- 0x00aa3f90 <- 0x00aea5f7 <- 0x00ae5b82 <- 0x00ae5a10 <- 0x00ad7435 <- 0x00837a0f <- 0x00623ee3. A
  `MemoryHeap`, `BSAudioManager`, `BSWin32Audio`. Virtual 1.86 of 4 GiB, pools 59 %; heap 0 readable this time (the
  "no stats" line isn't there). Log `spikes/B-01-runs/2026-12-06-crash-heap-on-teleport.log`.
- What was happening: the 6th start of the siege test, on F8, **before anything was spawned**: the job's first step
  (`cam_leap`, to leave the last run's overhead) moved the player from where the save loaded (Doc Mitchell's porch) to
  site 1 with `SetPos` X/Y/Z, then reset angle, fov, alpha and the fall setting; the F8 notice tile was being injected
  and shown in the same frames. Crash ~1 s after the move.
- Four of today's crashes came in the seconds-to-a-minute after the same long `SetPos` jump to site 1 (10:42, 11:35,
  11:57, 12:35; and the 10:19 hang). This one needed nothing but the jump (and the notice tile). Not explained.

## 2026-12-06 13:09: siege with no teleport reached wave 3; crash on an AI thread in a Young Bighorner's sandbox package (recorded)
- `[FNV] AI Linear Task Thread 1`, the logger flags a corrupt stack (0x102f002a) above 0x0054daa9 <- 0x00588672 <-
  0x0046f2dd <- 0x009f560f <- 0x009f48a4 <- 0x0092a6e3 <- 0x008f0bd9 <- 0x00886799 <- 0x0096bea1 <- 0x008c7e74. The
  stack holds the worldspace and a cell (Mojave Wasteland), `SandBoxActorPackageData`, a `TESPackage`, and a
  **Young Bighorner** (a wild creature at site 1, not ours): its `HighProcess` and `ActorMover`. crash_check's matches
  are spawn-marker addresses reused all day. Virtual 1.91 of 4 GiB, pools 67 %, 25 loaded cells, heap 0 readable.
  Log `spikes/B-01-runs/2026-12-06-crash-siege-wave3.log`.
- What was happening: siege test 3, loaded from a save made at site 1 (no teleport), F8. Wave 1 (4) and wave 2 (6)
  fought and died (all 5 troopers alive); wave 3 (9 gangers) was 25 s into its fight, 24 actors placed so far
  (5 troopers, the hold marker, 10 bodies, 9 gangers). fps 58-60 throughout.
- Why the bighorner's sandbox package failed isn't known.

## 2026-12-06 14:23: the heap again, placing the third trooper, no teleport, 11 s after the save loaded (recorded)
- Main thread, **the same frames as 10:42, top to bottom** (0x00aaa60a <- 0x00aa9e73 <- 0x00aaa6bd <- 0x00aa9991 <-
  0x00aa9c89 <- 0x00aa9953 <- 0x00aa7b5b <- 0x00aa4136 <- 0x00aa22e2 <- 0x00870552 <- 0x0086eded <- 0x0086b3e8, the
  main loop). A `MemoryHeap` on the stack, nothing else named. Heap 0: "Failed to get stats" (the logger couldn't read
  the main heap). Virtual 1.82 of 4 GiB, pools 60 %, 25 loaded cells. No ref of ours on the stack.
  Log `spikes/B-01-runs/2026-12-06-crash-heap-garrison-d3.log`.
- What was happening: holding-ground experiment 1, loaded from the site 1 save (player checked within 400 of site 1:
  **no teleport**), F8. The settings read went through (twelve GMSTs, a combat style, two packages); the hold marker,
  d1 and d2 were placed, d3 (FF00131C) came into high process, then its spawn marker's `Disable` was the last command
  (with the F8 notice tile being hidden and the tower's position reads of d1/d2/hold in the same frame). Main loop
  stalled; crash 3 s later. The host saw one trooper appear.
- Timeline from the events file: the game process started 19:23:15 UTC, the save finished loading at 19:23:31, F8 at
  19:23:38, crash 19:23:42: **the process was 26 s old and the save had been loaded 11 s.**
- **What this changes:** the long `SetPos` jump is no longer needed to explain this crash; it happened with no jump.
  The frames say where the damage was *found* (the main heap's allocator walking its own bookkeeping) not where it was
  *done*; heap 0 unreadable in 4 of the 5 fits a heap whose bookkeeping was already damaged. What the five share:
  site 1 (by jump or by save), the main game heap, and something new being loaded or placed (cells, troopers, their
  gear). Time since load doesn't line up (7, 1337, 929, 268, 11 s), nor does time since F8 (-, 7, 42, 1, 4 s).
- Diagnostics added: crash age is now worked out from the events file (process age, time since the last load, F8);
  the table for every crash since 12-05 is in `spikes/B-01-runs/2026-12-06-crash-heap-garrison-d3.log`'s notes below.
- Gap: every spawn test today that crashed in its first seconds was at site 1; the hundreds that didn't were on the
  porch. We have not run the same job anywhere else but site 1 since. A control at another open slope would tell site
  1 apart from the job.

## 2026-12-06 14:54: AI thread crash 3 s after the bench deleted a marker that actors' packages pointed at (recorded)
- `[FNV] AI Linear Task Thread 1`, top 0x00678f57 <- 0x0090aa4c <- 0x008da7fc <- 0x008efc5c <- 0x00886799 <- 0x0096bea1
  <- 0x008c7e74. On the stack: the `HighProcess` and `Character` of **FF00131A (d1, NCR Trooper) running
  `DefaultFollowLinkedClose`**, whose linked ref was the hold marker; also FF00132D (ganger g5, dead, linked to the
  hold with a travel-to-linked package). Virtual 1.90 of 4 GiB, pools 67 %, heap 0 readable.
  Log `spikes/B-01-runs/2026-12-06-crash-clear-hold-marker.log`.
- What was happening: holding-ground experiment 1 had finished (all of B, C, D logged). The bench's `clear` went
  through its roles in order: the hold marker first (`RemoveAllItems`, `Disable`, `MarkForDelete`, the last three
  commands), before any of the actors linked to it. Main loop stalled; crash 3 s later.
- **This one has a mechanism we can see**: an AI package whose target (the linked ref) was deleted out from under it,
  on the thread that runs packages, with that actor on the stack. Fix to the bench's own path, not a redesign: clear
  removes actors before markers, and a ref is unlinked from anything linked to it before it is deleted.

## 2026-12-06 16:13: hang, ours: two copies of a test ran at once and replaced each other's actors mid-fight (recorded)
- No crash log; the main loop stalled and never came back. VaultStage caught an access violation (0xC0000005) in the
  last command it ran, `FF001339.RemoveAllItems`: a Powder Ganger in the middle of a fight being deleted.
- **Cause, ours:** job 644 (experiment 2) was meant to be stopped but wasn't (the stop file was named
  `644-hold-exp2.ps1.stop`; the runner wants `644-hold-exp2.stop`), so it and its replacement 649 both waited for F8
  and both started on the one press. The bench's `spawn` replaces a role that already exists (delete the old, place
  the new), so the second copy's garrison deleted the first's 5 s after it was placed (the troopers the host saw
  patrolling were the second set), and the second copy's wave deleted the first's six gangers one by one while they
  were fighting. The hang came on the sixth. Logs: `spikes/B-01-runs/2026-12-06-hold-exp2-double*.log`,
  ref-lifecycle.jsonl 21:12:02-21:13:32.
- What it teaches about the engine: deleting (RemoveAllItems / Disable / MarkForDelete) an actor that is in combat,
  with others targeting it, five times passed and the sixth hung the game. Our clean-up only deletes after a fight.
- Fixes: `game_settled` takes `claim`: one F8 press starts one job (the first to claim it); the hold jobs claim. Stop
  files are `<job name without .ps1>.stop`.

## 2026-12-06 16:34: the heap again, on an AI thread, as the wave was placed, at site 2 (recorded)
- `[FNV] AI Linear Task Thread 1`, 0x00aaa60a <- 0x00aa9e73 <- 0x00aaa6bd (the same allocator frames as 10:42, 11:35,
  12:35, 14:23) <- 0x00aa9985 <- 0x00aa9c1c <- 0x00aa9953 <- 0x00aa7b5b <- 0x00aa4136 <- 0x00aa22e2 <- 0x00aa1480 <-
  0x00a40448 <- 0x00cfcc2c <- 0x00a32ff4 <- 0x00a308c9 (animation: an `NiControllerSequence`, a `BSAnimGroupSequence`,
  `sneakmtturnleft.kf`). On the stack: troopers d4 and d5 (high process, Service Rifle), each with a **run-time
  current package** (FF00132A, FF00132D: the combat packages the engine makes when they go into combat).
  Heap 0: "Failed to get stats". Virtual 1.95 of 4 GiB, pools 68 %, **36 loaded cells**.
  Log `spikes/B-01-runs/2026-12-06-crash-heap-exp4-wave.log`.
- What was happening: experiment 4 at site 2, the same session as experiment 2's clean run 10 min before (game up
  866 s, one save load 752 s before, one `player_goto`). Garrison placed and 20 s quiet went fine; the wave of 6
  gangers was being placed (the 5th spawn: marker placed, moved) and the troopers had just gone into combat.
- **What this changes:** this is the first heap crash away from site 1, so "site 1" is out as the common thread. The
  six heap crashes (10:42, 11:35, 11:57, 12:35, 14:23, 16:34) share the main heap's allocator finding its own
  bookkeeping damaged, at a moment when something new is being loaded (cells after a jump, troopers and their gear,
  a wave going into combat). The damage was done earlier, by something we can't see from the crash.
- crash_check read FF00132A as one of our spawn markers: the game gives runtime references and runtime packages ids
  from the same FF counter, and a freed marker's id came back as d4's combat package. It now lists FF ids under
  "Current Package:" as run-time packages, apart from references.
- Gap: we only see the heap when it has already failed. Nothing tells us when it went bad.

## 2026-12-06 18:25: the heap watch dated the damage: heap 0 went bad while the garrison was being placed (recorded)
- First run with VaultStage 0.6.2's heap watch (heap 0's full stats every 5 s, the CrashLogger call). Healthy checks
  all session: ~105-130 of 500 MiB used, ~95k blocks, 4.7-5.7 ms a check. The plugin's dump of the walk's code
  (0x00aaa0e0: `55 8b ec 83 ec 24 89 4d e0 8b 45 e0 05 d8 20 00 00 50 ff 15 5c f0 fd 00` = push ebp; ...; lea of
  this+0x20d8; call [EnterCriticalSection]) shows the walk takes the heap's lock at +0x20d8: our offset was right and
  the check can't race the AI threads.
- **Last good check 23:25:25.606 UTC; first failed check 23:25:30.603** (0xC0000005 inside the walk, lock released),
  again at 35.618; the game crashed at 23:25:36 on the main thread (top 0x008d08aa), CrashLogger: "Failed to get stats
  for heap 0". Log `spikes/B-01-runs/2026-12-06-crash-heap-watch-first.log`.
- **What ran in those 5 s** (experiment 4's garrison, ref-lifecycle.jsonl and the command log): the hold marker and
  five post markers placed (each with the bench's spawn marker: PlaceAtMe XMarkerHeading, SetPos x3, SetAngle,
  Disable, MarkForDelete), JIP `GetPointInNavMesh` evaluated 5 times per spawn (8 spawns' worth), the roster reads,
  then **the first trooper `PlaceAtMe VarNCRTrooper` at ~23:25:30.45, about 150 ms before the failed check**. Nothing
  else of ours was running (no wave, no fight).
- So the damage is done in the placing, not in fights or teleports. Which call (the trooper's placement and gear, a
  marker's delete, the navmesh array evals) is the next question: VaultStage 0.6.2's `mem.trace` checks the heap after
  every command and every frame and logs the first failure with what passed before it.

## 2026-12-06 19:37: the same run under mem.trace: no damage (recorded)
- Experiment 4 again, same site, same steps, with VaultStage's mem.trace on from F8 to the end: heap 0 checked after
  every command and at every frame start. **9,192 checks, every one good** (4.8 ms median, 9.9 ms worst); heap 0
  ended at 129 MiB, ~98k blocks. No crash.
- The checks slowed the game: frames ran down to 6 fps when the bench sent many commands at once (up to 64 commands a
  frame x ~5 ms), median 54.
- So the same sequence that damaged the heap at 18:25 (within 150 ms of the first trooper's placement) didn't damage
  it this time. One run proves little, but it fits damage that depends on timing (something racing the main thread,
  e.g. a model or texture load in the background) rather than on one bad call; slowing the main thread with checks
  could hide it. Not shown.

## 2026-12-06 19:50: a different crash: illegal instruction in a melee ganger's throw animation; the heap was healthy (recorded)
- Main thread, `EXCEPTION_ILLEGAL_INSTRUCTION`, top 0x00a32cf4 <- 0x00537be2 <- 0x008b0b91 <- 0x004ab99b <- 0x008c7ac6
  ... (actor update). On the stack: a `BSAnimGroupSequence` "Characters\_Male\1gtattackthrow3.kf" (a throw attack),
  `NiMultiTargetTransformController`, and **FF001330, a Powder Ganger (PowderGangerMeleeAAMTEMPLATE) with a Pool Cue**,
  placed 5.5 s before, in combat (run-time package FF001331). Log `spikes/B-01-runs/2026-12-06-crash-exp5-waveA.log`.
- **The heap watch tells this one apart**: the last check 3 s before was good, and CrashLogger read the Default Heap
  fine this time (150.8 of 500 MiB). So not the heap family: an illegal instruction is a jump into something that
  isn't code (a stale or bad pointer), here in the animation of a ganger throwing (dynamite) while holding a pool cue.
- What was happening: experiment 5, wave A. The 6 gangers were placed 2,500 north and **were shot while still being
  placed**: by the time the job set their Health to 300, three had taken damage (Health -6.6, 31.8, 13.8 of 40; the
  first was already dying and was set back to 253). The crash came ~3 s later, in the fight. FF001330 was the third
  (13.8). Whether raising a dying actor's Health matters here isn't known; the next try avoids it (placed 4,000 north,
  out of sight, Health set before they move).

## 2026-12-06 19:56: experiment 5 under the frame-only trace: no crash, heap clean, full speed (recorded)
- mem.trace once a frame (commands off) for the whole run: **13,827 checks, all good; fps median 60, lowest 53.9.**
  The frame-only trace is cheap enough to leave on for test runs.
- Two clean runs in a row under a trace (19:37 every command, 19:56 every frame), against crashes in most untraced
  runs today. Still too few runs to say the trace hides the damage.

## 2026-12-06 22:31: crash 4 s after a far `player_goto` (site 2 -> north-east of Nellis), in a game object's animation; heap healthy (recorded)
- Main thread, access violation, top 0x00a308b3 <- 0x00418d2f <- 0x0086894c <- 0x0086eae4 <- 0x0086b3e8 (main loop).
  On the stack: an `NiControllerManager` and a vanilla reference **0017363D "EMTOverpassPillar"** (its base 00161FC1
  also names a `TESSound`: an animated, sounding static), in a Wilderness cell of the destination; and a **Mister
  Gutsy (CrMisterGutsyNellis)** sandboxing nearby (the creature our map listed there). Heap 0: the last check 4 s
  before was good and CrashLogger read the heaps fine. Log `spikes/B-01-runs/2026-12-06-crash-goto-nellis.log`.
- What was happening: probe 3 (npc-direction.md). The job's first step: `player.MoveToCell` 13,000 units from site 2
  (78,700 x, the far north-east) to a spot with chairs; the game was settled before it. Nothing else of ours ran: no
  spawns yet. The crash came while the destination's cells were being attached.
- So, like 12:35 (crash 1 s after a jump, nothing spawned), a far move alone can bring the game down; this time not
  the heap. Two such crashes in ~15 far moves today (both long jumps into areas loaded for the first time in the
  session).
- crash_check claimed the bad pointer was one of our old spawn markers: the same address had held our markers before
  and now held the overpass pillar. It now says when the logger names a game form living at that address ("an old
  address of ours, reused").

## 2026-12-08 18:54: crash 3.5 s after a 152k-unit `player_goto` under NVHR v4.1, in a vanilla NPC's time controller (recorded)
- Main thread, access violation, top `0x004EFFEA` (`NiAVObject::UpdateTimeControllers`) <- `0x00A5DD89`
  (`NiNode::UpdateDownwardPass`) <- `0x0049394E` (`Animation_UpdateQueuedScenegraph`) <- `0x0096CA78`
  (`ProcessLists_ParallelUpdateAnimationScenegraph`) <- `0x0086F737` (`Main_UpdateNonRenderSafeAITasks`) <-
  `0x0086EE67` (`Main_OnIdle`). `esi`/`edi` = `NiNode` `"Bip01 L Finger42"` on vanilla persistent NPC **`00174388`
  ("VERT5Merc01REF", Mercenary at Brooks Tumbleweed Ranch)**; `eax`/`edx` = `0xC74C0000`. Virtual 2.46 / 4.00 GiB,
  36 loaded cells. Log: `spikes/B-01-runs/2026-12-08-crash-nvhr-goto-site2.log`.
- **Context:** first run under NVHR `v4.1` AVX2 (`hr.log` clean, all 30 mheap pools + dheap blocks 0-7 + per-thread
  sheaps active; VaultStage 0.6.2 logged `heap watch: no heap 0 (a heap replacer?)`). `nvhr-soak.ps1` jumped the player
  152,000 units from Goodsprings (`-57164, -15667`) to site 2 (`-52224, 136192`) via `player_goto`. The crash hit 3.5 s
  after the move completed, on the very first `PlaceAtMe XMarkerHeading 1` — **before any actor of ours was spawned**.
- **Not a heap crash (first guess — REVISED at 19:02):** looked like the 22:31 far-`MoveToCell` family on run 1,
  **until run 2 reproduced the exact same `0x004EFFEA` crash with ZERO teleport** (below). `eax`/`edx = 0xC74C0000`
  is IEEE-754 **`-52224.0f`**, site 2's exact X coordinate overwritten into a live `NiNode` pointer!

## 2026-12-08 19:02: second `0x004EFFEA` crash under NVHR v4.1, NO teleport — float X-coord overwritten into `NiNode` (rejected)
- `[FNV] AI Linear Task Thread 2`, access violation, top `0x004EFFEA` (`NiAVObject::UpdateTimeControllers`) <-
  `0x00A5DEF1` <- `0x00C66E55` <- `0x004BA4C0` <- `0x004BAA9D` <- `0x00453624`. `esi`/`edi` = `NiNode` on vanilla
  `000E8706` (`WastelandShrub01`), **`eax`/`edx = 0xC75F4C65` = `-57164.395f` (the player's exact X coordinate!)**.
  Virtual 2.41 / 4.00 GiB, 30 loaded cells. Log: `spikes/B-01-runs/2026-12-08-crash-nvhr-inplace-004effea.log`.
- **Context:** in-place NVHR soak (zero teleport, `-57164.4, -15667.4`). Crashed on the 4th `PlaceAtMe XMarkerHeading 1`
  before Round 1 even spawned a trooper.
- **Conclusion:** **2 out of 2 runs under our GitHub NVHR `v4.1` build (`ec85dc9`) corrupted a live `NiNode` pointer
  with the freshly placed marker's X coordinate float** (`-52224.0f` on run 1, `-57164.4f` on run 2). Zero vanilla
  runs ever showed `0x004EFFEA`. NVHR rolled back (`tools/fnv-install-nvhr.ps1 -Undo`) and logged in `dead-ends.md`.

## 2026-12-08 20:19: VaultStage 0.7.1 offsets & 60 Hz subtitle projection (proven live in game)
- **`scene.snapshot` (23 high-process actors in 95 us):**
  - `ProcessLists` high band `0x011E0E80` (`+0x08` base, `+0x0C` max, `+0x14` head, `+0x24` tail).
  - `TESObjectREFR`: `baseForm +0x20`, `rotZ +0x2C`, `pos +0x30`, `parentCell +0x40`.
  - `Actor`: `process +0x68`, `avOwner +0xA4` (**vtable slot 3** `GetActorValue`, **vtable slot 8** `GetPermanentActorValue` — slot 4 returned 0; cross-checked `40/40`, `40/40`, `65/65` against script `GetAV`/`GetPermAV Health`), `myKiller +0xC0`, `inCombat +0x104`, `lifeState +0x108`, `combatTarget +0x128`, `Actor::IsSneaking = 0x004997B0`.
  - `BaseProcess` / `MiddleHighProcess` / `HighProcess`: `currentPackage +0x04`, `level +0x28`, `DeadDetectList +0xC8` (embedded `BSSimpleList`, not pointer), `bWeaponDrawn +0x135`, `cSitSleepState +0x13D`, `detected +0x25C`.
- **`line.follow` / `line.clear` (60 Hz in-engine head-following subtitles):**
  - `g_tileMenuArray = 0x011F350C` (`TileMenu***`: single deref `*(void***)` -> `[3]` is `HUDMainMenu`), `Tile::childList +0x04` (`DList<Tile>`, node `next +0x00`, `data +0x08`), `Tile::name +0x20`, `Tile::SetFloatValue = 0x00A012D0` (`X=0x0FA1`, `Y=0x0FA2`, `Visible=0x0FA3`).
  - `Main_GetWorldSceneGraph = 0x0045C670` -> **`SceneGraph::camera` at `+0xAC`** (NOT `+0xDC`: `NiNode` in FNV PC is `0xAC`, `SceneGraph` is `0xC0`; xNVSE's `#if 0` `NiObjects.h:286` comment was stale FO3) -> `NiCamera::WorldPtToScreenPt3 = 0x00A6FDB0` (Y is bottom-up, so UI Y = `(1 - sy) * uiH - tileH - gap`).
  - Live probe on `VarNCRTrooper`: single `npc_line` call tracked center (`887, 236`), right +100 (`1111, 241`), right +200 (`1370, 249`), left -150 (`634, 229`), up +80 (`929, 78`), behind camera (`vis=0`), and back to center (`944, 238`, `vis=1`) at 60 fps with zero Tower commands.
- **Watcher speedup:** wiring `scene.snapshot` into `tower/src/awareness.ts` dropped steady-state `perception_watch` cost from **350 ms / 149 game commands (9 actors)** to **46 ms / 1 game command (12 actors, 132 pairs)**.

## 2026-12-08 21:02: VaultStage 0.8.0 Item 8 — NavMesh cover, A\* pathing, CombatCoverMap & DialogMenu (proven live)
- **Live NavMesh cover (`nav.cover`, 110–153 us across 20–24 loaded navmeshes):**
  - `g_TES = 0x011DEA10` (`TES::pInteriorCell +0x34`, `TES::GetCellForPoint = 0x004519D0`), `TESObjectCELL` (`formType == 0x39`, `navmeshes +0x64` per `xNVSE GameForms.h:3589` `STATIC_ASSERT`), `NavMesh` (`Vertices +0x28`, `Triangles +0x38`, `CoverArray +0x78`), `NavMeshTriangle` (`0x10` B: `Vertices[3] +0x00`, `Triangles[3] +0x06`, `TriangleFlags +0x0C`, cover mask `0x0FBE0000`).
  - Live probe around player (`-57164, -15667, 6463`, radius 4000): `on navmesh tri 170`, 7 distinct cover spots found across 24 navmeshes (`0x00040000`, `0x01000000`, `0x01040000`, `0x03800000`, `0x03000000`) with threat-facing edge normal scoring in **153 us**.
- **Side-effect-free NavMesh A\* (`nav.path`, 762–968 us across 20–23 loaded navmeshes):**
  - Runs C++ A\* over copied `NavMeshTriangle` adjacency + cross-mesh portal stitching with zero actor movement and zero AI task threads.
  - Live probes: short move `(300, -300)` -> `reachable in 507 units (3 hops, 4 waypoints, 762 us)`; 1200 SE -> `reachable in 2396 units (14 hops, 15 waypoints, 968 us)`; sky `+5000 Z` -> `unreachable (goal not near navmesh, 760 us)`; disconnected far gecko `00157B3C` -> `unreachable (disconnected, 922 us)`.
- **Live `CombatCoverMap` & active actor cover (`combat.cover`, 1–3 us):**
  - `g_CombatManager = 0x011F1958` -> `pCoverMap +0x18` (`NiTMapBase::m_uiCount +0x0C`), `Actor::GetCombatController = 0x008A02D0` -> `m_pkCurrentProcedure +0x84` -> `CombatProcedure::GetType` vtable slot `13` (`7 == BE_IN_COVER`, `CombatProcedureBeInCover`: `eState +0x10`, `CurrentCoverPosition +0x18`, `CurrentFirePosition +0x24`).
  - Live skirmish (`VarNCRTrooper` vs `VarPowderGangerAll`): reported `attack_ranged` and `attack_melee` in **1–3 us** and surfaced `Cover: in the open.` inside `npc_packet`.
- **Player dialogue choice observer (`player.choice`):**
  - Read-only `OnMainGameLoop` check of `g_tileMenuArray[8]` (`kMenuType_Dialog`) -> `TileMenu::menu +0x3C` -> `DialogMenu::eDialogState +0x28`, `pSpeaker +0x80`, `strCurrTopicID +0x84`; zero exceptions in `vaultstage.log` (live dialogue click check next time the player opens dialogue with a town NPC).

## 2026-12-08 22:18: live 3v3 firefight telemetry + F10 crash after player body died in crossfire (recorded & fixed)
- **3v3 immortal-tabulation firefight (`HP=5000`, 38 s, 3 NCR vs 3 Powder Gangers with rifles, isometric view):**
  - 0 real deaths, 148 `world.hit` bullet impacts (112 on fighters + 36 on terrain, 0 friendly fire), 48 `world.noise` bursts, 0 `world.fire` (xNVSE `OnFireWeapon` fires for the player only, not NPCs).
  - Real damage tabulated from `scene.snapshot` HP deltas matched `world.hit` 1-for-1: NCR took `101.5` dmg (`49.0 -> 28.0 -> 24.5` across Hold -> Left Flank -> Push; flanker NCR-3 took `0.0` dmg over `2,039 u` moved) vs Powder Gangers `1,112.2` dmg (PG-1 `614.6` / 12 vKOs, PG-2 `488.6` / 9 vKOs, PG-3 `9.0`).
- **Crash on F10 `camLeap` after invisible player body died in crossfire:**
  - Main thread `EXCEPTION_ACCESS_VIOLATION` (`0x008B0290 <- 0x008EF1AD <- 0x00886937 <- 0x0093FEAA`, `PlayerCharacter` on stack; log `spikes/B-01-runs/2026-12-08-crash-f10-dead-player.log`).
  - Cause: `camOverhead` hid the player (`SetActorAlpha 0`) at ground zero without `SetGhost 1`, so stray shots killed the invisible body, and `camLeap` then toggled `tfc` + `SetPos` on the dead `PlayerCharacter`.
  - Fix in `tower/src/server.ts`: `camOverhead` now sets `player.SetGhost 1` (restored with `player.SetGhost 0` in `camLeap`), and `camLeap` checks `player.GetDead` and runs `player.Resurrect 1` before `tfc`/`SetPos`.

## 2026-12-08 22:47: crash between A/B Trial 1 & Trial 2 (`0x009938BA`, `AILinearTaskThread 1`) after `MarkForDelete` on linked markers (recorded)
- **Context:** Interleaved equalized-loadout firefight A/B (both sides `WeapNVServiceRifle`, `Guns 50`, `HP 5000`):
  - `BASELINE #1`: PG dmg `563.9` (44 hits) vs NCR dmg `396.7` (65 hits) — ratio **`1.42x`**; `NCR-3` moved `812 u`, dmg `4.9`.
  - `FLANK #1`: PG dmg `431.2` (21 hits) vs NCR dmg `160.0` (47 hits) — ratio **`2.70x`**; `NCR-3` reached **`2 u`** of the flank marker (`2,000 u` moved, drew `117.5` dmg while cutting NCR squad dmg taken by 60%).
- **Crash:** Right after `FLANK #1` teardown (`bench_run remove` + `MarkForDelete` on 7 XMarkers, 350 ms pause), `AILinearTaskThread 1` faulted at `0x009938BA` (`NiTArray::GetEffectiveSize` / `SortPathArray::GetSize`) <- `0x00453485` <- `0x006C260F` <- `0x006C263A` with deleted `XMarker` `TESObjectREFR` (`0x401CED00`) still on stack (`spikes/B-01-runs/2026-12-08-crash-ab-trial2-009938ba.log`).
- **Architectural rule proven:** **Never `MarkForDelete` actors or markers between rounds/trials in a running session** — spawn a fixed pool ONCE and reuse them via `StopCombat` + `SetPosEx` + `RestoreAV` + `Disable` (`ADR-006` persistent cast pool).

## 2026-12-08 23:06: 6-trial pooled firefight A/B passed 6/6 with zero crashes (`2026-12-08-firefight-ab.json`)
- **Stability proven:** Fixed pool of 6 fighters + 7 XMarkers reused across all 6 interleaved `ABABAB` 25 s firefights (3m 25s total) with **zero `MarkForDelete`** and `player.SetGhost 1` in F10 overhead -> **6/6 trials clean, 0 crashes, 0 player deaths, 0 friendly fire, clean `Disable` park**.
- **Controlled A/B results (equalized `WeapNVServiceRifle`, `Guns 50`, `HP 5000`, open desert with no cover):**
  - **Arm A (Baseline Hold, 3 trials):** PG dmg `560.1` (`354.8 / 645.3 / 680.1`, `28.7` hits) vs NCR dmg `239.0` (`182.0 / 328.9 / 206.2`, `58.7` hits) -> **`2.34×`** ratio.
  - **Arm B (Left Flank at t=5s, 3 trials):** PG dmg `410.2` (`325.1 / 390.8 / 514.8`, `18.3` hits) vs NCR dmg `268.2` (`427.2 / 93.6 / 283.7`, `59.0` hits) -> **`1.53×`** ratio (`NCR-3` reached `0 u` of flank mark on trials 1 & 3).
- **Findings:**
  1. **Armor DT dominates damage/hit:** even with identical Service Rifles + Guns 50, NCR Trooper Armor (~DT 10) held Powder Gangers to ~`4.1` dmg/hit (`58.7` hits -> `239` dmg) while NCR hit Powder Gangers (~DT 2) for ~`19.5` dmg/hit (`28.7` hits -> `560` dmg).
  2. **Open-field flanking trades away firing uptime:** sprinting across open ground cut NCR hits landed (`28.7 -> 18.3`) with no directional cover to bypass; flanking should be tested in cover-rich streets/interiors where enemies hold cover.

## 2026-12-09 21:24: vanilla heap-0 crash (`0x00AAA60A`) on burst off-camera `PlaceAtMe` + immediate `RemoveAllItems` (recorded)
- **Crash:** `[FNV] Main`, `EXCEPTION_ACCESS_VIOLATION` at **`0x00AAA60A`** (`MemoryHeap` `0x03B90FE8` free-list corruption; `heap 0: no stats`; `NiTransformInterpolator` / `NiSkinData` / `NiSkinInstance` / `NiGeometry` on stack; virtual `2.06/4.00 GiB`, pools `68%`, 35 loaded cells; log `Crash Logs/CrashLogger.2026-12-09-21-24-03.log`). Same vanilla heap-0 crash family as Dec 6 `10:42 / 11:35 / 14:23`.
- **Exact sequence (`crash_check`):** 6 back-to-back `PlaceAtMe` spawns (`VarNCRTrooper` × 3, `VarPowderGangerAll` × 3) fired in **274 ms** (zero delay between spawns) inside the same ~2-hour session that already had 12 disabled pool actors, followed `0.55 s` later by **`FF00134B.RemoveAllItems` (`0.00 s` before crash)** while 3D `NiGeometry`/`NiSkinInstance` meshes were still attaching.
- **Script fix:** added 250 ms pacing between `PlaceAtMe` calls + 600 ms settle before `RemoveAllItems`/`EquipItem`, plus fast-fail abort on stage disconnect so the runner stops immediately if FNV ever exits.

## 2026-12-09 21:31: silent crash (no CrashLogger file) 0.28 s after cross-cell `SetPosEx` on `XMarker` during cell-attach (recorded)
- **Context:** Fresh boot from `-57164, -15667` (`cell -14, -4`). Script moved player to `-56850, -19100` (`cell -14, -5`), waited only 400 ms (no `game_settled` check), then placed `XMarker` and ran `SetPosEx -56241.8 -20542.9` (**crossing south into `cell -14, -6`**, `< -20480`) + rapid `GetPointInNavMesh` + `PlaceAtMe XMarker`. Process exited silently at `02:31:54.324` (`heap watch` last good 2.8 s prior, 59.9 fps).
- **Fixes in `firefight-cover-ab-v2.mjs`:** (1) wait for `game_settled` after moving player into `cell -14, -5` before placing anything; (2) keep all staging markers strictly inside `cell -14, -5` (`STAGE.pg` moved to `y = -19957..-20050`, still 250–350 u off-camera at `fov 34`, zero cross-cell `SetPosEx`); (3) skip redundant `GetPointInNavMesh` spam on pre-verified coords and pace `PlaceAtMe XMarker` by 80 ms.

## 2026-12-09 22:17: `AI Linear Task Thread 2` crash (`0x0056F989`) right after `GetPointInNavMesh` + `PlaceAtMe XMarker` in a post-`player_goto` 36-cell session (recorded)
- **Crash:** `[FNV] AI Linear Task Thread 2`, `EXCEPTION_ACCESS_VIOLATION` (`eip = 0x0036115C`) inside `0x0056F930` (`TESObjectREFR::FindReferenceFor3D`) <- `0x00624580` (`FOIslandActivationListener::islandActivatedCallback`), Havok `bhkBlendCollisionObject` on vanilla NPC `001543F2` (`LvlNCRTrooper`, cell `000DDEC1`), `Stack #01 = FF001326` (`Flags: INITIALIZED | DELETED`), **36 loaded cells**, virtual `2.08/4.00 GiB`, pools `69%` (`Crash Logs/CrashLogger.2026-12-09-22-17-19.log`).
- **Exact pattern across BOTH `21:31:54` AND `22:17:19`:**
  1. Both crashes occurred **`0.04 s` after calling JIP `GetPointInNavMesh` (`nav_nearest`) immediately followed by `player.PlaceAtMe XMarker 1 0 0`**!
  2. Both `21:24` (`35 loaded cells`) and `22:17` (`36 loaded cells`, after a 97,000 u `player_goto` from `-57164,-15667` to Arena A `2246,79908`) happened in sessions with **35–36 loaded cells** after moving across exterior cells — matching our Dec 6 pattern (`10:42 / 11:35 / 11:57` all at 35 loaded cells), whereas fresh-save zero-teleport sessions (`25 loaded cells`) ran **12/12 trials cleanly**.
- **Fixes:** removed **all** `GetPointInNavMesh` calls from `firefight-arena-a-ab.mjs` (all waypoints pre-verified) and cut marker count from 13 to 9 (2 off-camera stage markers + 6 tactical + 1 flank). Best practice for Arena A: load a clean bookmark save directly at `(2246, 79908)` (25 loaded cells, zero `player_goto`).

## 2026-12-10: Arena A High-Ground Flank A/B, Mixed Roles, and Multi-Species (`0x3B` / `0x3C` `ACRE`) Capability Probe (live-proven)
- **Item 1 — High-Ground Terrace (`+86 u`) vs Frontal Hold A/B (`2026-12-10-arena-a-highground-ab.json`, 6/6 clean, `24/24` cumulative):**
  - Mirror parity (`10/10` DT, `50/50` Guns via `ForceAV`): Arm A (Frontal Hold) hit **`0.90×`** (`403.8` vs `448.3` dmg, `covMap max = 4`), reproducing yesterday's `0.91×`.
  - Arm B (High-Ground Terrace `1986, 80033, 4426`): cut `NCR-3` damage taken by **40%** (`297.9 -> 178.1`, just `45.5` in Trial 2 where NCR hit **`2.03×`** and `covMap max = 5`), though Trial 3 clipped the terrace parapet (`0` hits) while PG's free AI kept an edge over NCR's Guard package (`0.70×` mean).
- **Item 2A — Mixed-Role Combined Arms (`2026-12-10-arena-a-roles-species.json`, 2/2 clean):**
  - High-Ground Terrace Marksman (`WeapNVMarksmanCarbine`) went **`26` hits dealt vs `2` hits taken (`6.6` total dmg across 60 s!)**; LMG Heavy (`WeapNVLightMachineGun`) behind `Car03` went `51` hits dealt vs `28` taken (`118.6` dmg).
  - Riot Shotgun Breacher (`WeapNVRiotShotgun`, `Guns 50`) landed `0` hits while charging (`455.5 / 527` dmg taken) — high weapon skill/STR requirements + short range on an open sprint; `WeapNVAssaultCarbine` (`5mm`) performed far better (`78` hits in Act 2B).
- **Item 2B — Non-Human Species (`0x3B` Ghoul & `0x3C` `ACRE` Securitron / Super Mutant) live probe (0 crashes, `27/27` clean):**
  - **`CampSearchlightGhoul` (`0x3B` `ACHR`):** full humanoid parity (`scene.snapshot` `5000/5000`, `DefaultPatrolDuringCombatWeaponDrawnRun` walked `533 u` off-camera to `24 u` of mark, `SetAlert`, `LooseSalute`, 60 Hz `line.follow`, `combat.cover` `attack_ranged`, `WeapNVAssaultCarbine` `78` hits).
  - **`CrSuperMutant1GunB` (`0x3C` `ACRE`):** `scene.snapshot` (`5000/5000`), **`DefaultPatrolDuringCombatWeaponDrawnRun` walked `461 u` off-camera to `16 u` of mark**, `SetAlert`/`IsWeaponOut=1`, 60 Hz `line.follow`, `combat.cover` `attack_ranged: 59`, native gun combat — **works out of the box**!
  - **`VStreetSecuritron` (`0x3C` `ACRE`):** `scene.snapshot` (`5000/5000`), `SetAlert`/`IsWeaponOut=1`, 60 Hz `line.follow`, `combat.cover` `attack_ranged: 59`, fought cleanly — **gotcha:** `distMoved: 0` on `DefaultPatrolDuringCombatWeaponDrawnRun` (stayed at spawn marker; needs travel-package check before relying on off-camera walk-ins for Securitrons).
  - **Faction rule for mixed-species squads:** distinct species (`CampSearchlightGhoul` NCR, `VStreetSecuritron` Strip, `CrSuperMutant1GunB` Super Mutant) turn on each other in a 3-way fight unless explicitly aligned (`RemoveFromAllFactions` + `AddToFaction`) — now supported directly via `FighterSpec.faction` in `tower/src/firefight.ts`.
- **Live-rounds canonical 4v4 series (`2026-12-10-canonical-4v4-series.json`, 4/4 clean, `31/31` cumulative trials, 0 crashes, 0 FF, 0 stray):**
  - `SetGhost 1` during walk-in -> `SetGhost 0` + `RestoreAV Health` at `t=0` eliminated early walk-in casualties completely (all active fighters entered `t=0` at exact 100% canonical HP: `115/105/90/75` vs `130/95/85/85`).
  - **Engine rule discovered (`Resurrect` vs `Resurrect 1`):** `Resurrect 1` (animated stand-up) fails on dismembered corpses (`Slick Tommy` stayed dead across M2–M4) AND leaves non-dismembered actors frozen in dead/resurrecting state if `SetPosEx` interrupts the ~2 s stand-up animation (`Reyes` & `Buster` alternated dead/alive across consecutive matches). Switched `tower/src/firefight.ts` to bare `Resurrect` (instant full rebuild) + 250 ms settle.

## 2026-12-11 23:29: vanilla heap-0 crash (`0x00AAA62E`) after 42 accumulated `PlaceAtMe` actors across 2 Tower restarts (recorded & fixed)
- **Crash:** `[FNV] Main`, `EXCEPTION_ACCESS_VIOLATION` at **`0x00AAA62E`** (`MemoryHeap`, twin of Dec 9 `0x00AAA60A`), `heap watch: last good check 136.9/500 MiB (106,100 blocks), FAILED 0xC0000005` during Run #3 `EquipItem` (`CrashLogger.2026-12-11-23-29-03.log`).
- **Root cause:** `FirefightManager` kept its `pool` only in Node RAM. Two code-edit restarts of Tower during the same 5-hour post-`player_goto` FNV session (`boot 2ebe1134`) wiped the in-memory pool twice, causing 3 runs of 14 actors + 15 XMarkers = **42 spawned `FF*` actors + 45 XMarkers** in `cell (9, 6)` (`106,100` heap blocks).
- **Permanent fixes in `tower/src/firefight.ts`:**
  1. **Disk-persisted pool (`tower/data/firefights/pool.json`):** keyed by `bootId` + `arenaId`, restored on startup so restarting Tower mid-session spawns **0 duplicate actors and 0 duplicate markers** on the same FNV boot (and clears automatically when `bootId` changes on game restart).
  2. **Single-anchor `in_place` spawning:** free-stance `in_place` scenarios reuse **1 single `XMarker`** instead of 15 (`SetPosEx` straight to each actor's mark), cutting initial `PlaceAtMe` churn nearly in half (29 -> 15).
  3. **Bookmark-save rule still applies:** make a clean Highway 93 bookmark save (`cell 9, 6`) so sessions start at 25 loaded cells instead of 36 after a far `player_goto`.

## 2026-12-12: Pack Brahmin movement speeds & Neutral Mission Assets (`SetEnemy` + `Aggression 1`)
- **`CrBrahminPackA` (`0x3C` `ACRE`) movement probe on Highway 93 (`boot 6d3af4a8`):**
  - `DefaultTravelToLinkedPackage64`: walks calmly along the asphalt road at **`~58 u/s`** (`57–61 u/s`), staying centered on the navmesh road.
  - `DefaultPatrolDuringCombatWeaponDrawnRun`: gallops at **`~172–239 u/s`**.
- **Neutral mission assets (`SetEnemy` + `SetAV Aggression 1` vs `Aggression 2`, live-proved in `ff-1-n0wt`):**
  - `GetFactionReaction GreatKhansFactionNV CrimsonCaravanAnimalFaction` = `0` (Neutral) and `CrimsonCaravanFactionNV -> CrimsonCaravanAnimalFaction` = `0` (Neutral).
  - Under `SetAV Aggression 2` (Very Aggressive), hostile combatants attack **both enemies and neutrals on sight**, causing Great Khans to deliberately execute neutral Pack Brahmin (`15` hits / `304.1` dmg in `ff-1-awyx`).
  - Switching to explicit `SetEnemy <facA> <facB>` + **`SetAV Aggression 1`** (Aggressive = **enemies only**, never targets Neutrals/Friends) with `nonCombatant` assets at `Aggression 0` / `Confidence 1` eliminated deliberate targeting (`0` hits, `280/280` HP on both Bessie and Dusty in `ff-1-n0wt`) while preserving full physical projectile collision for imperfect stray crossfire.
  - Note: per-actor `FighterSpec.aggression` allows selectively giving an individual reckless/chem-crazed NPC `Aggression 2` if desired.
- **Zero-flash pooled off-camera enable (`ensureActor`):** calling `SetPosEx <offCameraStage>` *before* `.Enable` (and again after) prevents disabled pooled actors from flashing on camera for 1 frame before moving to their off-camera staging mark.
