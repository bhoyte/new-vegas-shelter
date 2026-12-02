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

## The tools
| Group | Tools |
| :--- | :--- |
| Tower | `tower_brief`, `tower_events` (feed, long-poll), `tower_note` |
| Game | `game_status`, `game_eval` (one expression; it runs, side effects included), `game_run` (one console line, run once; refuses save/quit), `game_player`, `game_refs_near`, `game_ref`, `game_screenshot` |
| World | `world_events` (lines NPCs said, overheard subtitles, deaths, process changes; VaultStage 0.5.0) |
| Perception | `npc_perception` (one actor's senses; with VaultStage 0.4.0 also what it believes: where it places others), `npc_scene` (who detects whom), `nav_nearest` (nearest navmesh point); see [`perception.md`](perception.md) |
| Bench | `bench_status`, `bench_roster` (the bench's actors as the game sees them), `bench_run` (a recipe or ad-hoc steps: spawn, place, remove, clear, kill, revive, ...), `bench_result`, `bench_reset`; see [`spikes/B-01`](spikes/B-01-perception-bench.md) |
| Mind | `npc_packet` (everything one NPC knows, as plain lines), `npc_mind` (that packet to an OpenRouter model: a thought and a line; key in `tower/data/openrouter.json`) |
| Camera | `cam_status`, `cam_toggle` (F10), `cam_overhead`, `cam_leap`, `cam_mark` (F11, returns the picture), `cam_marks` |
| Vault | `vault_summary`, `vault_dwellers`, `vault_missions`, `vault_rules`, `dweller_get` |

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
