# new-vegas-shelter

A chat-driven Fallout: New Vegas livestream, in development. NPCs defend a familiar New Vegas place while chat
besieges them: viewers earn caps by chatting and pool them into waves of attackers, or into help for the defenders.
The game's own AI does the fighting. Paying members get a named protagonist among the defenders. It's the second show of this kind, after
`cp2077-live`, and it reuses that show's control plane.

Right now it's a test bench: one capability at a time, tried in the running game (currently the NPC perception bench, `wiki/spikes/B-01-perception-bench.md`).

## Layout
- `tower/`: the control plane. TypeScript on Node 24, no runtime dependencies. HTTP control window on port 7078,
  chat (Twitch, YouTube, a mock crowd), the show's database on SQLite (still the Vault model; the siege model isn't built yet), OBS, the stage link to the game.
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
