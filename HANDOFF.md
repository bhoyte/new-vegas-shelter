# Handoff: new-vegas-shelter -> Claude Code (updated 2026-12-08)

You are picking up **new-vegas-shelter**: an interactive Fallout: New Vegas livestream (Twitch + YouTube) built on a
Node 24 / TypeScript control plane (`tower/`) and a 32-bit x86 MSVC xNVSE plugin (`stage/vaultstage/`, `VaultStage.dll`
`0.8.0` targeting Steam `FalloutNV.exe 1.4.0.525`). It reuses the shape of `../cp2077-live` (read-only reference).

On **2026-12-07**, the host accepted **[`ADR-006`](wiki/decisions/ADR-006-living-mojave.md)**, evolving the pure-siege
format (`ADR-005`) into a **Living Mojave** character-driven hub with rotating activities (Saloon Downtime, Wasteland
Tribunals, Faction Shakedowns, Thorn Rookie Combine / Grudge Duels, Night Watch Horror, and Exterior Sieges).

## Read first (in this order)
1. [`AGENTS.md`](AGENTS.md) — operating contract (wiki rules, engine ladder, x86 C++ rules, latency rules).
2. [`wiki/index.md`](wiki/index.md) and [`wiki/now.md`](wiki/now.md) — map and latest session log.
3. [`wiki/decisions/ADR-006-living-mojave.md`](wiki/decisions/ADR-006-living-mojave.md) — current show spine, death
   rules, economy, presentation, and build priority order.
4. [`wiki/perception.md`](wiki/perception.md), [`wiki/detection-formula.md`](wiki/detection-formula.md),
   [`wiki/npc-direction.md`](wiki/npc-direction.md), [`wiki/engine-facts.md`](wiki/engine-facts.md),
   [`wiki/host-stack.md`](wiki/host-stack.md).

The wiki is a notebook, not marching orders. Discovered truths (code, game, measurements) win: say so and update the
page.

## Completed in ADR-006 Steps 0–3 (2026-12-08, all live-proven)
- **Step 0 (Alt-Tab QoL) — DONE:** `nvse_stewie_tweaks.ini` + `OneTweak.ini` keep FNV running live at 60 fps while unfocused (backup `s00-backup-14-before-alttab-fix`, manifest `15`).
- **Step 1 (NVHR test) — REJECTED & ROLLED BACK:** GitHub NVHR `v4.1` (`ec85dc9`) crashed 2/2 soak runs at `0x004EFFEA` with marker X-coord float corruption into `NiNode`; rolled back cleanly (`-Undo`, back to manifest `15`, recorded in `wiki/dead-ends.md`).
- **Step 2 (`VaultStage 0.7.1` -> `0.8.0`) — DONE & LIVE-PROVEN:**
  - `scene.snapshot`: 23 high-process actors in **95 us**; wired into `awareness.ts`, cutting `perception_watch` from **350 ms / 149 cmds (9 actors)** to **46 ms / 1 cmd (12 actors, 132 pairs)**.
  - `line.follow` / `line.clear`: **60 Hz per-frame head-following subtitles** in `OnMainGameLoop` (`SceneGraph::camera +0xAC` -> `NiCamera::WorldPtToScreenPt3 0x00A6FDB0` -> `Tile::SetFloatValue 0x00A012D0`), auto-hiding off screen.
  - Item 8 (`0.8.0`, zero raw hooks): `nav.cover` (live `NavMeshTriangle` cover bits `0x0FBE0000`, **153 us** across 24 navmeshes), `nav.path` (side-effect-free C++ A\* over live NavMeshes, **762–968 us**), `combat.cover` (live `CombatCoverMap` + `CombatProcedureBeInCover`, **1–3 us**), and `player.choice` (`DialogMenu` read-only observer).
- **Step 3 (Perception Gaps 1–8 & NPC Direction) — DONE:**
  - NPC-to-NPC overheard speech (`heard_speech` + `maxSpeechChain` anti-loop guard), `world.hit` + friendly fire, crippled limbs/posture/activity, `DeadDetectList` corpse discovery, wall/cell hearing occlusion (`GetP2PRayCastRange`), richer scenery (`doors`, `FURN`, `staticHint`), decoupled/posture-anchored/archetype-cached vision, two-tier SQLite persistent character memory (`tower/src/memory-db.ts`), and live-proven NPC direction (`tower/src/direct.ts`, 9/10 `Loose*` gestures, `SetAlert`, `Look`, `DefaultSandboxLinkedMarker256`, 55 MCP tools total).

## Next up: Step 4 — First Living Mojave vertical slice (`ADR-006`)
- One hub interior (Prospector Saloon — F10/F11 cutaway camera already proven) running Downtime (2–3 bound characters with autonomous NPC-to-NPC banter, 60 Hz subtitles, gestures, persistent SQLite memory) + Crisis Vote (`1`/`2`/`3`) / Faction Shakedown + Roman death vote + simple OBS AI Radio DJ sting, then Thorn Rookie Combine, then Exterior Sieges.
- **Locked ADR-006 rules:**
  - Paying members always return with debuffs, nemesis style.
  - Non-payer deaths = Roman vote (no coin flip; >= 10 votes to live, else permadeath; multiple deaths = one group vote).
  - Stream-expiring Caps, no betting at launch; free Crisis Votes (`1/2/3`), `!back`, `!tip`, dynamic `ActiveChatters`
    scaling, `!cosign` Quorum.
  - Above-head subtitles + simple Radio DJ; **no in-engine lip-sync**.

## Where things stand on disk (2026-12-07)
- **VaultStage:** `0.6.2` installed (`script.run`, `script.eval` with form addresses, `npc.detection`, JohnnyGuitar
  `npc.said`/`world.subtitle`/`actor.dying`/`actor.process`, xNVSE `world.hit`/`world.combat`/`world.death`/
  `world.open`/`world.close`, `HighProcess +0x3dc` `world.noise`, F8/F10/F11 key watches, `mem.heap` + `mem.trace`).
- **Tower (`tower/`):** Node 24, zero runtime deps, port 7078, **49 MCP tools** at `POST /mcp` (`.mcp.json`,
  `wiki/tools.md`). Full perception bench (`B-01`), detection formula (`detect.ts`), awareness map, perception log,
  witness memory, engine descriptions + 189 map markers (`describe.ts`), 16,386-cell Mojave map (`places.ts`), vision
  crops (`vision.ts`), OpenRouter mind (`mind.ts`, key in gitignored `tower/data/openrouter.json`), speech cues +
  above-head HUD bubbles (`speech.ts`, `line.ts`), `game_settled` + F8 claim, `crash_check`.
- **Database (`tower/src/vault.ts`):** still holds the old Vault schema; leave it alone until Perception + VaultStage
  upgrades are done and we build the Living Mojave schema cleanly in one pass.
- **Verification:** `bash tests/check.sh` runs offline checks (typecheck, unit tests, sim smoke, VaultStage build +
  native tests, PowerShell parse checks).

## Facts about this PC
- FNV: `C:\Program Files (x86)\Steam\steamapps\common\Fallout New Vegas` (Steam `1.4.0.525`, all DLC, 4GB-patched,
  xNVSE 6.4.9, JIP LN 57.30, JohnnyGuitar 5.28, ShowOff 1.84, Stewie Tweaks 10.05 + VNV INI, NVTF 10.61 + INI 1.06,
  Crash Logger 5.17a, OneTweak 2.0.1.1, VaultStage 0.6.2; GECK + Extender).
- User folder: `%USERPROFILE%\Documents\My Games\FalloutNV` (OneDrive removed 2026-11-28). `Fallout.ini` is read-only.
- Build tools: Node 24.22.2, VS 2022 Build Tools (MSVC x86), CMake, Ninja, Windows PowerShell 5.1.
- Reference sources (git-ignored, read-only): `ref/xNVSE` (6.4.9) and `ref/fnv_decomp` (`2b07cb3`, `include/` +
  `build/units.json`).

## How the host works
- Plain, direct language. Bottom-up from what works; measure before/after (3-6 trials per arm); record dead ends and
  observations, never hedge around unproven crash theories.
- Ask before downloads, installs, or touching `../cp2077-live` or the game folder.
- Never wait on the host mid-task: deliver, say what to do, stop. Keep `wiki/now.md` updated at the end of every
  session. Commit on `main` in small focused commits (wiki update in the same commit as code); push only when asked.
