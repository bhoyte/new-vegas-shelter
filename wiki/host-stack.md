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
- Backup and manifests: `tools/fnv-manifest.ps1` (`.agent/out/manifest-*.csv`, `.agent/out/s00-backup-*`, git-ignored).
  Note: Windows' Documents is redirected to OneDrive here; the game uses `%USERPROFILE%\Documents\My Games\FalloutNV`.

## Broadcast save checklist
Player in the Vault cell at the focal marker, invisible, god mode, AI ignores the player, no tracked quest, no
companions, clean inventory, HUD off, time and weather set, autosaves off. Never overwritten during a show.
