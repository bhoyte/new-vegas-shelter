# S-02 Squad fight: plan (started 2026-11-26)

**Proven when** (roadmap): 6 missions on autopilot, 0 stalls; readable at 1080p from iso; mission length 3-5 min.
**Builds:** 6-8 named NPCs in packages vs a hostile group at one vanilla location; isometric telephoto camera
outdoors; kill attribution and MVP in code; stinger over the cell load.

Too big to prove in one go: sub-steps, one primitive each, each with its own probe (AGENTS.md rule 2). Engine ladder
(ADR-004): ESP data, then script commands, then our plugin, then a raw hook only with a decomp citation and a probe.
VaultStage can stay on **rung 2 (script commands)** for most of this, because xNVSE gives plugins two interfaces:

- `NVSEConsoleInterface::RunScriptLine2(line, ref, suppressOutput)` (PluginAPI.h:96-111): run a console/script line.
- `NVSEScriptInterface::CompileExpression` + `CallFunction` (PluginAPI.h:585-622): evaluate an expression with a
  result (number / form / string), e.g. `player.GetPos X`, `SomeRef.GetDead`.

Both run on the main thread from the MainGameLoop drain, like every game call.

| Step | Primitive | Probe (proven when) | Status |
| :--- | :--- | :--- | :--- |
| **S-02a** | `script.run {line}` and `script.eval {expr}` commands in VaultStage | `eval player` returns form `0x14`; `eval player.GetPos X` matches the console; `run player.moveto ...` moves the player; cost per call measured; a bad line fails cleanly (ack error, no crash) | **PROVEN 2026-11-26** (below) |
| S-02b | Mission location: move the focal point (player) to one vanilla exterior; time the cell load (stinger length) | 5 loads timed; keepalives cover them; no `stage.lost` | |
| S-02c | Squad: spawn 6-8 NPCs from vanilla base forms (`PlaceAtMe`), give packages (`AddItem`/`EquipItem`), make them allies | 8 spawned, armed, follow/fight; count vs `iAINumberActorsComplexScene` (engine-facts: 20, unverified) | |
| S-02d | Hostiles + combat + **kill attribution** (who killed whom; damage) | every death reported with a killer; MVP computed in Tower from `mission.end` | research: xNVSE/JIP death events vs polling |
| S-02e | Isometric telephoto camera outdoors, readable at 1080p | screenshots at 3 zooms, host reads names | research: script-level camera (`tfc`, JIP/JohnnyGuitar camera commands) before any hook |
| S-02f | Tower mission machine + autopilot (`mission.load` -> `mission.end` -> results -> next) | 6 missions on autopilot, 0 stalls, 3-5 min each | |
| later | `VaultShelter.esp`: pool NPC base forms (named dwellers), disable vanilla actors/triggers at the location | named squads instead of vanilla base forms | needs the GECK; after a vanilla-only fight works |

## S-02a design
- Commands (stage protocol v3): `script.run {line}` -> ack ok/err; `script.eval {expr}` -> ack `data: {type, num?,
  form_id?, form_type?, str?}`. Only from Tower (local file); both refused while `LOADING`.
- Form results read `TESForm::iFormID` at **+0x0C** and the form type at +0x04. Sources: `ref/fnv_decomp/include/TESForm.h:19-27`
  (`TESForm`, size 0x18, after `BaseFormComponent`'s vtable; "form flags (+8)" note on `FUN_00460340` puts flags at
  +8, so the ID is +0x0C) and xNVSE `GameForms.h:333` (`typeID // 004`). Probe: `eval player` must give `0x14`.
- `NVSEArrayVarInterface::Element` (PluginAPI.h:389-410): 8-byte union then `UInt8 type`; read as plain data. String
  results are copied but **not freed** (freeing needs the game heap's `FormHeap_Free`, an address we haven't
  cited): a small leak per string result, so keep string expressions out of hot paths.
- Compiled expressions are cached by text (compiling is the slow part; compiled scripts are game forms we never free).

## S-02a result (VaultStage 0.2.0, in the save at 60 fps, `node src/stage-cli.ts probe`: 7/7)
| Probe | Result |
| :--- | :--- |
| `eval player` | form `00000014`, form type 59 (0x3B): **the +0x0C / +0x04 reads are right** |
| `eval player.GetPos X/Y/Z` | -73162.9, 1312.4, 8693.9 (Goodsprings) |
| `run player.SetAngle Z 163`, then `eval player.GetAngle Z` | 72.8 -> 163.0: run + eval close the loop |
| `run thisisnotacommand 1 2 3` | **acked ok**: xNVSE's `RunScriptLine2` returns true for an unknown command. No crash. |
| `eval 1 +` | "does not compile" |
| stage after the bad lines | still answers |
| cost, 50 cached evals | in game median **9 us**, max 38 us; round trip median 31.6 ms, max 47.9 ms |

**Rule from this:** `script.run` cannot tell a typo from a real command. Use it for console-style lines (`moveto`,
`tfc`, ...) and check anything that matters afterwards with `script.eval` (moved? alive? spawned?), as the SetAngle
probe does. Lever if missions need errors up front: a compile-checked `script.exec` (CompileScript + CallFunctionAlt);
not needed yet.
