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
| FNV 4GB Patcher | Large-address-aware exe; loads xNVSE | | Keeps a `FalloutNV_backup.exe` |
| xNVSE | Plugin host for `VaultStage` | | |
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

## Broadcast save checklist
Player in the Vault cell at the focal marker, invisible, god mode, AI ignores the player, no tracked quest, no
companions, clean inventory, HUD off, time and weather set, autosaves off. Never overwritten during a show.
