# ADR-003: Control plane, state and the stage

- **Status:** ACCEPTED 2026-11-22. Host: "in order, but we have to be undogmatic and flexible; the wiki is not marching orders." Change it when the work shows a better way.
- **Builds on:** `cp2077-live` ADR-004 (Tower, gates, macros, producer agent) and `wiki/stage-protocol.md` v2.

- **2026-12-01, for [`ADR-005`](ADR-005-siege-format.md):** the database holds caps ledgers, named threats,
  protagonists and sieges instead of dwellers, jobs and resources. The broadcast save boots to a siege location, not
  a Vault cell. Everything else here stands.

## Decision

### Shape
```
Twitch / YouTube chat ──> Tower (TypeScript, Node 24) ──> stage protocol v3 ──> xNVSE plugin "VaultStage" (C++, x86)
                            │  SQLite: dwellers, jobs, resources, seasons            │  main-thread command drain
                            │  gates, program, producer API, overlay, OBS            │  events, heartbeat
                            └─ external radio player + TTS (separate processes)     └─ FalloutNV.exe
```

| Layer | Owns | Never does |
| :--- | :--- | :--- |
| Tower | Database (source of truth), lobby/line, draft, program, gates, macros, overlays, OBS, chat I/O, radio/TTS control, audit log, rehydrate | Combat math, per-frame camera |
| Stage (`VaultStage` + ESP) | Claiming pool dwellers, packages, combat, hit rolls, kill/XP attribution, camera at frame rate, nameplate projection | Persistence, chat, timers that advance the show |
| Producer agent | GO on gates it holds, macro picks, squad draft inside floors, between-mission tuning | Outcomes, anything during a live fight |
| Host | Program feed, veto, panic, any manual gate | Clicking in-game menus on stream |

### Tower: copy, then converge
Copy `cp2077-live/tower` into this repo as the starting point. Keep: `chat.ts` rules engine (new verbs), `chathub.ts`,
`eventsub.ts`, `youtube.ts`, `twitchauth.ts`, `mock-twitch.ts`, `obs.ts`, `ops.ts`, `recorder.ts`, `bench.ts`,
`stage-link.ts` (new transport option), overlay server. Replace: catalog, program, server's round logic. Run on port
**7078** so both Towers can coexist. Extract a shared `tower-core` only after both shows run (no shared code while
CP2077 is live).

### State
- SQLite via Node's built-in `node:sqlite` (Tower stays dependency-free). Confirmed 2026-11-22 (T-01): loads on the
  PC's Node 24.22.2 without a flag (SQLite 3.53.4); `tower/data/vault.db`, WAL mode.
- Every show boots one **broadcast save** (Vault cell, player parked, clean inventory, no tracked quest) and Tower
  sends `vault.hydrate`. The game is **never saved** during a show. Crash = reload + hydrate.
- Season reset, member status, Community Chest, caps: database operations, logged.

### Stage transport
- v3 keeps v2's envelope exactly (`sid`, `seq`, `expires`, `expect_state`, one `ack` per command, 1 s heartbeat,
  3 s loss -> TECH_DIFF). See [`stage-protocol.md`](../stage-protocol.md).
- Start with **files** (`vault_cmd.jsonl` / `vault_events.jsonl`): Tower already speaks them, latency ~100 ms is fine for
  show beats. Upgrade to a named pipe when a measured need appears; the C++ side makes that easy.
- Threading in the plugin: IO thread reads/writes files or the pipe and touches no game objects. Commands go through a
  single-producer/single-consumer queue to the xNVSE `MainGameLoop` callback, which is the only place game state is
  read or written. Events go back the same way.

### Reasons
- Tower has already survived real Twitch-scale bursts, reconnects and a 16-round autopilot program.
- A database as the source of truth turns the brief's hardest part (off-screen sync) into the normal path.
- Same envelope means the stage simulator, recorder and agent API carry over unchanged.

## Revisit when
File IPC measurably limits a feature (camera follow from Tower would be one; it should stay in the stage anyway).
