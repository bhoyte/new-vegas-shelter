# T-01 Tower copy: PASSED 2026-11-22

**Proven when** (roadmap): `tests/check.sh` passes; mock Twitch connects; overlay serves.

## Evidence
- `bash tests/check.sh`: ALL CHECKS PASSED (26 Node tests, sim smoke, 4 `.ps1` parse-checked). TypeScript typecheck is
  **skipped**: no `tsc` on this PC (cp2077-live's Tower has no `node_modules` either). `npm install` in `tower/`
  needs the host's OK.
- Live run on port 7078 (data in a temp folder): chat mode `mock` -> EventSub WebSocket subscribed; a 40-viewer burst
  plus the chaos script went through the real socket: 45 dwellers enlisted, the twice-delivered line deduped, a T1
  squad drafted, a mock `mission.end` applied (MVP +80, survivors +60, one candidate lost), 7 bot messages, **0**
  rate-limit hits on the mock's Twitch 20/30 s. `GET /overlay` 200, `GET /` 200, `/api/brief` reads
  `stage: NOT INSTALLED`.
- `node:sqlite` loads on Node 24.22.2 (SQLite 3.53.4), no flag needed: ADR-003's open check is closed.

## What was copied, what changed
| Kept (from `cp2077-live/tower`, unchanged unless noted) | Changed / new |
| :--- | :--- |
| `eventsub.ts`, `twitchauth.ts`, `obs.ts`, `ops.ts`, Outbox + `ChatMessage` + `handleFor` in `chat.ts` | `chat.ts`: `!<stat>` parser replaces `!join` and the archetypes |
| `youtube.ts` | **bug fix:** sign-in reported done before the channel lookup returned (see below) |
| `mock-twitch.ts` | crowd types `!str`/`!strength`/...; chaos script rewritten for enlisting |
| `chathub.ts` transport/auth/mode/outboxes | CP2077 queue removed: every line goes to `desk.ts` |
| `stage-link.ts` | FNV folder, `vault_*.jsonl` names; a missing plugin folder = "not installed": no throw, **nothing written** |
| `tower-supervisor.ps1`, `agent-runner.ps1`, `START-TOWER.cmd` | port 7078, titles |
| `server.ts` (args, feed, SSE, brief, chat/OBS/ops routes, restart, self-update) | rewritten without rounds/catalog/program/camera/bench; `/api/vault/*` |
| `recorder.ts` | replaced by a small archive: events by day, one file per mission, notes |
| `public/index.html`, `overlay.html` | new, small (the CP2077 ones were arena-specific) |
| | `vault.ts`, `desk.ts`, `sim.ts` (T-02), `tests/check.sh`, `tools/ps-parse-check.ps1` |

Dropped: `catalog.ts`, `program.ts`, `bench.ts`, `cli.ts`, the camera/director routes (CP2077-only).

## Discovered on the way
- **YouTube sign-in race (also in cp2077-live).** `youtube.ts` set the token before the channel lookup returned, so
  `signedIn()` was briefly true with no channel id; in that window the bot's own replies can't be told apart from
  viewers'. cp2077-live's own `youtube.test.ts` fails on it today (run 2026-11-22, read-only). Fixed in our copy
  (`finishing` flag). Not touched in cp2077-live; the host may want to port the 4-line fix.
- **Handle clashes.** CP2077's queue gave a clashing name the login (`@Neo` on Twitch, `@Neo_yt` on YouTube). That
  rule lived in the queue; it now lives in `desk.ts`.
- The first `stage-link.ts` edit silently missed (a scripted replace); a live `POST /api/stage` caught it (ENOENT,
  nothing written). Now covered by `test/stage-link.test.ts`.
