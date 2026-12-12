# Tower's tools (MCP)

Built 2026-11-27 so agents can ask the running game directly instead of a hand-written probe each time (host: "an
agent friendly show"; idea borrowed from SkyrimNet's MCP server, see `now.md`). Each probe that works can become a
tool and stay one.

## Using it
- Endpoint: `POST http://localhost:7078/mcp` (MCP over HTTP, JSON answers, no sessions). This PC only; with
  `--lan` it needs Tower's token. Browser pages from other sites are refused (Origin check).
- Claude Code: the repo's `.mcp.json` registers it as `tower` (a new session asks once to allow it). Elsewhere:
  `claude mcp add --transport http tower http://localhost:7078/mcp`.
- Code: `tower/src/tools.ts` (registry, argument checks, game helpers), `tower/src/tower-tools.ts` (the tools),
  `tower/src/mcp.ts` (the protocol). Tests: `tower/test/mcp.test.ts` against a fake game.
- Calls that change something (and failures) show in Tower's Feed as `tower.mcp`.

## The tools (59 registered in `tower/src/tower-tools.ts`, updated 2026-12-10)
| Group | Tools |
| :--- | :--- |
| Tower | `tower_brief`, `tower_events` (feed, long-poll), `tower_note` |
| Game & diagnostics | `game_status`, `game_settled` (settle gate + F8 claim), `game_eval` (compiles and runs), `game_run` (console line; refuses save/quit), `game_player`, `game_refs_near`, `game_ref`, `game_screenshot`, `crash_check` (correlates CrashLogger + lifecycle + heap watch), `mem_trace` (VaultStage 0.6.2 heap-0 trace) |
| World & map | `world_events` (VaultStage 0.5.0/0.6.0/0.8.0 dialogue, player dialogue choices, subtitles, deaths, hits, combat, doors, noise), `map_place`, `map_sites`, `player_goto` (`places.ts`, 16,386 exterior cells from `FalloutNV.esm`) |
| Perception & awareness | `scene_snapshot` (VaultStage 0.7.1 bulk C++ read of all high-process actors, limbs, corpses seen, detection in ~95 us), `nav_cover` (VaultStage 0.8.0 live NavMesh cover bits `0x0FBE0000` & threat-facing cover spots in ~150 us), `nav_path` (VaultStage 0.8.0 side-effect-free A\* reachability & shortest path over live NavMeshes in < 1 ms), `combat_cover` (VaultStage 0.8.0 live `CombatCoverMap` reservations & active actor cover procedure in ~2 us), `npc_perception` (senses + VaultStage 0.4.0 `npc.detection` beliefs), `npc_scene` (high-process actors), `npc_why` (formula vs engine explanation), `npc_awareness` (full pair matrix, view cones, notice rings), `npc_memory` (perception + witness log), `perception_watch` (background watcher toggle), `nav_nearest` (nearest navmesh point) |
| Bench | `bench_status`, `bench_roster`, `bench_run` (recipes or ad-hoc steps: spawn, adopt, remove, clear, kill, revive, place, noise, why, ...), `bench_result`, `bench_reset`; see [`spikes/B-01`](spikes/B-01-perception-bench.md) |
| Firefight | `firefight_status` (arenas, presets, active pool, recent runs), `firefight_run` (pooled zero-`MarkForDelete` choreographed firefight supporting `in_place` or off-camera `run_in` staging, lore inventories, non-combatant Pack Brahmin assets, `world.hit` & `CombatCoverMap` telemetry, plus Wasteland Zodiac mid-battle thoughts/shouts & post-battle survivor journals saved to SQLite when `experience: true`; presets: `hold`, `high_ground`, `east_flank`, `mixed_roles`, `canonical_4v4`, `caravan_ambush`, or custom `scenario`), `firefight_result`, `firefight_park` (calm off-camera disable, zero `MarkForDelete`) |
| Mind, vision, speech & direction | `member` (toggle full perception/vision kit on an actor), `npc_packet`, `npc_mind` (OpenRouter thought + line + optional action), `npc_character` (persistent SQLite character memory, Wasteland Zodiac `signs`/`packages`/`roll`/`persona`/mood, canonical 40-pt SPECIAL/Traits/Skills/Perks sheets, thoughts, survivor journals, relationships & nemesis scars), `npc_direct` (safe allowlisted physical NPC actions: draw/holster, look, 9 Loose* gestures, walk/run/follow/sandbox, combat/flee), `vision_look`, `vision_status`, `npc_speech`, `npc_address`, `npc_line` (60 Hz in-engine head-following HUD subtitle) |
| Camera | `cam_status`, `cam_toggle` (F10), `cam_overhead`, `cam_pose`, `cam_leap`, `cam_mark` (F11, returns screenshot), `cam_marks` |
| Vault (legacy) | `vault_summary`, `vault_dwellers`, `vault_missions`, `vault_rules`, `dweller_get` |

## Who may call what (with the companion site in mind)
Host's idea (2026-11-27, not built): a site for subscribers where each has their dweller, picks a voice and look,
reads and writes a diary. Lead with value. So tools are plain functions, not tied to MCP, and each has a scope:
- `host`: this PC's agents. Game control, raw script, the camera, the whole Vault.
- `member`: safe for a signed-in viewer. When a call is bound to a viewer, the registry replaces `user` with theirs,
  so they only ever get their own dweller. Today that's `dweller_get`; diary, voice and look would join it.

## Seen so far
- 2026-11-27, Goodsprings, outside: `game_refs_near` found the burnt picket fence by editor ID
  (`NVFencePickBurnt*`), its gate (a door), two `DefaultRakingMarker` idle markers and two settlers; 41 refs in 1.4 s.
  Details in [`engine-facts.md`](engine-facts.md).
- Camera tools and `game_screenshot` not tried through MCP yet (they need the game in front).
