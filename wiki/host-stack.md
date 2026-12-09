# Host stack — Fallout: New Vegas

Pin every version; never update the stack in a show week.

## Install (checked 2026-11-22, read-only)
- **Path:** `C:\Program Files (x86)\Steam\steamapps\common\Fallout New Vegas`
- **Store:** Steam (app 22380). Installed 2026-11-22, clean vanilla, never modded.
- **`FalloutNV.exe`:** FileVersion **1.4.0.525** (the decomp's target), 16,549,704 bytes,
  SHA-256 `3a87f92f011e5dc9179ddf733cf08be2b39ea6e5b7a8a9e3a9a72dafcc1b104d`.
  Has a `.bind` section (Steam DRM wrapper: code encrypted on disk, as the decomp README says) and is **not
  Large-Address-Aware**. The 4GB patcher is the first install.
- **Content:** `FalloutNV.esm`, `Update.bsa`, all four story DLCs (Dead Money, Honest Hearts, Old World Blues,
  Lonesome Road), Gun Runners' Arsenal, Caravan/Classic/Mercenary/Tribal packs. `Data/Music/Fallout1and2` exists.
- **Not present:** `nvse_loader.exe`, `Data/NVSE/`, `GECK.exe`. No mod manager seen yet.
- **Node.js 24.22.2** is on this PC (used by `cp2077-live`); `node:sqlite` works (SQLite 3.53.4). **No TypeScript
  compiler** is installed (neither globally nor in cp2077-live's Tower): `npm install` in `tower/` needs the host's OK.

## To install (S-00), versions to pin when installed
**Proposed list with sources, order and procedure: [`spikes/S-00-install-list.md`](spikes/S-00-install-list.md)**
(2026-11-22, waiting for the host's OK). Seen then: xNVSE 6.4.9, JohnnyGuitar 5.28, ShowOff 1.84 (GitHub); Nexus-only
versions get recorded at download. Crash logger = Yvile's Crash Logger (Nexus 82540). Manual install, no MO2 (its
virtual file system would hide the stage bridge files from Tower). Build tools for S-01: no MSVC on this PC yet.

| Piece | Why | Version | Notes |
| :--- | :--- | :--- | :--- |
| FNV 4GB Patcher | Large-address-aware exe; loads xNVSE | **1.5** (run 2026-11-22) | Keeps a `FalloutNV_backup.exe` |
| xNVSE | Plugin host for `VaultStage` | **6.4.9** (installed 2026-11-22) | |
| JIP LN NVSE | Script commands (engine ladder rung 2) | | |
| JohnnyGuitar NVSE | Script commands | | |
| ShowOff xNVSE | Script commands | | |
| lStewieAl's Tweaks | Engine fixes and options | | |
| NVTF | Frame pacing | | |
| Crash logger | Crash evidence | | |
| GECK + GECK Extender | Building the Vault and `VaultShelter.esp` | | GECK is a separate Steam tool |
| VaultStage.dll | Our stage plugin | | `Data/NVSE/Plugins/` |
| VaultShelter.esp | Our data | | `Data/` |

Download only from each project's official page (GitHub releases / Nexus). Get the host's go-ahead before installing.

## Installed (pinned)
- **xNVSE 6.4.9**, 2026-11-22, from `github.com/xNVSE/NVSE/releases/download/6.4.9/nvse_6_4_9.7z` (5,326,524 B,
  SHA-256 `81fb0638f87b2c822270e37cf2ca118d39e2425f13028f9173b172c5fdb2eb88`, matches GitHub's digest). Copied into
  the game root; manifest diff = exactly 9 new files (4 DLL/EXE, 4 PDB, `Data\NVSE\nvse_config.ini`), nothing changed:
  - `nvse_1_4.dll` 1392128 B, SHA-256 `e82c5d348bac255a8ff4cf477df2e48149304b18f02b42b2a835c3cba71f3dfb`
  - `nvse_editor_1_4.dll` 762880 B, SHA-256 `4191776b53536b8a9a3b0e3b5cb3826e9843d322af7519da123cff5c94d6864a`
  - `nvse_loader.exe` 155136 B, SHA-256 `da4204a0e940693a553ce0636a0ac7eb91eb1db149289684676093e01cc9a5eb`
  - `nvse_steam_loader.dll` 42496 B, SHA-256 `aee398e4f249923a5ae9e6efb60c98cf402e34426860dbed6e79d7cd7c9c62b0`
  - `Data\NVSE\nvse_config.ini` 3119 B, SHA-256 `42316c21a8885f0f820da73d5679d9de3d811c090d2a61e97ea3a3abdac9dd6c`
- **FNV 4GB Patcher 1.5** (Nexus 62552, file `4GB Patcher-62552-1-5-1618787921.7z`, SHA-256
  `51655788e8454cb8c9b890c86ea2a5fdba722f73f9a367ac2dbbdb0617d91b11`; one unsigned `FNVpatch.exe`), run 2026-11-22:
  "Patching FalloutNV.exe [US]... FalloutNV.exe patched!". `FalloutNV.exe` is now **large-address-aware**, same size,
  SHA-256 `518c87f58a6c4d9826e9ef8fbb7f4213882fa70822675610d45aea2464502a57`. `FalloutNV_backup.exe` = the original
  (`3a87f92f...104d`). Manifest diff: exe changed, backup added, nothing else. `FNVpatch.exe` removed from the root after.
  The patcher waits for a key at the end: feed it stdin when scripting it.
- **First boot 2026-11-22 (host, from Steam): main menu, clean quit.** Proof is in the game root logs:
  `nvse_steam_loader.log` (Steam launch hooked; exe 1.4.0.525; "Preloading plugins ... Failed to find any plugins!",
  correct with none installed; "returned from winmain (0)") and `nvse.log` ("NVSE runtime: initialize (version =
  6.4.9 ...)", "init complete"). The xNVSE loader also raises the default heap to 500 MB. Check these two logs after
  every boot from now on.
- **Plugins, 2026-11-22** (copied into `Data\`, no overwrites; manifest `04 -> 05`: 86 files added, all under `Data\`,
  nothing changed). Archive SHA-256 in brackets.

  | Piece | Version | Source file | Files |
  | :--- | :--- | :--- | :--- |
  | JIP LN NVSE | **57.30** (Nexus, 25 May 2024; needs xNVSE 6.3.4+) | `JIP LN NVSE Plugin-58277-57-30-1716662080.7z` [`729bfc14...2184`] | `jip_nvse.dll`, `.pdb`, `textinput/texteditmenu.xml` |
  | JohnnyGuitar NVSE | **5.28** (GitHub, 2026-05-30) | `JohnnyGuitarNVSE-5.28.zip` [`5ab249af...30bc`, = GitHub digest] | `johnnyguitar.dll`, `.pdb`, `JohnnyGuitar.ini` |
  | ShowOff xNVSE | **1.84** (GitHub, 2026-03-28) | `ShowOffNVSE-1.84.zip` [`cbf42c1b...fdc5`, = GitHub digest] | `ShowOffNVSE.dll`, `.pdb` (no ShowOff INI) |
  | lStewieAl's Tweaks | **10.05** (Nexus, 19 Oct 2026) | `Stewie Tweaks 66347 10.05 ...ohyF293b.zip` [`5142302c...37da2da`] | `nvse_stewie_tweaks.dll`, `.pdb`, readme, `Tweaks/MenuConfig/AllTweaks.json`, `Menus/` + `Textures/` (all new loose files) |
  | Stewie Tweaks INI | VNV INI (ModdingLinked release 2025-12-13) | `Stewie_Tweaks-VNV_INI.7z` [`c0a2ec3e...d927`, = GitHub digest] | `nvse_stewie_tweaks.ini` |
  | New Vegas Tick Fix | **10.61** (Nexus, 26 Aug 2025) | `NVTF-66537-10-61-1756195258.7z` [`61463f4a...8281`] | `NVTF.dll`, `.pdb`; **needs `NVTF.ini`** (see below) |
  | Yvile's Crash Logger | **5.17a** (Nexus, 20 Mar 2026) | `Crash Logger-82540-5-17a-1773992631.zip` [`3bc420b3...9eb79`] | `CrashLogger.dll`, `.pdb` |

  **Wrong call, corrected:** I skipped the NVTF INI assuming defaults. NVTF refuses to run without it ("NVTF.ini not
  found. New Vegas Tick Fix cannot be used without it"), and that stopped the second boot (loader log ends at the NVTF
  preload; Crash Logger: no crash). **Fixed 2026-11-22:** "NVTF - INI" **1.06** (Nexus 66537, file
  `NVTF - INI-66537-1-06-1751295478.7z`, SHA-256 `7b1a4977...bd2a`) -> `Data\NVSE\Plugins\NVTF.ini`, preset unchanged
  (manifest `08 -> 09`: that one file). Note for soak tests: it ships `iReplaceTextureCreationLocks = 2`, which its own
  comment says "can (rarely) cause crashes"; first lever to try (set 1) if S-02 autopilot runs crash. The JIP settings INI stays skipped. The Stewie
  INI is from Dec 2025, older than Tweaks 10.05: keys added since run at their defaults.
- **GECK - New Vegas Edition** installed by the host from Steam Tools (`Geck.exe`, `GECKReadme.txt`, `GECKicon.ico`,
  `ssce5432.dll` in the game root; Steam's `Geck.exe` is 1.4.0.518, 12,949,504 B). **GECK Extender installed
  2026-11-22**, three Nexus 64888 files: plugin **0.53** (`ZeGaryHax.dll` + `.pdb`, archive `2ec2f9d8...d698`), exe
  **0.52** (`GECK.exe` 12,948,992 B, replaces Steam's `Geck.exe`; archive `6f6112bb...bdc9`), config **0.46**
  (`geckextender.ini`, `GeckExtender/NavMeshIgnore/config.ini`; archive `d442352a...6a33`). Steam's original exe is
  backed up in `.agent/out/s00-backup-geck/`. Manifest `06 -> 07`: 4 files added, `Geck.exe` changed, nothing else.
  Not opened yet.
- **Third boot 2026-11-22 (host, from Steam): main menu, clean quit. The stack loads.** `nvse.log`: every plugin
  "loaded correctly" at its pinned version: CrashLogger 517, JIP LN NVSE 5730, JohnnyGuitarNVSE 528, lStewieAl's
  Tweaks 1005, NVTF 1061, ShowOffNVSE 184, ZeGaryHax (GECK Extender) 0. `ShowOffNVSE.log`: "Loaded successfully
  (In-Game)". `CrashLogger.log`: header only (no crash). xNVSE registers `GetJIPLNVersion` / `GetNVSEVersionFull`
  (console checks for later).
- **GECK opened 2026-11-22 (host, Steam Tools, `FalloutNV.esm`), closed cleanly.** `EditorWarnings.log` starts
  "Geck Extender Base Address", D3D9 device created. `nvse_editor.log`: xNVSE editor 6.4.9; loaded correctly: JIP LN,
  JohnnyGuitar, Stewie Tweaks, ShowOff, ZeGaryHax (GECK Extender). CrashLogger and NVTF "reported as incompatible
  during query" in the editor: expected, they are game-only. GECK-side logs: `nvse_editor.log`, `EditorWarnings.log`,
  `logs/JohnnyGuitarNVSE.log` in the game root.
- **Broadcast save (baseline) 2026-11-26** (host): new game, out of Doc Mitchell's house into Goodsprings, saved, quit.
  `Save 2   Courier  Goodsprings  00 43 29.fos` (2,111,726 B, SHA-256 `bf6d38ae...ef24`) + xNVSE co-save `.nvse`
  (374 B, `445f7ddd...2e47`). Both **read-only**; copies in `.agent/out/s00-broadcast-save/`. The Vault cell doesn't
  exist yet: this is the boot save for S-01/S-02, replaced by the Vault save after S-07.
- **The game's user folder is `%USERPROFILE%\Documents\My Games\FalloutNV`** (since 2026-11-28). Until then Windows
  had Documents redirected to `%USERPROFILE%\OneDrive\Documents` and the game used that copy. The OneDrive app was
  uninstalled, and the host doesn't want OneDrive on this PC, so on 2026-11-28 Documents and Pictures were moved home
  (`tools/move-documents-home.ps1 -Do`, 12:09). The OneDrive Desktop folder (DaVinci Resolve's media root, cache
  and project backups, `Desktop\Davinci_Resolve Videos`) was merged into the real Desktop, newer copy winning, and
  Resolve's 4 settings files and 26 shortcuts were repointed. Every OneDrive file was then checked: identical or
  newer at home. `%USERPROFILE%\OneDrive` went to the **Recycle Bin** at 13:37. Backup:
  `.agent/out/onedrive-removal-20261128-133656` (the Resolve prefs, the shortcuts, the 10 replaced Desktop files,
  and the script). The game booted at 13:30 from the local folder.
  `Fallout.ini` is **read-only** (since 2026-11-22 here); tools leave it alone.
- **OneTweak for FNV 2.0.1.1** (Nexus 59266, 2015), 2026-11-28, for a borderless window on the second display.
  Archive `OneTweak for Fallout New Vegas-59266-.rar` (90,213 B, SHA-256 `8F7EBA2FD1553A34C06C993BF1757F5C594561C3DCFD12C1207032194DA4BDB2`).
  Manifest `12 -> 13`: exactly 2 files added, `Data\NVSE\plugins\OneTweak.dll` (204,288 B, `19146AA482CCAAA0...`)
  and `OneTweak.ini` (an 81-byte placeholder; filled on first run). `FalloutPrefs.ini` (OneDrive copy): `bFull Screen=0`,
  `iLocation X=1920`, `iLocation Y=0`. Script: `tools/fnv-install-onetweak.ps1` (backup `s00-backup-12-before-onetweak`).
  Undo: delete the two files, `bFull Screen=1`. Booted and confirmed borderless on 2026-11-28 (`now.md`).
- **Unfocused / Alt-Tab run-in-background INI tweak (2026-12-07, host OK):** backed up originals to
  `.agent/out/s00-backup-14-before-alttab-fix/` (manifests `14 -> 15`: only these 2 INI files changed):
  - `Data\NVSE\Plugins\nvse_stewie_tweaks.ini`: `bNoAltTabPause = 1` (was `0`), `bNoPipboyOnAltTab = 1` (was `0`),
    `bMuteSounds = 0` under `[No Alt-Tab Pause]` (was `1`, so audio keeps playing unfocused). SHA-256 `2814532A...379E24` (was `BBFE8503...775A16`).
  - `Data\NVSE\Plugins\OneTweak.ini`: `Background=2` (was `1`, normal priority when unfocused; `BorderlessWindow=true`
    and `Active=true` were already set). SHA-256 `A0B52052...E4A47` (was `52F49F93...5416D`).
  - Undo: copy both files back from `.agent/out/s00-backup-14-before-alttab-fix/`. **Proven live 2026-12-08:** game
    runs at 60.2 fps in `VAULT` while unfocused and chatting in Antigravity, with Tower MCP answering live (note:
    `tools/cam-shot.ps1` still needs `-AllowBackground` when capturing while another window has focus).
- **New Vegas Heap Replacer (NVHR) — TESTED & ROLLED BACK (2026-12-08, rejected in `dead-ends.md`):**
  Built `github.com/iranrmrf/Heap-Replacer` tagged `v4.1` (`ec85dc9`, `ref/Heap-Replacer`) as 32-bit x86 MSVC v143
  Release (`d3dx9_38.dll` + `Data\NVHR\nvhr_avx2.dll` + `d3dx9_38.tmp`). Booted cleanly via Steam (`hr.log` clean,
  60.1 fps), but crashed **2/2 soak runs** on the first `PlaceAtMe XMarkerHeading` at `0x004EFFEA` with the marker's X
  coordinate float overwritten into a live `NiNode` (`0xC74C0000 = -52224.0f`, `0xC75F4C65 = -57164.4f`). Rolled back
  via `tools/fnv-install-nvhr.ps1 -Undo` (`manifest-17-undo-nvhr` matches `manifest-15` on all binaries/INIs).
  Game is back on vanilla heaps (`xNVSE DefaultHeapInitialAllocMB = 500`, `FileHeapSizeMB = 64`).
- **Autosaves:** the in-game options turned off rest/wait/travel, but `bSaveOnInteriorExteriorSwitch=1` stayed on (it
  wrote an `autosave.fos.bak` at the first door). Set to 0 in `FalloutPrefs.ini` (only that line; original kept in
  `.agent/out/s00-broadcast-save/`). The stage moves the player between cells, so this one matters.
- Backup and manifests: `tools/fnv-manifest.ps1` (`.agent/out/manifest-*.csv`, `.agent/out/s00-backup-*`, git-ignored).
  Note: the game uses `%USERPROFILE%\Documents` (the OneDrive folder is gone since 2026-11-28; see above).

## Build side (installed 2026-11-26, for S-01)
- **Visual Studio 2022 Build Tools 17.14.45** (winget `Microsoft.VisualStudio.2022.BuildTools`, installer hash verified
  by winget), workload `VCTools` + recommended: `C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools`.
  **MSVC 14.44.35207** (v143) with x86 compiler, **CMake 3.31.6-msvc6** + Ninja (bundled), **Windows SDK 10.0.26100.0**.
  Smoke test: CMake + Ninja under `vcvars32.bat` built a DLL whose header reads `14C machine (x86)`. (vcvars prints a
  harmless "vswhere.exe is not recognized".) The old MSVC 14.36 entry in PATH is stale (folder gone).
- **Reference sources in `ref/`** (git-ignored, read-only): `ref/xNVSE` = xNVSE at tag **6.4.9** (shallow; plugin API in
  `nvse/`, template in `nvse_plugin_example/`); `ref/fnv_decomp` = `momusdigital/fnv_decomp` at **`2b07cb3`**, sparse:
  `include/` (2,052 headers), `build/units.json` (27 MB), README, LICENSE. (Git Bash rewrites `/include/`-style sparse
  patterns into Windows paths: use `MSYS_NO_PATHCONV=1`.)
- **Tower dev deps:** TypeScript **5.9.3** + @types/node (`tower/package-lock.json`); `tests/check.sh` now typechecks
  `src/` and `test/`.

## Broadcast save checklist
Player in the Vault cell at the focal marker, invisible, god mode, AI ignores the player, no tracked quest, no
companions, clean inventory, HUD off, time and weather set, autosaves off. Never overwritten during a show.
