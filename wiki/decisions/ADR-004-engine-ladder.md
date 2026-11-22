# ADR-004: Engine ladder (data first, hooks last)

- **Status:** ACCEPTED 2026-11-22. Host: "must give way to discovered truths." A probe or measurement beats any rung order written here.
- **Carries over:** `cp2077-live` "work with the engine": in-place edits of the game's own records and its own commands
  are fine; scripted substitutes for native behaviour and Frankenstein features are not. It is fine for something to
  fall short.

## Decision
For every feature, use the first rung that works and write down why the rungs above failed:

1. **ESP data (GECK / xEdit):** GMSTs, packages, combat styles, NPC base forms, initially-disabled refs, enable
   parents, doors, RoomMarkers. Zero runtime risk, survives reloads.
2. **Script commands:** vanilla, xNVSE, JIP LN, JohnnyGuitar, ShowOff. Check their function lists before writing C++.
3. **`VaultStage` plugin calling (1) and (2):** orchestration, nameplate projection, camera math.
4. **Raw hook or memory write at a decomp address:** only with (a) the address and layout from `fnv_decomp`, (b) a
   probe job that proves it in the running game, (c) an entry in [`engine-facts.md`](../engine-facts.md), (d) a reason
   why rungs 1-3 fail.

### C++ rules (from the brief, kept)
- 32-bit x86 MSVC; respect `__thiscall` / `__cdecl` / `__fastcall` on every hook signature.
- Before writing an offset or struct, cite the `fnv_decomp` header or `build/units.json` entry in a comment. The
  decomp's names can be wrong; a probe is the proof.
- Game objects are touched only on the main thread.

### First applications
| Feature | Rung | How |
| :--- | :--- | :--- |
| More active dwellers | 1 | GMST `iAINumberActorsComplexScene` (default 20, hard array limit 50); measure in S-03 |
| `!job` | 1+2 | One package per job station in the ESP; `AddScriptPackage` + `EvaluatePackage` |
| Stances | 1 (+2/3) | Prebuilt `TESCombatStyle` records; switch method chosen in S-07 |
| Roof cutaway, own Vault | 1 | Ceilings on an enable-parent layer |
| Roof cutaway, vanilla interiors | 4 | `APP_CULLED` on nodes above focal Z + 130 |
| Wing gating | 1 | Locked doors / enable-parented barriers |
| Repurposed locations | 1 (fallback 3) | Disable vanilla actors/trigger refs in the ESP or a dedicated cell copy |
| Called shots | 2+3 | Roll in code; apply limb condition AV damage, drop weapon for disarm |
| Breach slow-mo | 2 | `sgtm` / `SetGlobalTimeMultiplier`, after a crash soak |
| Isometric camera | 3 (+4) | Plugin camera offset each frame; frustum FOV; ortho flag experimental |
