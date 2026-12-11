# Handoff: new-vegas-shelter (updated 2026-12-10)

You are picking up **new-vegas-shelter**: an interactive *Fallout: New Vegas* livestream (Twitch + YouTube) built on a
Node 24 / TypeScript control plane (`tower/`) and a 32-bit x86 MSVC xNVSE plugin (`stage/vaultstage/`, `VaultStage.dll`
`0.8.0` targeting Steam `FalloutNV.exe 1.4.0.525`). It reuses the shape of `../cp2077-live` (read-only reference).

On **2026-12-07**, the host accepted **[`ADR-006`](wiki/decisions/ADR-006-living-mojave.md)**, evolving the pure-siege
format (`ADR-005`) into a **Living Mojave** character-driven hub with rotating activities (Saloon Downtime, Wasteland
Tribunals, Faction Shakedowns, Thorn Rookie Combine / Grudge Duels, Night Watch Horror, and Exterior Sieges). Rough
long-range backlog notes ("Passive Gaming" Two-Speed sim + Directive Compiler, Username-Indexed VODs, 4-rung onboarding,
multi-species Silhouette Roster, 3-tier Mojave scale / A-B dual-stage) are archived and grounded in
[`wiki/review-2026-12-09-aistudio-part2.md`](wiki/review-2026-12-09-aistudio-part2.md) (**not** an ADR-006 pivot).

## Read first (in this order)
1. [`AGENTS.md`](AGENTS.md) — operating contract (wiki rules, engine ladder, x86 C++ rules, latency rules).
2. [`wiki/index.md`](wiki/index.md) and [`wiki/now.md`](wiki/now.md) — map and latest session log.
3. [`wiki/decisions/ADR-006-living-mojave.md`](wiki/decisions/ADR-006-living-mojave.md) — current show spine, death
   rules, economy, presentation, and build priority order.
4. [`wiki/perception.md`](wiki/perception.md), [`wiki/detection-formula.md`](wiki/detection-formula.md),
   [`wiki/npc-direction.md`](wiki/npc-direction.md), [`wiki/engine-facts.md`](wiki/engine-facts.md),
   [`wiki/places.md`](wiki/places.md), [`wiki/host-stack.md`](wiki/host-stack.md).

The wiki is a notebook, not marching orders. Discovered truths (code, game, measurements) win: say so and update the
page.

## Completed & live-proven (2026-12-08 – 2026-12-09)
- **Step 0 (Alt-Tab QoL) — DONE:** `nvse_stewie_tweaks.ini` + `OneTweak.ini` keep FNV running live at 60 fps while unfocused (backup `s00-backup-14-before-alttab-fix`, manifest `15`).
- **Step 1 (NVHR test) — REJECTED & ROLLED BACK:** GitHub NVHR `v4.1` (`ec85dc9`) crashed 2/2 soak runs at `0x004EFFEA` with marker X-coord float corruption into `NiNode`; rolled back cleanly (`-Undo`, back to manifest `15`, recorded in `wiki/dead-ends.md`).
- **Step 2 (`VaultStage 0.7.1` -> `0.8.0`) — DONE & LIVE-PROVEN (zero raw hooks):**
  - `scene.snapshot`: 23 high-process actors in **95 µs**; wired into `awareness.ts`, cutting `perception_watch` from **350 ms / 149 cmds (9 actors)** to **46 ms / 1 cmd (12 actors, 132 pairs)**.
  - `line.follow` / `line.clear`: **60 Hz per-frame head-following subtitles** in `OnMainGameLoop` (`SceneGraph::camera +0xAC` -> `NiCamera::WorldPtToScreenPt3 0x00A6FDB0` -> `Tile::SetFloatValue 0x00A012D0`), auto-hiding off screen.
  - Item 8 (`0.8.0`): `nav.cover` (live `NavMeshTriangle` cover bits `0x0FBE0000`, **84–153 µs**), `nav.path` (side-effect-free C++ A\* over live NavMeshes, **762–1,180 µs**), `combat.cover` (live `CombatCoverMap` reservations & procedures, **1–3 µs**), and `player.choice` (`DialogMenu` read-only observer).
- **Step 3 (Perception Gaps 1–8 & NPC Direction) — DONE:**
  - NPC-to-NPC overheard speech (`heard_speech` + `maxSpeechChain` anti-loop guard), `world.hit` + friendly fire, crippled limbs/posture/activity, `DeadDetectList` corpse discovery, wall/cell hearing occlusion (`GetP2PRayCastRange`), richer scenery (`doors`, `FURN`, `staticHint`), decoupled/posture-anchored/archetype-cached vision, two-tier SQLite persistent character memory (`tower/src/memory-db.ts`), and live-proven NPC direction (`tower/src/direct.ts`, 9/10 `Loose*` gestures, `SetAlert`, `Look`, `DefaultSandboxLinkedMarker256`, **55 MCP tools** total).
- **Firefight Polish & Cell-Centered Arena A (2026-12-08 – 2026-12-09) — `18/18` clean pooled trials:**
  - **Camera safety (`tower/src/server.ts`):** `camOverhead` sets `player.SetGhost 1` (preventing crossfire kills on the invisible body that crashed F10 `camLeap` at `0x008B0290`); `camLeap` restores `SetGhost 0` + dead-body `Resurrect 1` guard.
  - **Zero-`MarkForDelete` pooled cast rule:** spawning a fixed actor + marker pool ONCE and reusing via `StopCombat` + `SetPosEx` + `RestoreAV` + `Disable` eliminated the `0x009938BA` AI-thread UAF and ran **18/18 trials cleanly** across three 6-trial A/B runs (`2026-12-08-firefight-ab.json`, `2026-12-09-firefight-cover-ab.json`, `2026-12-09-arena-a-ab.json`).
  - **Two more stability catches (recorded in `wiki/engine-facts.md`):**
    1. Never call JIP `GetPointInNavMesh` (`nav_nearest`) right before `PlaceAtMe XMarker` (crashed 2/2 at `0.04 s`, including `0x0056F989` on `AI Linear Task Thread 2`); pre-verify coordinates and skip `GetPointInNavMesh` during setup.
    2. Use a **clean 25-cell bookmark save** at the arena rather than spawning after a far `player_goto` (35–36 loaded cells). Keep off-camera spawns inside the same `4,096 × 4,096` cell and pace `PlaceAtMe` (250 ms) + settle (600+ ms) before `RemoveAllItems`.
  - **Arena A — East Vegas Parking Lot & Pipe Terrace (`cell 0, 19`, `2246, 79908, 4341`):** table-flat (`relief 17`), `1,850–2,246 u` single-cell margin on all 4 sides, 24 baked cover spots around two horizontal wrecked cars (`Car03` / `Car01`) + stone retaining wall + fence, 0 nearby actors/creatures; host saved a clean 25-cell bookmark save and marked F11 overhead (`raw/camera-marks/20261210T030948-Wilderness.jpg`).
  - **Mirror-match, High-Ground, Mixed Roles & Multi-Species proof at Arena A (`27/27` clean trials total):**
    - Mirror Hold (`10/10` DT, `50/50` Guns via `ForceAV`, `CSNCRTrooper`) repeated cleanly (`0.91×` & `0.90×`); `CombatCoverMap` reserved `2–5` spots; wrecked-car cover cut incoming damage `5×–8×`; Terrace Marksman (`+86 u` high ground) went `26h` dealt vs `2h` taken (`6.6` dmg); `CrSuperMutant1GunB` (`0x3C`) walked `461 u` off-camera + tracked in `scene.snapshot` / `combat.cover` / 60 Hz `line.follow` out of the box (`VStreetSecuritron` stayed put on patrol package and mixed species require `AddToFaction` alignment).
  - **Productized Tower Firefight Runner (`tower/src/firefight.ts`, `tower/test/firefight.test.ts`):** zero-`MarkForDelete` pooled runner with `ARENAS.arena_a`, 4 presets (`hold`, `high_ground`, `east_flank`, `mixed_roles`), timed phase maneuvers, faction alignment, immortal real-damage tabulation, and 4 new MCP tools (`firefight_status`, `firefight_run`, `firefight_result`, `firefight_park` — **59 MCP tools** total).

## Next up (ADR-006 Step 4 — First Living Mojave vertical slice)
1. **Prospector Saloon interior (F10/F11 cutaway already proven):** 2–3 bound characters running autonomous NPC-to-NPC banter (`heard_speech` + 60 Hz subtitles + gestures + persistent SQLite memory) + Crisis Vote (`1`/`2`/`3`) / Faction Shakedown + Roman death vote + simple AI Radio DJ sting, then Thorn Rookie Combine, then Exterior Sieges (reusing `tower/src/firefight.ts`).
2. **Locked ADR-006 rules:** paying members return with debuffs (nemesis style); non-payer deaths = Roman vote (`>= 10` votes to live, else permadeath; group vote for multiple deaths, no coin flip); stream-expiring Caps, no betting at launch; 60 Hz above-head subtitles + Radio DJ, **no in-engine lip-sync**.

## Where things stand on disk (2026-12-10)
- **VaultStage (`0.8.0`, installed `3E6CA8233723DC24`):** `script.run`, `script.eval` (with form addresses), `scene.snapshot`, `line.follow` / `line.clear`, `nav.cover`, `nav.path`, `combat.cover`, `player.choice`, `npc.detection`, JohnnyGuitar dialogue/subtitle/death events, xNVSE hit/combat/death/door events, `HighProcess +0x3dc` `world.noise`, F8/F10/F11 key watches, `mem.heap` + `mem.trace`.
- **Tower (`tower/`):** Node 24, zero runtime deps, port `7078`, **59 MCP tools** at `POST /mcp` (`.mcp.json`, [`wiki/tools.md`](wiki/tools.md)). Full perception bench (`B-01`), pooled firefight runner (`firefight.ts`), detection formula (`detect.ts`), awareness map (`awareness.ts` on `scene.snapshot`), perception log, witness memory (`witness.ts`), engine descriptions + 189 map markers (`describe.ts`), 16,386-cell Mojave map (`places.ts`), vision crops (`vision.ts`), persistent SQLite character memory (`memory-db.ts`), OpenRouter mind (`mind.ts`), speech cues + 60 Hz head-following subtitles (`speech.ts`, `line.ts`), NPC direction (`direct.ts`), `game_settled` + F8 claim, `crash_check`.
- **Show database (`tower/src/vault.ts`):** still holds the old Vault schema; leave it alone until we build the Living Mojave schema cleanly in one pass.
- **Verification:** `bash tests/check.sh` runs offline checks (typecheck, unit tests, sim smoke, VaultStage build + native tests, PowerShell parse checks).

## Facts about this PC
- FNV: `C:\Program Files (x86)\Steam\steamapps\common\Fallout New Vegas` (Steam `1.4.0.525`, all DLC, 4GB-patched,
  xNVSE 6.4.9, JIP LN 57.30, JohnnyGuitar 5.28, ShowOff 1.84, Stewie Tweaks 10.05 + VNV INI + unfocused-run INI, NVTF
  10.61 + INI 1.06, Crash Logger 5.17a, OneTweak 2.0.1.1, **VaultStage 0.8.0**; GECK + Extender; no NVHR).
- User folder: `%USERPROFILE%\Documents\My Games\FalloutNV` (OneDrive removed 2026-11-28). `Fallout.ini` is read-only.
- Build tools: Node 24.22.2, VS 2022 Build Tools (MSVC x86), CMake, Ninja, Windows PowerShell 5.1.
- Reference sources (git-ignored, read-only): `ref/xNVSE` (6.4.9) and `ref/fnv_decomp` (`2b07cb3`, `include/` +
  `build/units.json`).

## How the host works
- Plain, direct language. Bottom-up from what works; measure before/after (3–6 trials per arm); record dead ends and
  observations, never hedge around unproven crash theories.
- Ask before downloads, installs, or touching `../cp2077-live` or the game folder.
- Never wait on the host mid-task: deliver, say what to do, stop. Keep `wiki/now.md` updated at the end of every
  session. Commit on `main` in small focused commits (wiki update in the same commit as code); push only when asked.
