# S-01 Stage bridge: PASSED 2026-11-26

**Proven when** (roadmap): ping < 200 ms; game restart re-handshakes; killing the game raises the TECH_DIFF card
within 3 s.

## What runs
- **`stage/vaultstage/`**: xNVSE plugin `VaultStage.dll` 0.1.0, 32-bit, MSVC 14.44, static CRT, built by
  `tools/build-vaultstage.cmd` (also run by `tests/check.sh`). Uses only the xNVSE plugin API: the ABI subset is in
  `src/nvse_abi.h`, copied from `ref/xNVSE/nvse/nvse/PluginAPI.h` (6.4.9) with line citations. **No game offsets,
  no hooks, no game memory read** (engine ladder rung 2 for the plugin, nothing lower).
  - `protocol.cpp`: commands in, events out (v3 envelope; `sys.ping`, `sys.hello`; per-sid seq replay guard, expiry,
    `expect_state`; `hb`, `stage.hello`, `stage.state`, `stage.bye`, `pong`, `error`).
  - `bridge.cpp`: the IO thread, files only: tails `vault_cmd.jsonl` from its end at start, recreates
    `vault_events.jsonl` empty, handles Tower's rotation, keeps the events file open with shared read.
  - `plugin.cpp`: `NVSEPlugin_Query/Load` (game only, 1.4.0.525 only), `kMessage_MainGameLoop` drain on the main
    thread (commands, 1 s heartbeat with fps), states from xNVSE messages, IO-thread keepalive (below).
  - Native tests: `protocol_test` 43 checks, `bridge_test` 11 checks.
- **Tower:** `sys.hello` on stage found / restarted, `stage.hello` logged; stall detection (`stage.stalled`);
  normal exit vs crash in the lost alert; card down once the stage reports `VAULT`. `tower/src/stage-cli.ts`
  (`ping`, `hello`, `watch`, `lost`). Stage-link tests cover not-installed, acks, loss, keepalive/stall.
- Installed in `Data\NVSE\Plugins\` (`VaultStage.dll` + `.pdb`); it creates `Data\NVSE\Plugins\VaultStage\` with the
  two jsonl files and `VaultStage.log`. Earlier builds kept in `.agent/out/vaultstage-builds/`.

## Evidence (host at the keyboard, Tower/CLI on this PC)
| Test | Result |
| :--- | :--- |
| Load | xNVSE: "VaultStage; version 1 ... loaded correctly". Main loop running 3.9 s after launch (thread 1468); `stage.hello` lists all 8 plugins. |
| Heartbeat at the main menu | Yes, every 1.0 s from the first frame (state `BOOT`, 60 fps; 19.8 fps once the window lost focus). |
| `sys.ping` x30, main menu (19.8 fps) | 30/30, median 47.2 ms, p95 64.1, **max 64.3 ms** |
| `sys.ping` x30, in the save (60 fps), build 1 | 30/30, median 32.2 ms, **max 47.9 ms** |
| `sys.ping` x30, in the save, final build | 30/30, median 32.6 ms, **max 48.3 ms** |
| Handshake | `sys.hello` acked, `stage.hello` back (CLI and Tower). |
| Clean quit | `stage.bye` ("exit") written, bridge stopped cleanly; Tower: "the game exited normally". |
| **Restart** (Tower running, game relaunched) | New boot id (`bfc25d1a` -> `15fe52e6`), Tower sent `sys.hello` by itself, acked, `stage.hello` back. |
| **Kill** (Task Manager, End task) | Tower declared the stage lost **3.01 s after the last heartbeat**: "crashed or was killed" (no `stage.bye`). Kill happened 0-1 s after that heartbeat, so 2.0-3.0 s from the kill. |
| TECH_DIFF card, **real OBS 33.0.3** (2026-11-26) | Kill at the save: stage lost **3.06 s** after the last heartbeat, OBS switched to "Technical Difficulties" **13 ms** later (returnTo "Scene"). So 2.07-3.07 s from the kill: **the worst case sits on the 3 s line** (by design: loss = 3 s of silence). **Host 2026-11-26: keep 1 Hz / 3 s** ("within 3 s" read as 3 s of silence after the last heartbeat). Rejected for now: 2 Hz + 2 s (~2.1 s worst case), revisit if the card needs to be faster. |

## Found on the way
1. **The main loop doesn't run during a loading screen.** Loading the save paused `kMessage_MainGameLoop` for
   4.5 s (first try) and ~3-4 s (second), and Tower declared the stage lost mid-load: on stream that would have put
   the card up at every mission's cell load. **Fix:** while the loop is silent > 1 s, the IO thread sends a
   keepalive `hb` once a second with `stalled_ms` (atomics + clock only, no game objects). Tower treats it as alive;
   `stalled_ms >= 20 s` raises `stage.stalled` (a hang) and the card. Proven on the second load: `LOADING`,
   keepalives at 1.0 / 2.0 / 3.0 s, `VAULT`, never lost.
2. **Two threads emit events,** and Tower drops any line whose `n` goes back, so numbering and queueing happen under
   one emit lock (plugin.cpp).
3. `kMessage_PostLoadGame` passes its "load succeeded" bool as the pointer value (`Serialization.cpp:763`), not a
   pointer to a bool: my first reading was wrong; checked in the source before the probe.
4. The game drops to ~20 fps when its window isn't focused (seen at the menu and in the save). Fine for the bridge;
   remember it when measuring fps for S-02/S-07 (keep the game focused, or set Stewie/INI background options).

## Not done here (later spikes)
Card-down after a reload with real OBS (code path: `stage.state VAULT` -> cardOff);  named-pipe transport (only if a measured need
appears, ADR-003); any game command beyond `sys.*`.
