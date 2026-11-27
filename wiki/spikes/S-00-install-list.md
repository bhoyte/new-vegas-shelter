# S-00 Host stack: PASSED 2026-11-26 (game stack and build tools, see `host-stack.md`)

**Progress:** backup + manifest done (`01-before-xnvse`: 465 files, 9.9 GB; original exe hash matches). **#2 xNVSE
6.4.9 installed** (9 files added, nothing changed; pinned in `host-stack.md`). **#1 4GB Patcher 1.5 run** (exe now
large-address-aware; original kept as `FalloutNV_backup.exe`). **First boot from Steam OK:** main menu, clean quit, xNVSE 6.4.9 initialised (`nvse.log`, `nvse_steam_loader.log` in the game root). **Plugins 3-8 installed** (86 files into `Data`, nothing changed; versions in `host-stack.md`). GECK installed from Steam. GECK Extender installed (plugin 0.53, exe 0.52, config 0.46). **Second boot failed: NVTF needs `NVTF.ini`** (I had skipped it); NVTF INI 1.06 installed. **Boot check passed:** all 7 plugins loaded at their pinned versions, no crash. **GECK + Extender open `FalloutNV.esm` fine.** **Baseline broadcast save made** (read-only, hashed; `host-stack.md`). All autosaves off. Proven when "game boots to the broadcast save with the stack; versions pinned": met. Found on the way: the game's user folder is under OneDrive.

*(Original proposal below, kept as written.)* Nothing here is downloaded or installed yet, and the game folder is untouched (`Data/NVSE` doesn't exist). The host
OKs the list; then the host downloads the Nexus files (Nexus needs a login and refuses automated access: every Nexus
page returned 403 to my fetches), and a job (`.agent/queue/`) does the install with a backup and a hash manifest.

**Proven when** (roadmap): the game boots to the broadcast save with the stack; versions pinned.

## Facts checked today (read-only)
- Game: Steam 1.4.0.525, clean, all DLC; root has only vanilla files; `Data/` has only vanilla ESM/BSA (1 save in
  My Games). xNVSE supports Steam and GOG (README).
- Visual C++ 2015-2022 runtime **x86 v14.51 installed** (and x64): nothing to add for the plugins.
- System-wide mandatory ASLR is **not set**: the Viva New Vegas guide's "ASLR exception for FalloutNV.exe" step is
  not needed on this PC.
- **No C++ compiler:** the Visual Studio 2019/2022 folders are empty and the MSVC path in PATH is stale. No CMake.
  7-Zip and git are installed. S-01 (the `VaultStage` plugin) needs build tools (part C).

## A. Game stack (S-00 proper)
Install order top to bottom. "Seen" = the latest release on the official page on 2026-11-22; Nexus versions get
written down when the host downloads (the pages wouldn't load for me).

| # | Piece | Why we need it | Official source | Seen | Goes to | Who downloads |
| ---: | :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | **FNV 4GB Patcher** (Roy Batty) | Large-address-aware exe (2 GB -> 4 GB); the patched `FalloutNV.exe` loads xNVSE itself, so Steam launches work | [Nexus 62552](https://www.nexusmods.com/newvegas/mods/62552) | **1.5**, main file "4GB Patcher" (18 Apr 2021, 102 KB; not the Linux file, not the older "FNV 4GB Patch" 1.4) | game root; run `FNVpatch.exe` once | host |
| 2 | **xNVSE** | Plugin host for `VaultStage`; script commands | [GitHub xNVSE/NVSE releases](https://github.com/xNVSE/NVSE/releases) (mirror: [Nexus 67883](https://www.nexusmods.com/newvegas/mods/67883)) | **6.4.9**, `nvse_6_4_9.7z` | game root (never `Data/`, never a mod manager: README) | me, on OK |
| 3 | **JIP LN NVSE Plugin** (+ its settings INI) | Ladder rung 2: the big script-command library | [Nexus 58277](https://www.nexusmods.com/newvegas/mods/58277) (GitHub repo has no releases) | record at download | `Data/NVSE/Plugins` | host |
| 4 | **JohnnyGuitar NVSE** | Script commands (ladder rung 2) | [GitHub carxt/JohnnyGuitarNVSE releases](https://github.com/carxt/JohnnyGuitarNVSE/releases) (mirror: [Nexus 66927](https://www.nexusmods.com/newvegas/mods/66927)) | **5.28** (needs xNVSE 6.4.4+ since 5.21) | `Data/NVSE/Plugins` | me, on OK |
| 5 | **ShowOff xNVSE** (no ShowOff INI) | Script commands (ladder rung 2) | [GitHub Demorome/ShowOff-NVSE releases](https://github.com/Demorome/ShowOff-NVSE/releases) (mirror: [Nexus 72541](https://www.nexusmods.com/newvegas/mods/72541)) | **1.84** | `Data/NVSE/Plugins` | me, on OK |
| 6 | **lStewieAl's Tweaks and Engine Fixes** (+ "Stewie Tweaks - VNV INI") | Engine bug fixes and optional tweaks (in-game "Tweaks" menu + INIs) | [Nexus 66347](https://www.nexusmods.com/newvegas/mods/66347); INI: [GitHub ModdingLinked/Stewie-Tweaks-INIs](https://github.com/ModdingLinked/Stewie-Tweaks-INIs/releases/latest) | record at download | `Data/NVSE/Plugins` | host (INI: me) |
| 7 | **New Vegas Tick Fix (NVTF)** (+ NVTF INI, **required**: NVTF won't start without it) | Frame pacing, stutter; caps fps safely (~120 max) | [Nexus 66537](https://www.nexusmods.com/newvegas/mods/66537) | record at download | `Data/NVSE/Plugins` | host |
| 8 | **Yvile's Crash Logger** | Crash evidence (raw crash data to a log) | [Nexus 82540](https://www.nexusmods.com/newvegas/mods/82540) | record at download | `Data/NVSE/Plugins` | host |
| 9 | **GECK - New Vegas Edition** | Building `VaultShelter.esp` and the Vault cell | Steam library > Tools > "GECK - New Vegas Edition" | Steam's | game root (same folder as the game) | host (Steam client) |
| 10 | **GECK Extender** | GECK bug fixes and extensions (its page: "extends GECK functionality") | [Nexus 64888](https://www.nexusmods.com/newvegas/mods/64888) | record at download | game root (patched GECK exe) + its NVSE plugin | host |

Sources for the install steps: the [xNVSE README](https://github.com/xNVSE/NVSE) and the current Viva New Vegas guide,
now at [vivanewvegas.moddinglinked.com](https://vivanewvegas.moddinglinked.com/utilities.html) (the old
vivanewvegas.github.io address is gone).

### Changes from the earlier plan
- **Crash logger** is Yvile's Crash Logger (Nexus 82540), the one the current guide uses.
- **Manual install, no mod manager.** The Viva guide uses Mod Organizer 2 for plugins, but MO2's virtual file system
  redirects files the game writes into its own "overwrite" folder. Our stage bridge is files the game and Tower both
  write in `Data/NVSE/Plugins/VaultStage/`; Tower runs outside MO2 and wouldn't see them. Manual install also makes
  pinning simple: one hash manifest of the game folder. (xNVSE must be manual anyway.)
- Not installing: lStewieAl's Engine Optimizations, the unofficial patches (YUP, UPNVSE), Improved Console, ENB or
  graphics mods. Each changes the game or its records; add one only when a spike shows a need. The guide warns against
  changing INI settings it doesn't list.

## B. Install procedure (one job after the OK, each step verified before the next)
1. **Backup + manifest (read-only for the game):** SHA-256 of every file in the game root and `Data/`; copy
   `Documents\My Games\FalloutNV\*.ini` and the save to `.agent\out\s00-backup\`.
2. **4GB patch:** put `FNVpatch.exe` in the root, run it, expect "FalloutNV.exe patched!" and a
   `FalloutNV_backup.exe`. Check the exe's PE header now has the large-address-aware flag (the inventory tool reads it).
3. **xNVSE 6.4.9:** extract `nvse_6_4_9.7z` with 7-Zip into the root. Antivirus may quarantine `nvse_loader.exe` or
   `nvse_steam_loader.dll` (release notes): check both exist afterwards.
4. **First boot (host):** launch from Steam. Verify xNVSE loaded (xNVSE writes `nvse.log` in the game folder; confirm
   at install, I haven't seen this version's log). Quit from the main menu.
5. **Plugins 3-8** into `Data\NVSE\Plugins\` with their INIs (JIP settings INI, Stewie VNV INI, NVTF INI). INIs left at
   the guide's presets. Boot again; every plugin listed as loaded in `nvse.log`; Stewie's "Tweaks" entry in the main
   menu; no crash log.
6. **GECK** from Steam Tools, then GECK Extender per its Nexus page (it replaces the GECK exe; launch method to confirm
   on the page). Open `FalloutNV.esm` once, close.
7. **Pin:** write versions + hashes into `wiki/host-stack.md`; manifest after = manifest before + exactly the new files
   + the patched exe.
8. **Broadcast save (host):** a clean save at a quiet vanilla exterior for S-01/S-02 (the Vault cell doesn't exist
   yet). Checklist in `host-stack.md`. Turn autosaves off.

Note: Steam's **"Verify integrity of game files"** would restore the unpatched exe (it undoes the 4GB patch), and never
update the stack in a show week.

## C. Build side (needed for S-01, can be done now or then)
| Piece | Why | Official source | Size | Who |
| :--- | :--- | :--- | :--- | :--- |
| Visual Studio 2022 **Build Tools**: workload "Desktop development with C++" (MSVC v143 with x86 targets, Windows 11 SDK, C++ CMake tools) | Compile `VaultStage.dll` (32-bit) | [visualstudio.microsoft.com/visual-cpp-build-tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) or `winget install Microsoft.VisualStudio.2022.BuildTools` | several GB | host runs the installer (or me via winget, on OK) |
| xNVSE source (shallow clone, plugin SDK headers) | Plugin API for `VaultStage` | [github.com/xNVSE/NVSE](https://github.com/xNVSE/NVSE) at tag 6.4.9 | small | me, on OK |
| `fnv_decomp` sparse clone (`include/`, `build/units.json`) | Addresses and layouts to cite (AGENTS.md rule 4) | [github.com/momusdigital/fnv_decomp](https://github.com/momusdigital/fnv_decomp) | small | me, on OK |
| TypeScript + @types/node (`npm install` in `tower/`, dev only) | Typecheck in `tests/check.sh` | npm | small | me, on OK (still pending) |

## Open
- Nexus versions for 1, 3, 6, 7, 8, 10: write them down at download.
- GECK Extender's launch method and whether the GECK also needs its own 4 GB patch: read its Nexus page at download.
- ~~xNVSE's log location~~: confirmed, `nvse.log` and `nvse_steam_loader.log` in the game root.
