# Tower (new-vegas-shelter)

The show's control plane ([ADR-003](../wiki/decisions/ADR-003-control-plane-and-state.md)). TypeScript on Node 24, no
runtime dependencies. Port **7078** (cp2077-live's Tower keeps 7077). Started from `cp2077-live/tower` on 2026-11-22
([`spikes/T-01`](../wiki/spikes/T-01-tower-copy.md)).

## Run
- Host: double-click `START-TOWER.cmd` in the repo root (supervisor: restarts after updates or crashes).
- Headless: `node src/server.ts` here (`--open` for the window, `--data <dir>` for a scratch database).
- First call for an agent: `GET http://localhost:7078/api/brief`; the API list is `GET /api`.
- Stream overlay: OBS Browser Source `http://localhost:7078/overlay`, 1920x1080, transparent.

## Files
| File | What it is |
| :--- | :--- |
| `src/vault.ts` | The database and every Vault rule: enlist, VR, tiers, packages, presence, draft, results, campaigns. |
| `src/desk.ts` | Chat lines in, Vault changes, bot lines out. The show and the simulation share it. |
| `src/sim.ts` | Mock crowd over a simulated stream or campaign: `node src/sim.ts --viewers 200 --hours 3 --seeds 5`. |
| `src/chathub.ts`, `chat.ts`, `eventsub.ts`, `twitchauth.ts`, `youtube.ts`, `mock-twitch.ts` | Chat transports, bot outboxes, the local mock Twitch. |
| `src/stage-link.ts` | VaultStage file bridge (`vault_cmd.jsonl` / `vault_events.jsonl`); refuses while the plugin folder doesn't exist. |
| `src/obs.ts`, `ops.ts`, `recorder.ts` | OBS technical-difficulties card, host job runner (`.agent/queue/`), event archive. |
| `src/server.ts` | HTTP API, SSE, control window, overlay, self-update. |

## Data
`tower/data/` (git-ignored): `vault.db` (source of truth), `chat.json`, `twitch.json` / `youtube.json` (tokens),
`obs.json`, `events/<date>.jsonl`, `missions/<id>.json`, `notes.jsonl`.

## Checks
`bash tests/check.sh` from the repo root (tests, sim smoke, PowerShell parse check; typecheck once TypeScript is installed).
