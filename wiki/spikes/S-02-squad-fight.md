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
| S-02b | Mission location: move the focal point (player) to one vanilla exterior; time the cell load (stinger length) | 5 loads timed; keepalives cover them; no `stage.lost` | **dropped as a step** (host, 2026-11-26): fight first; the plugin already logs every load pause, read it when we travel |
| S-02c | Squad: spawn 6-8 NPCs from vanilla base forms (`PlaceAtMe`), give packages (`AddItem`/`EquipItem`), make them allies | 8 spawned, armed, follow/fight; count vs `iAINumberActorsComplexScene` (engine-facts: 20, unverified) | |
| S-02d | Hostiles + combat + **kill attribution** (who killed whom; damage) | every death reported with a killer; MVP computed in Tower from `mission.end` | research: xNVSE/JIP death events vs polling |
| S-02e | Isometric telephoto camera outdoors, readable at 1080p | screenshots at 3 zooms, host reads names | research: script-level camera (`tfc`, JIP/JohnnyGuitar camera commands) before any hook |
| S-02f | Tower mission machine + autopilot (`mission.load` -> `mission.end` -> results -> next) | 6 missions on autopilot, 0 stalls, 3-5 min each | |
| later | `VaultShelter.esp`: pool NPC base forms (named dwellers), disable vanilla actors/triggers at the location | named squads instead of vanilla base forms | needs the GECK; after a vanilla-only fight works |

## First fight (2026-11-26, Goodsprings, no travel)
Host's call: stop planning for failures, put a fight on screen. Done with the two S-02a commands only:
- IDs from `FalloutNV.esm` via `tools/esm-census.py` (read-only, 0.5 s, 4,442 NPC_/WEAP/LVLN records with editor
  IDs, names, factions; `.agent/out/census-fnv.json`). Leveled lists chosen so each spawn rolls its own gear:
  **`VarNCRTrooper` (`001543DF`)** and **`VarPowderGangerAll` (`00154419`)**; vanilla factions are already enemies.
- `script.run tgm`, then 8 x `script.eval player.PlaceAtMe VarNCRTrooper 1 400 2` and 6 x
  `... VarPowderGangerAll 1 1800 0`: each returned its new actor ref (`FF00131C`...), 0.6-9.5 ms per spawn, 60 fps.
- They fought on their own (host AFK; screenshots `ScreenShot0/1.png` in the game root). **Result: 8/8 NCR alive
  (two at 48/50 HP), 6/6 gangers dead.**
- **Runtime refs in expressions:** `FF00131C.GetDead` does not compile (scripts name things by editor ID);
  **`(BuildRef 255 4892).GetDead` works** (xNVSE `BuildRef modIndex formID`; 4892 = 0x131C). `BuildRef(255, 4892)`
  and `GetDead (BuildRef ...)` don't.
- **Kill attribution, first look:** JIP `(BuildRef ...).GetKiller` named the killer for **2 of 6** dead gangers (both NCR
  troopers); 4 returned none (cause unknown: maybe their own dynamite). Health via `GetAV Health` works (negative
  when dead). So: deaths are easy; "who killed whom" needs more than `GetKiller` (S-02d).
- **Cleanup:** `script.run FF00131C.Disable` then `.MarkForDelete` for each spawned ref, checked with
  `(BuildRef 255 n).GetDisabled` = 1: all 14 removed. The console path accepts runtime ref IDs directly; expressions
  need `BuildRef`. Weapons and limbs weren't tracked separately, but the host checked the street afterwards: nothing
  left (dropped gear and limbs went with their actors).

## Camera, first results (S-02e, 2026-11-26)
- **Seeing the game:** the host declined screen access to the game window; no plugin has a screenshot command; OBS
  `GetSourceScreenshot` works (Tower `POST /api/obs/screenshot`) but the cp2077 scene collection's Game Capture
  doesn't capture New Vegas, and **the game won't render when it isn't the foreground window** (the host's machine
  froze hard once with the game in the background). So: the host presses Print Screen in game, I read
  `ScreenShotN.png` from the game root. A second monitor is coming.
- **Overhead telephoto works with vanilla console commands only** (rung 2): move the player up and back, `SetAngle X`
  (positive = looking down), `fov 30`, then `tfc` freezes that view without the first-person weapon. JIP/ShowOff
  `SetCameraTranslate` / `SetCameraRotate` exist but stay untried (no docs reachable: geckwiki sits behind a
  Cloudflare check).
- Shot 1 (`tcl`, 2000 back / 1700 up / 40 deg): good angle; the player then fell and died (god mode wasn't on after
  a restart; `tcl` didn't stop the fall).
- Shot 2 (`ScreenShot6.png`, 1550 back / 1700 up / 40 deg, fov 30, 4 NCR vs 4 gangers): **fighters readable from
  above**, bodies clear at mid-frame; problems: the schoolhouse roof filled the bottom third, the HUD was on ("You
  are crippled": the fall, with 100k health). Fight: NCR 4-0, and **`GetKiller` named all 4 killers** this time.
- **Tower camera (control window + `POST /api/cam`):** `overhead` (now 2200 up / 55 deg, back = up/tan(pitch) so the
  view centres on the player's spot; after `tfc` freezes the view the player goes straight back to the ground, so
  nothing falls; HUD hidden with `tm`) and `leap` (free camera off, player back, level, fov 75, HUD back). `tfc` and
  `tm` are toggles with no state query, so Tower remembers what it set (`data/cam.json`).

## Crash: delete, then spawn at once (2026-11-26, 8 vs 8 attempt)
Sequence: `Disable` + `MarkForDelete` the last fight's 8 refs, `leap`, read the player's position, then the first
`PlaceAtMe VarNCRTrooper` returned **`FF001315`, the ID of a ref just marked for deletion**; ~2 s later the game
crashed: `EXCEPTION_ACCESS_VIOLATION` on the main thread at `0x0040117A`, inside cell processing (stack: Goodsprings
`TESObjectCELL`, `GridCellArray`, `NiCamera`). VaultStage is not on the stack; every command was acked. Log:
[`S-02-runs/2026-11-26-crash-markfordelete-then-spawn.log`](S-02-runs/2026-11-26-crash-markfordelete-then-spawn.log).
**Hypothesis (unproven):** the game recycled the freed ID while the deletion was still pending in the cell. The first
cleanup didn't crash (nothing spawned right after). **Rule until disproven:** in a live session only `Disable`;
delete at a safe point (cell change), or reuse refs instead of respawning.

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
