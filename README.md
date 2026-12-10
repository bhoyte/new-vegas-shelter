# new-vegas-shelter

An interactive, chat-driven *Fallout: New Vegas* livestream (Twitch + YouTube) built on a Node 24 / TypeScript control plane (`tower/`) and a 32-bit x86 MSVC xNVSE plugin (`stage/vaultstage/`, `VaultStage.dll 0.8.0` targeting Steam `FalloutNV.exe 1.4.0.525`). It reuses and extends the control plane from `cp2077-live`.

Under [`ADR-006`](wiki/decisions/ADR-006-living-mojave.md) ("Living Mojave"), the show combines a persistent character-driven hub with rotating activities (Saloon Downtime, Wasteland Tribunals, Faction Shakedowns, Thorn Rookie Combines, Night Watch Horror, and Exterior Sieges). The game's own AI and physics decide outcomes while Tower owns canonical state, audience votes, memory, and direction.

## Current status (2026-12-09)
- **`VaultStage 0.8.0` live-proven (zero raw hooks):**
  - `scene.snapshot` (`95 µs` for 23 actors; cut `perception_watch` from 350 ms / 149 cmds to **46 ms / 1 cmd**).
  - `line.follow` / `line.clear` (**60 Hz** in-engine head-following subtitles above speaking NPCs, auto-hiding off screen).
  - `nav.cover` (live `NavMeshTriangle` cover bits, `84–153 µs`), `nav.path` (side-effect-free C++ A\* across loaded cells, `< 1 ms`), `combat.cover` (live `CombatCoverMap` reservations & procedures, `1–3 µs`), and `player.choice` (`DialogMenu` observer).
  - `npc.detection`, JohnnyGuitar dialogue/subtitle/death events, xNVSE hit/combat/death/door events, `HighProcess` noise records, hotkeys (`F8`/`F10`/`F11`), and `mem.heap` / `mem.trace`.
- **Perception Gaps 1–8 & NPC Direction closed:** NPC-to-NPC overheard speech (`heard_speech`), `world.hit` + friendly fire, crippled limbs/posture/activity, `DeadDetectList` corpse discovery, raycast hearing occlusion, decoupled/posture-anchored vision crops, persistent SQLite character memory (`tower/src/memory-db.ts`), and allowlisted physical direction (`tower/src/direct.ts`).
- **Controlled Firefight Polish (`18/18` clean trials across 3 A/B batteries):**
  - Fixed zero-`MarkForDelete` actor/marker pool + `player.SetGhost 1` in F10 overhead + off-camera spawn & natural jog-in.
  - Scouted cell-centered cover soundstage **Arena A** (`cell 0, 19`, East Vegas Parking Lot & Pipe Terrace, `2246, 79908`, `1,850–2,246 u` single-cell margin on all 4 sides, 24 baked cover spots, 0 nearby actors/creatures) and verified `10/10` DT + `50/50` Guns mirror parity (`0.91×` baseline symmetry) with **`5×–8×`** damage reduction behind wrecked-car cover.
- **Next:** further firefight polish (covered/high-ground flanking, multi-role/silhouette squads, productized `tower/src/` firefight runner) and the `ADR-006` Living Mojave vertical slice (Prospector Saloon interior).

## Layout
- `tower/`: control plane. TypeScript on Node 24, zero runtime dependencies. HTTP control window on port `7078`, chat (Twitch, YouTube, mock crowd), SQLite state (`vault.ts`, `memory-db.ts`), OBS integration, stage bridge, perception/vision/mind/speech/direction modules, and **55 MCP tools** at `POST /mcp` (`.mcp.json`, [`wiki/tools.md`](wiki/tools.md)).
- `stage/vaultstage/`: `VaultStage.dll`, 32-bit x86 MSVC xNVSE plugin talking to Tower via protocol v3 ([`wiki/stage-protocol.md`](wiki/stage-protocol.md)).
- `wiki/`: compiled working memory. Start at [`wiki/index.md`](wiki/index.md) and [`wiki/now.md`](wiki/now.md). A notebook, not a rulebook.
- `raw/`: append-only source material (briefs, AI Studio evaluations, F11 camera marks + screenshots).
- `tools/`: build, install-manifest, Mojave ESM map extractors, and helper scripts. `tests/check.sh`: full offline verification suite.
- `AGENTS.md`: operating contract for coding agents. `HANDOFF.md`: current project handoff notes.

## Running
- **Tower:** `START-TOWER.cmd` (supervised, auto-restarts on code changes), or `node src/server.ts` in `tower/`.
- **Offline checks:** `bash tests/check.sh` (TypeScript check, unit tests, sim smoke run, VaultStage build + native tests, PowerShell parse checks).
- **Game requirements:** Steam `FalloutNV.exe 1.4.0.525` with xNVSE and the plugins pinned in [`wiki/host-stack.md`](wiki/host-stack.md).

MIT licence (`LICENSE`). Not affiliated with Bethesda or Obsidian. *Fallout: New Vegas* is theirs; this repo holds no game files.
