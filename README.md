# new-vegas-shelter

A chat-driven Fallout: New Vegas livestream, in development. Viewers enlist from chat, get a named Vault dweller, and
get drafted into short missions where the game's own AI does the fighting. It's the second show of this kind, after
`cp2077-live`, and it reuses that show's control plane.

Right now it's a test bench: one capability at a time, tried in the running game (currently the isometric camera).

## Layout
- `tower/`: the control plane. TypeScript on Node 24, no runtime dependencies. HTTP control window on port 7078,
  chat (Twitch, YouTube, a mock crowd), the Vault model on SQLite, OBS, the stage link to the game.
  AI agents get MCP tools at `POST /mcp` (`.mcp.json`, `wiki/tools.md`).
- `stage/vaultstage/`: `VaultStage.dll`, an xNVSE plugin (32-bit MSVC) that talks to Tower through files
  (protocol v3, `wiki/stage-protocol.md`).
- `wiki/`: working notes. Start at `wiki/index.md` and `wiki/now.md`. A notebook, not a rulebook.
- `raw/`: append-only source material (the original brief, camera marks with screenshots).
- `tools/`: build, install-manifest and helper scripts. `tests/check.sh`: everything checkable without the game.
- `AGENTS.md`: the working contract for coding agents. `HANDOFF.md`: project handoff notes.

## Running
- Tower: `START-TOWER.cmd` (supervised, restarts itself on code changes), or `node src/server.ts` in `tower/`.
- Checks: `bash tests/check.sh` (typecheck, unit tests, a simulation smoke run, the plugin build with its native tests,
  PowerShell parse checks).
- The game side needs FalloutNV.exe 1.4.0.525 (Steam) with xNVSE and the plugins pinned in `wiki/host-stack.md`.

MIT licence (`LICENSE`). Not affiliated with Bethesda or Obsidian. Fallout: New Vegas is theirs; this repo holds no game files.
