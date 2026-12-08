# Handoff: new-vegas-shelter -> Claude Code (updated 2026-12-07)

You are picking up **new-vegas-shelter**: an interactive Fallout: New Vegas livestream (Twitch + YouTube) built on a
Node 24 / TypeScript control plane (`tower/`) and a 32-bit x86 MSVC xNVSE plugin (`stage/vaultstage/`, `VaultStage.dll`
targeting Steam `FalloutNV.exe 1.4.0.525`). It reuses the shape of `../cp2077-live` (read-only reference).

On **2026-12-07**, the host accepted **[`ADR-006`](wiki/decisions/ADR-006-living-mojave.md)**, evolving the pure-siege
format (`ADR-005`) into a **Living Mojave** character-driven hub with rotating activities (Saloon Downtime, Wasteland
Tribunals, Faction Shakedowns, Thorn Rookie Combine / Grudge Duels, Night Watch Horror, and Exterior Sieges).

## Read first (in this order)
1. [`AGENTS.md`](AGENTS.md) — operating contract (wiki rules, engine ladder, x86 C++ rules, latency rules).
2. [`wiki/index.md`](wiki/index.md) and [`wiki/now.md`](wiki/now.md) — map and latest session log.
3. [`wiki/decisions/ADR-006-living-mojave.md`](wiki/decisions/ADR-006-living-mojave.md) — current show spine, death
   rules, economy, presentation, and **exact build priority order**.
4. [`wiki/review-2026-12-07-aistudio.md`](wiki/review-2026-12-07-aistudio.md) — local-grounded audit of what's built vs
   what's left.
5. [`wiki/perception.md`](wiki/perception.md), [`wiki/detection-formula.md`](wiki/detection-formula.md),
   [`wiki/npc-direction.md`](wiki/npc-direction.md), [`wiki/engine-facts.md`](wiki/engine-facts.md),
   [`wiki/host-stack.md`](wiki/host-stack.md).

The wiki is a notebook, not marching orders. Discovered truths (code, game, measurements) win: say so and update the
page.

## Exact priority queue from the host (2026-12-07)

### 0. Quick verification on next boot (unfocused-pause fix applied 2026-12-07)
- Applied with backup in `.agent/out/s00-backup-14-before-alttab-fix/` (manifests `14 -> 15`, `wiki/host-stack.md`):
  - `Data\NVSE\Plugins\nvse_stewie_tweaks.ini`: `bNoAltTabPause = 1`, `bNoPipboyOnAltTab = 1`, `[No Alt-Tab Pause]`
    `bMuteSounds = 0`.
  - `Data\NVSE\Plugins\OneTweak.ini`: `Background=2` (normal priority; `BorderlessWindow=true` and `Active=true` were
    already enabled).
- Verify on next boot that Alt+Tabbing keeps FNV running and rendering live without opening the pause menu. Note:
  `tools/cam-shot.ps1` still requires `-AllowBackground` when capturing while another window has focus.

### 1. FIRST: Install and test NVHR (New Vegas Heap Replacer) — stability first
- **Why:** 6 crashes on Dec 5-6 (`wiki/engine-facts.md`) were vanilla heap-0 free-list corruption (`0x00aaa60a`), and
  VaultStage 0.6.2's heap watch caught heap 0 breaking ~150 ms after garrison `PlaceAtMe`. The host stack
  (`wiki/host-stack.md`) runs on vanilla heaps (`DefaultHeapInitialAllocMB = 500`, no NVHR, no DXVK).
- **Procedure:**
  1. Ask host before downloading/installing (`d3dx9_38.dll` + NVHR from Nexus 69779); take a manifest backup with
     `tools/fnv-manifest.ps1` first.
  2. **Important VaultStage interaction:** `VaultStage 0.6.2`'s `mem.heap` / `mem.trace` walks vanilla heap 0
     (`0x00aaa0e0` in `stage/vaultstage/src/plugin.cpp`). NVHR replaces the vanilla heap allocator, so check/disable
     or guard the vanilla heap-0 walk before booting with NVHR (or confirm safely in `__try` that it cleanly reports
     "NVHR / heap walk skipped" without stalling or faulting).
  3. Run a clean before/after stress test (e.g. `hold-exp5` / `hold-exp6` or multi-wave garrison + spawn cycles) and
     record results in `wiki/host-stack.md`, `wiki/engine-facts.md`, and `wiki/now.md`.

### 2. SECOND: VaultStage upgrades (`stage/vaultstage/`, targeting 0.7.0)
- **Bulk perception snapshot (`scene.snapshot`):** replace ~150 script evals/tick (`0.35 s` for 9 actors, `6-11 s`
  outliers) with 1 main-thread C++ read (< 2 ms) returning all high-process actors' pos, heading, health, limb
  conditions, dead, sneaking, inCombat, combatTarget, currentPackage, and detection records. Cite `ref/fnv_decomp`
  headers / `build/units.json` offsets and wrap every memory read in `__try`.
- **60 Hz per-frame head-following subtitles:** upgrade `S-03` (`line.ts`) so `OnMainGameLoop` projects the speaking
  actor's world head position through the active `NiCamera` directly onto the injected JIP HUD tile (`HUDMainMenu/VSBubble*`)
  every frame, removing the ~570 ms Tower polling lag. (Host is willing to settle for static placement if in-engine
  projection proves brittle.)

### 3. THIRD: Finish Perception ("as aware as possible") & NPC Direction
Full checklist in [`wiki/perception.md`](wiki/perception.md#remaining-gaps-to-make-npcs-as-aware-as-possible):
1. **NPC-to-NPC overheard Tower speech** (`mind.ts` + `speech.ts`): broadcast Tower-spoken lines to nearby actors'
   `heard` logs + `heard_speech` cue so NPCs actually hear and react to each other.
2. **Hits, friendly fire, activity, crippled limbs, corpses:** wire VaultStage's already-emitted `world.hit` into
   `witness.ts`; add current package/procedure + crippled limbs to `describe.ts`; probe/wire discovering existing
   corpses (`GetLOS` to a dead body reads `0`).
3. **Wall/room hearing occlusion & richer scenery** (`witness.ts` + `describe.ts`).
4. **Vision fixes** (`vision.ts`): off-screen target marker on crowd crops + engine posture anchor, decouple vision
   from watcher tick, bypass `minGapS` on death, cache base-outfit looks by editor ID.
5. **Two-tier memory in SQLite:** persistent character-ID episodic + relationship memory alongside short-term
   `perception-log.ts`.
6. **NPC Direction Probes 3-7** (`wiki/npc-direction.md`: sandbox/furniture, `Activate`, `Loose*` gestures, `UseWeapon`,
   `Look`) so aware NPCs can act naturally alongside speaking.

### 4. FOURTH: First Living Mojave vertical slice (`ADR-006`)
- One hub interior (Prospector Saloon — F10/F11 cutaway camera already proven) running Downtime + Crisis Vote /
  Faction Shakedown + simple OBS AI Radio DJ sting, then Thorn Rookie Combine, then Exterior Sieges.
- **Locked ADR-006 rules:**
  - Paying members always return with debuffs, nemesis style.
  - Non-payer deaths = Roman vote (no coin flip; >= 10 votes to live, else permadeath; multiple deaths = one group vote).
  - Stream-expiring Caps, no betting at launch; free Crisis Votes (`1/2/3`), `!back`, `!tip`, dynamic `ActiveChatters`
    scaling, `!cosign` Quorum.
  - Above-head subtitles + simple Radio DJ; **no in-engine lip-sync**.

## Where things stand on disk (2026-12-07)
- **VaultStage:** `0.6.2` installed (`script.run`, `script.eval` with form addresses, `npc.detection`, JohnnyGuitar
  `npc.said`/`world.subtitle`/`actor.dying`/`actor.process`, xNVSE `world.hit`/`world.combat`/`world.death`/
  `world.open`/`world.close`, `HighProcess +0x3dc` `world.noise`, F8/F10/F11 key watches, `mem.heap` + `mem.trace`).
- **Tower (`tower/`):** Node 24, zero runtime deps, port 7078, **49 MCP tools** at `POST /mcp` (`.mcp.json`,
  `wiki/tools.md`). Full perception bench (`B-01`), detection formula (`detect.ts`), awareness map, perception log,
  witness memory, engine descriptions + 189 map markers (`describe.ts`), 16,386-cell Mojave map (`places.ts`), vision
  crops (`vision.ts`), OpenRouter mind (`mind.ts`, key in gitignored `tower/data/openrouter.json`), speech cues +
  above-head HUD bubbles (`speech.ts`, `line.ts`), `game_settled` + F8 claim, `crash_check`.
- **Database (`tower/src/vault.ts`):** still holds the old Vault schema; leave it alone until Perception + VaultStage
  upgrades are done and we build the Living Mojave schema cleanly in one pass.
- **Verification:** `bash tests/check.sh` runs offline checks (typecheck, unit tests, sim smoke, VaultStage build +
  native tests, PowerShell parse checks).

## Facts about this PC
- FNV: `C:\Program Files (x86)\Steam\steamapps\common\Fallout New Vegas` (Steam `1.4.0.525`, all DLC, 4GB-patched,
  xNVSE 6.4.9, JIP LN 57.30, JohnnyGuitar 5.28, ShowOff 1.84, Stewie Tweaks 10.05 + VNV INI, NVTF 10.61 + INI 1.06,
  Crash Logger 5.17a, OneTweak 2.0.1.1, VaultStage 0.6.2; GECK + Extender).
- User folder: `%USERPROFILE%\Documents\My Games\FalloutNV` (OneDrive removed 2026-11-28). `Fallout.ini` is read-only.
- Build tools: Node 24.22.2, VS 2022 Build Tools (MSVC x86), CMake, Ninja, Windows PowerShell 5.1.
- Reference sources (git-ignored, read-only): `ref/xNVSE` (6.4.9) and `ref/fnv_decomp` (`2b07cb3`, `include/` +
  `build/units.json`).

## How the host works
- Plain, direct language. Bottom-up from what works; measure before/after (3-6 trials per arm); record dead ends and
  observations, never hedge around unproven crash theories.
- Ask before downloads, installs, or touching `../cp2077-live` or the game folder.
- Never wait on the host mid-task: deliver, say what to do, stop. Keep `wiki/now.md` updated at the end of every
  session. Commit on `main` in small focused commits (wiki update in the same commit as code); push only when asked.
