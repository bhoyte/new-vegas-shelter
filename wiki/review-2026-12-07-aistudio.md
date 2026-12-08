# Local review of the 2026-12-07 AI Studio evaluation & "Living Mojave" direction

Source thread archived in [`../raw/2026-12-07-aistudio-eval.md`](../raw/2026-12-07-aistudio-eval.md).

AI Studio only saw the GitHub root and `README.md`, not `wiki/`, `tower/`, or `stage/vaultstage/`. This page grounds that discussion against what is **actually built and measured locally** as of 2026-12-07, separates real engine risks from already-solved ones, lays out how to finish **NPC perception** so it feeds the broader narrative show, and names the open forks to settle before changing Tower's database or show code.

---

## 1. Reality check: what AI Studio didn't know you already built

AI Studio treated the repo as an early prototype with an unverified script layer. On disk, you are far ahead of that:

| Topic AI Studio flagged | Actual local state (2026-12-07) |
| :--- | :--- |
| **"Integrate `momusdigital/fnv_decomp`"** | **Already done.** `ref/fnv_decomp` (`2b07cb3`, 2,052 headers + `build/units.json`) is local and already yielded the exact detection formula (`0x00642ed0`, 99% sample match, 12/12 sneak prediction), `HighProcess` detection records (`+0x25C/+0x260`), noise records (`+0x3dc`), the `TESObjectCELL::RemoveReference` scripted-item crash fix (60/60 delete/spawn cycles clean), and the heap-0 watch (`0x00aaa0e0`). |
| **"Don't do file I/O on FNV's main thread"** | **Already done.** `stage/vaultstage/src/bridge.cpp` runs file I/O on a dedicated background thread with an IO-thread keepalive across loading screens; `MainGameLoop` drains up to 64 commands/frame on the main thread. |
| **"Build an NPC mind + vision + speech loop later (Phase 2)"** | **Already working end-to-end.** `describe.ts` (engine facts + 189 map-marker landmarks), `perception-log.ts` (`saw`, `noticed`, `lost_sight`, `lost_track`, `saw_change`), `witness.ts` (`heard_shot`, `saw_death`, `heard_door`), `vision.ts` (projected crops from Tower's free camera via GPT-6 Luna at ~$0.0002/look, gated by the honesty rule), `mind.ts`, `speech.ts`, and `line.ts` (above-head HUD bubbles) all ran live on Dec 5-6. |
| **"Prove defenders hold ground and attackers push"** | **Already proven (Dec 6, `holding-ground.md`).** Vanilla guard packages (`DefaultGuardLinkedRef*`) keep troopers within ~470 of their posts even against a 10,000 style radius; `DefaultPatrolDuringCombatWeaponDrawnRun` pushes attackers in; ganger Health 150-200 sets the turning point for 20-40 s fights. |
| **"Direct NPCs for downtime/narrative scenes"** | **Already started (`npc-direction.md`, Dec 6).** 209 conditionless linked-ref packages and 1,597 idles (260 `Loose*` gestures) cataloged from `FalloutNV.esm`; walk (~97 u/s), run (~400 u/s), and patrol routes proven in Probes 1-2. |
| **"Map the Mojave for clean sites"** | **Already built (`places.md`, Dec 6).** All 16,386 exterior cells parsed from `FalloutNV.esm` (heightmap, water, statics, NPCs, creatures, load doors, furniture/idle markers, 189 map markers), plus `map_place`, `map_sites`, and `player_goto`. |
| **"You already have NVHR + DXVK"** | **Correction: you do NOT.** `wiki/host-stack.md` and `engine-facts.md` show you run on vanilla heaps (`DefaultHeapInitialAllocMB = 500`, no NVHR, no DXVK). And **6 crashes on Dec 5-6 were heap-0 free-list corruption (`0x00aaa60a`)**, which VaultStage 0.6.2's heap watch caught triggering right during garrison `PlaceAtMe`. Note: installing NVHR replaces the vanilla heap allocator that `mem.trace` inspects, so decide consciously whether to test NVHR or keep tracing vanilla heap 0 first. |
| **"Stay on Steam `1.4.0.525` + xNVSE vs 64-bit `NVForever`"** | **Matches our architecture.** Tower is already decoupled behind Protocol v3 (`stage-link.ts`). Keep building on `1.4.0.525` + `VaultStage.dll`; `NVForever` / `nv-rs` remains a clean future swap if 64-bit becomes necessary, without throwing away Tower. |

---

## 2. Engine reality check on the "Living Mojave" activity formats

AI Studio's strongest pivot is treating the show as a **character-driven Mojave TV network** where sieges are just the action scenes, surrounded by downtime drama, politics, and small-cast episodes. Checking those 8 activity formats against our **actual FNV measurements** flips the build order in your favor:

### Tier 1 — Easiest and most stable in FNV (uses what you already proved)
1. **Saloon Downtime & Drama** (Prospector Saloon / interior cutaway):
   - *Engine fit:* **10/10.** F10/F11 roof-cutaway cameras already look great in Prospector Saloon, Doc Mitchell's, General Store, and Goodsprings Home (`camera.md`). 4-8 actors, one interior cell, ~0.35 s watcher reads, zero exterior cell-attach crashes, and `DefaultSandboxLinkedMarker` + `Loose*` gestures give natural bar life.
2. **Wasteland Tribunal / Courtroom Drama**:
   - *Engine fit:* **10/10.** Stationary sit/stand/look marks in an interior cell, almost zero physics/AI load, driven entirely by Tower's perception + memory logs (`witness.ts` + `perception-log.ts`) and chat Crisis Votes (`1/2/3/4`).
3. **Faction Shakedowns ("The Red Wedding")**:
   - *Engine fit:* **9/10.** 2-3 envoys walk to a marker (`DefaultTravelToLinkedPackage64`, proven in Probe 1), stand 5 feet from defenders while voiced/subtitled standoff plays out, and a chat vote either pays/bribes or flips faction hostility / `StartCombat` on the spot.
4. **Rookie Combine & Grudge Matches (The Thorn / Enclosed Pit)**:
   - *Engine fit:* **9/10.** Small enclosed arena navmesh, 4-6 actors, zero exterior wild-creature interference (no stray Young Bighorners crashing sandbox scans), clean 60 fps, and directly uses our proven Health-dial combat tuning (`holding-ground.md` exp 6). Also solves the paying-member seat bottleneck without a boring FIFO waitlist.

### Tier 2 — Strong contrast, moderate engine work
5. **Night Watch Horror ("Blackout / Nightkin Stalker")**:
   - *Engine fit:* **8/10.** Reuses the exact same town/camp cell at night (`set GameHour to`, `ForceWeather`), 2-3 defenders on guard packages + 1-2 Stealth Boy Nightkin or a Deathclaw. Our `detection-formula.md` already proved night light drops visual detection by 25-33% and Stealth Boy/invisibility zeroes VISUAL. Low actor count = high stability.
6. **Exterior Sieges (`ADR-005`)**:
   - *Engine fit:* **7/10.** Proven at 5 vs 6-9 (`holding-ground.md` exp 5-6) at 58-60 fps, but exterior sites have wild-creature interference (site 1) and the 20-actor `iAINumberActorsComplexScene` soft limit (hard array cap 50 in `ProcessLists`, `engine-facts.md`). Trickle reinforcements + tougher elites beat dumping 30 raiders at once.

### Tier 3 — Hardest in FNV (save for later)
7. **Timed Vault / Interior Heist ("Dead Money" runs)**:
   - *Engine fit:* **6/10.** Interior cells are clean, *but* guiding a 3-person squad across multi-room/multi-door interiors without snagging requires chaining travel markers and testing door-crossing (untested in `npc-direction.md` Probe 1).
8. **Highway Caravan Escort**:
   - *Engine fit:* **4/10.** Exterior cell borders + roaming creatures + `MoveToCell` transitions are where our worst crashes happened (Dec 6 12:35, 13:09, 22:31 — 2 crashes in ~15 far moves even with nothing spawned). Put this last.

### Two operational truths to keep in mind for ANY multi-activity show
- **Anchor each broadcast (or segment) in one hub + its immediate interiors**, rather than teleporting across the Mojave every 10 minutes. Use clean bookmark saves + OBS Standby when switching regions (consistent with `ADR-003`).
- **Actor pooling vs fresh spawns:** Our standing rule (`now.md` 2026-12-05) is *don't design around crash theories*. Even without crash theories, a persistent cast of 8-10 defenders + a fixed reusable attacker pool fits a persistent-cast show naturally and avoids repeated `PlaceAtMe` / `MarkForDelete` churn.

---

## 3. Finishing perception work ("as aware as possible")

Before building any new show loop, finishing perception pays off for **every** format (sieges, saloon drama, tribunals, night watch, shakedowns). Right now we have a strong sensory foundation (`detect.ts`, `awareness.ts`, `perception-log.ts`, `witness.ts`, `describe.ts`, `vision.ts`, `mind.ts`, `speech.ts`, `line.ts`, VaultStage 0.4.0-0.6.2), **but seven specific gaps separate today's NPCs from feeling truly aware:**

### Gap 1: Social awareness — NPCs cannot hear *each other's* Tower lines (Highest leverage, Tower-only)
- Today `mind.ts` (`heardBy`) reads vanilla JohnnyGuitar `npc.said` / `world.subtitle` plus the NPC's *own* `saidBy` lines. **Member B never receives what Member A just said via `speech.ts`.**
- **Fix:** Broadcast every Tower-spoken line into nearby actors' `heard` logs (earshot radius + same interior/exterior cell) and feed a `heard_speech` / `addressed` cue into `speech.ts` with turn-taking rules so two NPCs can actually react to and argue with each other.

### Gap 2: Physical event & body awareness — hits, friendly fire, crippled limbs, corpses, and current activity
- **Friendly fire & hits:** VaultStage 0.6.0 *already emits `world.hit` (victim, attacker)*, yet `witness.ts` completely ignores it! Wiring `world.hit` into witness memory lets an NPC know *"I was just shot by [X]"* or *"I saw [A] hit [B] with dynamite"* — the exact seed for grudges, tribunals, and believable reactions.
- **What people are doing right now:** `describe.ts` reads gear, health, sneaking, and combat, but **not** current package/procedure (`GetCurrentPackage` / `GetCurrentAIProcedure`, already proven in `perception.ts`), furniture/idle state, or **crippled limbs** (`LeftMobilityCondition`, `RightAttackCondition`, `PerceptionCondition`). Adding those turns "a man in leather armor" into "a man limping badly, sitting at the bar" or "a trooper guarding the gate."
- **Discovering corpses:** `witness.ts` only logs `saw_death` if the observer watched them die, and `GetLOS` to a dead body reads `0` (2026-12-05). Need a quick bench probe on whether an arriving NPC detects a corpse at all, or whether Tower should surface visible corpses within sight radius + raycast (`GetP2PRayCastRange`) so walking into a room of dead friends triggers real shock.

### Gap 3: Spatial & acoustic honesty — walls, rooms, and cover
- `witness.ts` uses pure 3D distance (`shotRadius 5000`, `interiorMult 0.5`) with no wall/occlusion check. Adding a `GetP2PRayCastRange` (or interior-cell mismatch) check distinguishes *"gunfire right in front of me"* from *"muffled shots from behind the wall / outside."*
- `placeFacts` (`describe.ts`) lists `GetName` of nearby refs, which misses `<no name>` statics (fences, walls, sandbags) and doesn't separate doors/exits, usable furniture, or cover.
- **Engine cover & reachability (`perception.md` open):** `NavMeshTriangle` cover bits (`0x0FBE0000`) and `CombatCoverMap` are still unread. Worth a VaultStage read only if we need tactical cover callouts.

### Gap 4: Fix the known `vision.ts` bugs from Dec 5-6 logs
- **Crowd mis-attribution:** With bodies on the porch steps (Dec 6 09:30), the square crop held multiple actors and the VLM described a corpse instead of the standing ganger. Fix: draw a subtle target marker on the off-screen crop copy sent to the VLM (or tighten projection around head/torso + pass the engine's alive/posture fact as an anchor that the VLM cannot contradict).
- **Decouple vision from the watcher:** Vision calls stalled watcher reads to 6-11 s, and the 5 s `minGapS` skipped 8 post-death retakes. Run vision asynchronously off the watcher tick, and let death/major signature changes bypass `minGapS`.
- **Cache base-outfit looks by editor ID** (`perception.md` 2026-11-29): describe recurring outfits/bases once instead of re-spending crops on identical uniforms; reserve live crops for scene composition and unique situations.

### Gap 5: Two-tier memory (working sensory buffer → persistent character memory in SQLite)
- Right now `perception-log.ts` is an ephemeral 15-line tail keyed by volatile `FF` FormID (`bornAt` reset on spawn/restart).
- For persistent characters, bind memories to a **character ID** in SQLite:
  - **Working memory (seconds–minutes):** raw sensory log (`perception-log.ts` + `witness.ts`).
  - **Episodic + relationship memory (hours–seasons):** compressed summaries of key beats (fights survived, who saved them, who shot them, arguments, grudges, traits/scars) injected into `mind.ts`'s packet.

### Gap 6: Bulk perception snapshot in VaultStage (speed + headroom)
- Even trimmed, 9 actors took **149 script commands** (`0.35 s`, outliers `6-11 s`, `now.md` Dec 5 21:00).
- One VaultStage C++ command (`scene.snapshot`) reading all high-process actors' core fields (pos, heading, health, limb conditions, dead, sneaking, inCombat, combatTarget, currentPackage, detectionList) in a single main-thread pass cuts ~150 file round-trips to **1 call (< 2 ms)** — giving headroom for both larger scenes and richer awareness.

### Gap 7: Closing the loop — Perception → Engine-Native Direction (`npc-direction.md`)
- `dead-ends.md` proved manual `SetRestrained` + `SetAngle` looks robotic.
- Finishing **NPC Direction Probes 3–7** (`DefaultSandboxLinkedMarker`, `Activate` on doors/containers, `Loose*` idles/gestures, `UseWeapon`, `Look`) gives an aware NPC a clean vocabulary of **engine-native verbs** so its mind can output `{thought, says, action}` (e.g., wave, point, cower, sit at the bar, walk to the gate, draw weapon) instead of only printing text over a passive body.

---

## 4. Open design forks to settle before writing show code

Nothing in `ADR-005` is locked (`HANDOFF.md`), but before touching Tower's SQLite schema or writing a broadcast loop, five concrete forks between `ADR-005` (Dec 1) and the Living Mojave vision (Dec 7) need a host call:

1. **Show spine — Pure Siege (`ADR-005`) vs. Living Mojave Hub (Downtime + Rotating Activities)?**
   - *Note:* Choosing the Hub doesn't discard sieges — it makes sieges one activity alongside Saloon Downtime, Tribunals, Shakedowns, Night Watch, and Thorn Combines, and lets you ship the cleaner small-cast activities first.
2. **Death rules — "Taken + Scar, Always Returns" (`ADR-005`) vs. True Permadeath + Legacy Bloodlines?**
   - `ADR-005` protected paying members' characters (sit out 1 stream, return with scar + nemesis; hardcore opt-in). Permadeath raises stakes massively, and Legacy Bloodlines (vengeful sibling/protege inheriting gear + grudge) keep paying members invested.
3. **Free-viewer currency & predictions — Expiring Caps, No Betting (`ADR-005`) vs. Pocket-Cap (500) + Standing + Pari-Mutuel Predictions (`!bet`)?**
   - Platform TOS check needed before calling anything "betting" (zero real-money buy-in / zero cash-out keeps it non-gambling, and Twitch already has native Channel Points Predictions; verify YouTube rules too).
   - Independent of betting, **Zero-Cost Crisis Votes (`1/2/3`)**, **Free Champion Backing (`!back`)**, **Radio Rumor Mill (`!tip`)**, **Dynamic Crowd Scaling (`ActiveChatters`)**, **Quorum (`!cosign`)**, and **45-Second Intercept Windows** fit *either* currency rule cleanly and solve launch-night balance (15 viewers to 5,000).
4. **Voice & presentation — Subtitles (`line.ts`) + OBS TTS/Radio first, or in-engine lip-sync (`BSFaceGenAnimationData` / Numen pattern)?**
   - Subtitles + OBS TTS + AI Radio New Vegas DJ works immediately with zero new FNV hooks and fits iso/cutaway shots. In-engine lip-sync only becomes visible in tight close-ups (Saloon/Tribunal).
5. **Host stability stack — Test NVHR (New Vegas Heap Replacer) now?**
   - 6 heap-0 corruption crashes on Dec 5-6 (`engine-facts.md`) happened on vanilla heaps. Testing NVHR (with a clean manifest backup) could eliminate that entire crash class — trade-off is that `mem.trace` inspects vanilla heap 0.
