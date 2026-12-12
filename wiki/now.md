# Now (`new-vegas-shelter`)

## 2026-11-22 (evening): git, T-01 passed, T-02 built and simulated
- Git repo initialised and committed locally (pushed later: see 2026-11-27).
- **T-01 passed** ([`spikes/T-01-tower-copy.md`](spikes/T-01-tower-copy.md)): Tower in `tower/` on port 7078, copied
  from cp2077-live and stripped of CP2077 rounds/catalog/program/camera/bench. Chat (Twitch EventSub, YouTube, mock
  Twitch), OBS card, job runner, supervisor, stage link (v3 files; missing plugin folder = "not installed", nothing
  written to the game). `node:sqlite` confirmed on Node 24.22.2. `bash tests/check.sh` passes; **typecheck skipped**
  until the host OKs `npm install` (TypeScript + @types/node, dev only) in `tower/`.
- Fixed a YouTube sign-in race in our copy; **the same bug makes cp2077-live's own YouTube test fail today**
  (not touched there; 4-line fix in `tower/src/youtube.ts`, `finishing`).
- **T-02 built** ([`spikes/T-02-vault-sim.md`](spikes/T-02-vault-sim.md)): `vault.ts` (SQLite), `desk.ts`, `sim.ts`,
  14 unit tests. Simulation at 200 viewers: tiers never mixed, VR exact, only present viewers drafted, bot under its
  cap: all pass. "Every present viewer drafted" fails (50%) and can't pass as written.

## Host decisions 2026-11-22
- **Fresh-first (4 h) and max-skip (5) are now the defaults** (`RULES` in `tower/src/vault.ts`; vault-rep.md
  section 4 updated). Reruns: 78% of enlisted viewers drafted at 200 viewers (was 50%), 98% at 50.
- **Tier step stays 250.** At 200+ viewers candidates will mostly top out around T3 in a campaign; at 50 viewers
  they reach T5. Revisit with real audience numbers.
- Found right after: across streams, returning regulars (last played days ago) go ahead of today's newcomers.
  **Measured the fix ("session wait") and the host turned it on (2 h gap):** at 200 viewers, streams 2+, newcomers drafted 44% -> 78%, returning
  72% -> 68%, present 60+ min without a seat 4.1 -> 0.2 per stream; no effect at 50 viewers
  ([`spikes/T-02`](spikes/T-02-vault-sim.md), finding 7).

- **T-02 pass condition is now "nobody present and waiting 30+ min is left without a seat".** Passes for one stream
  at 50 and 100 viewers; misses at 200 (longest 34 min) and in 12-stream campaigns at both 50 and 200 viewers.
  Traced: the opening rush (returning viewers all want a seat in the first minutes) and lurkers in small tiers.
  Not bugs. More seats halve the campaign misses; a tier running with 1 viewer makes them worse (rejected).

- **T-02 closed (passed at launch scale)** by the host: one stream at <=100 viewers meets every condition. The
  30-min number at 200 viewers / in campaigns is tracked, with the opening-rush levers untested
  ([`spikes/T-02`](spikes/T-02-vault-sim.md)).

- **S-00 install list drafted** ([`spikes/S-00-install-list.md`](spikes/S-00-install-list.md)): 10 pieces for the
  game, 4 for the build side, sources checked on official pages; nothing downloaded or installed. Found: no C++
  compiler on this PC (Visual Studio folders empty, stale PATH entry); VC++ x86 runtime present; mandatory ASLR off.

- **S-00 started:** game folder backed up and hashed (`tools/fnv-manifest.ps1`); **xNVSE 6.4.9 installed** in the
  game root (exactly 9 files added). **4GB Patcher 1.5 run** (exe large-address-aware, original kept). **First boot from Steam OK**: xNVSE 6.4.9
  initialised (logs in the game root). **Plugins installed** (JIP LN 57.30, JohnnyGuitar 5.28, ShowOff 1.84,
  Stewie Tweaks 10.05 + VNV INI, NVTF 10.61, Crash Logger 5.17a); GECK from Steam + GECK Extender. **Second boot
  stopped: NVTF requires `NVTF.ini`** (I'd wrongly skipped it as optional). INI 1.06 now installed. **Third boot: all 7 plugins
  loaded correctly at their pinned versions, no crash.** GECK + Extender open `FalloutNV.esm`
  fine. **Baseline broadcast save made 2026-11-26** (Goodsprings, read-only, hashed); all autosaves off (the
  door-switch one had stayed on). **S-00 passed.** Found: the game's user folder is under OneDrive.

## 2026-11-26: S-01 passed (VaultStage plugin)
- `stage/vaultstage/`: xNVSE plugin, xNVSE API only (no offsets). Ping in game max 48 ms (S-01 < 200), restart
  re-handshakes, kill -> stage lost 3.01 s after the last heartbeat (2-3 s after the kill). 54 native tests.
- Found: the game's main loop stops during loading screens (4.5 s on a save load), which made Tower declare the
  stage lost mid-load. Fixed with an IO-thread keepalive (`stalled_ms`); a hang shows as `stage.stalled` after 20 s.
- Real OBS card seen: kill -> card up 3.07 s after the last heartbeat (2.07-3.07 s after the kill): worst case on the
  3 s line; **host keeps 1 Hz / 3 s.** Tower's control window has an OBS form again (it had been dropped).

## 2026-11-26: S-02 started; S-02a proven (script commands)
- Plan: [`spikes/S-02-squad-fight.md`](spikes/S-02-squad-fight.md), six sub-steps. **S-02a done:** VaultStage 0.2.0
  `script.run` / `script.eval` (xNVSE console + script interfaces, rung 2). In game 7/7: `eval player` = 0x14 (form
  offset proven), run + eval close the loop, eval ~9 us. Found: the console path acks unknown commands as ok.
- **First fight on screen** (Goodsprings): 8 NCR troopers vs 6 Powder Gangers spawned from leveled lists with
  `script.eval PlaceAtMe`; NCR won 8-0. `(BuildRef 255 id)` addresses spawned refs in expressions; JIP `GetKiller`
  named 2 of 6 killers. `tools/esm-census.py` reads IDs from the ESM.
- Host direction: fewer failure-state detours, more on-screen progress.
- **Overhead telephoto camera works** (vanilla console: move up/back, pitch down, `fov 30`, `tfc`): fighters readable
  from ~1700 up. Tower has **Overhead** and **Leap back to the player** (control window, `POST /api/cam`); defaults now
  2200 up / 55 deg, no fall, HUD hidden. The game won't render in the background (one hard freeze): frames come from
  the host's Print Screen until a second monitor arrives.
- **Crash on the 8 vs 8 attempt:** deleting the last fight's actors and spawning new ones right away reused a freed
  ref ID and the game crashed in cell processing (VaultStage not on the stack). One observation, not a conclusion.

## 2026-11-27: test bench, one thing at a time
- Git: pushed 2026-11-27 to `github.com/bhoyte/new-vegas-shelter` (**public**), branch `main` (renamed from
  `master`). Before the first push every commit's email was rewritten to the GitHub noreply address, which is now
  this repo's `user.email`. Runtime data with tokens and the OBS password stays out (`tower/data/` is ignored); the
  history was scanned for secrets (only two fake test passwords in `tower/test/obs.test.ts`). `.gitattributes`
  keeps LF in the repo; `.cmd`/`.bat`/`.ps1` check out CRLF.
- Host direction: build a test bench like cp2077-live's and add one feature at a time; spawning set aside for now.
  The wiki records what happened and what we learned; it is not a rulebook. Mission flow (and with it how NPCs get
  placed or reset) isn't designed yet, so nothing here decides it.
- First feature: one camera toggle, iso overhead <-> first person, as a Tower button and an in-game hotkey.
  Built: Tower `POST /api/cam {cmd: toggle}` + one button in the control window; VaultStage 0.3.0 watches the hotkey
  (default **F10**, Tower sends `input.watch` on every handshake) and reports `input.key`. Iso = the overhead from
  2026-11-26 (2200 up, 55 deg, fov 30, tfc, HUD hidden).
- First try: the camera went up and **the player died** (body lay south of the truck), then the game hung (killed in
  Task Manager). Likely the landing after the brief lift counted as a 2200-unit fall (unproven). Host's ask: the body
  disappears in iso. Now iso also sets `fJumpFallHeightMin` out of reach and `SetActorAlpha 0`; the way back restores
  both and heals limbs. Tower resets its camera state when the game comes back with a new session.
- **F10 works (2026-11-27):** iso overhead over Goodsprings main street (General Store / Prospector), no body in
  frame, back to first person on the next press. Open questions from the host: rooftop cutaway with interiors
  visible; what iso does across a cell change; where F10 returns you if the cell changed (today: it would SetPos to
  the old cell's coordinates, which is wrong in a new cell).
- **F10 inside the Prospector saloon:** the exterior shot (2200 up) ended with the camera inches from a rug. I first
  read that as an upper floor; **wrong**: the host says the saloon is single-storey and Goodsprings has no two-storey
  buildings. What the rug was isn't known. Added an interior shot: `player.IsInInterior` (evaluates to 1 in the
  saloon) picks feet +120, 75 deg down, fov 70; outside stays 2200 / 55 / 30.
- **Interior shot seen in the saloon (in front of the bar):** it works, looking steeply down on the bar top and the
  stools, but close. Host asked whether ceiling height can be detected per room. **Yes:** JIP 57.30's
  `GetP2PRayCastRange x1 y1 z1 x2 y2 z2` (a ray between two points; returns the distance from the hit to point 2, 0 if
  nothing in the way) found the saloon ceiling 254 units above the feet at that spot, and the floor 3.5 below (same
  hit from z+10 and z+140). **Now wired into F10 (untried in game):** inside, a ray up over the player and one over
  the camera spot; the lower ceiling minus 120 (eye height above the feet, an estimate) minus a 20 gap is the lift.
  The saloon spot would give feet +114. Tower's feed line for the switch shows the ceiling it found. Couldn't
  measure the eye height: with the game in the background `SetAngle X` didn't register, so the reticle ray read the
  same either way.
- **Host's own viewpoint in the saloon (free camera flown by hand, screenshot 2026-11-27):** above the roof, looking
  down at an angle into the bar room. The ceiling and the walls facing away aren't drawn from above, so the room
  reads as a cutaway with nothing extra. Measured: camera at (-736.9, -484.4, 4069.0) = **611 above the feet, 356
  above the ceiling** (ceiling at 3713), **493 back** from the player (bearing 245 from the player), **pitch 41.8 deg
  down**, heading 65.7, **fov 70**.
- **That view is now the interior F10 shot (untried in game):** ray up for the ceiling, camera ceiling +356 (611
  above the feet if no ceiling is found), back 0.81 x its height, 42 deg, fov 70. The lift uses the measured 118
  first-person eye height.
- **Camera marks (host's ask):** set the camera by hand until it looks right, then press **F11** in the game (or
  "Mark this view" in Tower). Tower measures camera position, pitch, heading, fov, the cell, the player, the
  ceiling, and the camera's height above the feet and the ceiling, and keeps the last 30 in `tower/data/cam-marks.json`
  (scratch, not a database). Mark what works into the wiki here as we go. First mark through the API (first person):
  118 above the feet, ceiling 251 at that spot.
- **First in-game try:** F10 inside worked (host's screenshot: saloon from above the roof, bar and pool room in
  view). F11 worked too (two marks recorded), but the host saw nothing happen: the mark showed only in Tower, and
  Tower's page was dead (a literal newline in the new marks line broke its script, so neither the button nor any
  panel updated). Fixed the page; `tests/check.sh` now parses the page scripts; a mark now plays `UIMenuOK` in game.
  Host's two marks (free camera adjusted after F10): 667 above the feet / 411 above the ceiling, 180 back, pitch
  50.2, fov 70; and 648 / 393, 251 back, pitch 39, fov 70.
- **Two more interiors, host: "this is great"** (free camera set by hand after F10, marked with F11; fov 70 both):
  - Doc Mitchell's House (`GSDocMitchellHouse`): 760 above the feet / 506 above the ceiling, 664 back, pitch 38.8.
    Shows the whole house as a cutaway: living room with the player, hallway, bedrooms.
  - Goodsprings General Store (`GSGeneralStore`): 504 / 249, 299 back, pitch 49.7. One room, the counter and the
    shopkeeper in view.
  - Ceilings in all three buildings sit 251-256 above the feet. The good views ranged 249-506 above the ceiling and
    pitch 39-50, the higher ones for the bigger buildings. Observed: the camera's heading never followed the
    player's (Doc Mitchell's: camera 124, player 275): the room decides which way looks right.
- **Marks are kept now (host's call), with a screenshot:** F11 presses Print Screen for the host (only when the game
  is the front window; `tools/cam-shot.ps1`), converts the new `ScreenShotN.png` to JPEG (~230 KB) and appends the
  mark to `raw/camera-marks/marks.jsonl`. Today's four F11 marks filed there with the host's own screenshots. Views
  that work: [`camera.md`](camera.md). **Tried in game: it works** (Goodsprings Home, `GSHouseInterior04`: the game
  took Tower's Print Screen; mark 792 above the feet / 602 above a 190 ceiling, 456 back, pitch 47.6). Host: that
  view works, and it's the first **wide shot** by the host's guideline (corner to corner, oriented to show the most
  rooms; [`camera.md`](camera.md)).
- Tower's control window is down to Camera, Stage, Alerts, Feed (host: capability now, broadcast later; the broadcast
  API is still there).
- **Next topic (host): context and understanding.** What NPCs perceive: navmesh (walkable floor; a fence is missing
  floor if it was cut), cover bits on navmesh edges, detection of other actors (sight, light, sound), and the furniture
  or markers their packages point at. No idea of objects as things. Host wants an agent-friendly show.
- **SkyrimNet read (2026-11-27)** as a model to borrow from (github.com/FatelessAI/SkyrimNet-GamePlugin, Nexus
  198346). Skyrim-only SKSE DLL, **not open source**: the licence bars redistribution, reverse engineering, and using
  its prompts with other software; only `SkyrimNetApi.psc` (Papyrus, which FNV doesn't have) is MIT. So ideas only,
  no code or prompts. Ideas that fit us: an MCP server for AI tools (they have one on port 8889: query game data, run
  console commands, render a prompt with live context); "decorators" (small named readers of live state that
  templates call); perception as "who could plausibly see or hear" (radius, same floor), not scenery; scenery from
  screenshots described by a vision model, with descriptions lockable by a human.
- **Host, same day: there are no settled decisions.** I'd set SkyrimNet's live dialogue and voices aside as against
  "settled" rules; the host corrected that. The test is the viewer's "why should I come back next week?"
  (cp2077-live's Cyberpsycho matches looked good but gave no investment). Immersion and ownership matter most. Goal:
  NPCs as close to SkyrimNet's as we can get. On the table: live generation, ElevenLabs voices, a Vault Radio DJ
  (shout-out when someone enlists), censored lore-accurate text from chatter's comments. ADR-002, AGENTS.md,
  HANDOFF, missions.md and dialogue.md reworded to match.
- **Tower's MCP tools built** ([`tools.md`](tools.md)): `POST /mcp` on Tower, 21 tools (game, camera, Vault, feed),
  registered for Claude Code in `.mcp.json`. **Tried on the running game:** `game_refs_near` sees the fence the host
  asked about: burnt picket fence pieces by editor ID (`NVFencePickBurntMid01` ...), the gate (a door), raking idle
  markers, settlers (one disabled). Editor IDs are kept for base objects; statics say `<no name>`
  ([`engine-facts.md`](engine-facts.md)). So Tower can know "a fence, here"; what NPCs know about it is still the
  navmesh question.
- **Host's idea, not built: a companion site for subscribers** (their dweller, a voice, a look, a diary they read and
  write; lead with value, member benefits later). The tools are plain functions with a scope (`host` / `member`) so
  the site can use the member ones with the viewer bound to the call.
- **Game on a second display (Insignia TV, DISPLAY5, right of the Samsung main) gets no input.** The game runs
  full screen there through a `D3DProxyWindow` (FalloutNV's, covering 1920,0 to 3072,864). Its real window, the one
  that must have focus for mouse, keyboard and controller, sits as a 39-pixel strip below the main screen (-3,1083 to
  1923,1122). Clicking the picture on the TV doesn't focus the game; Alt+Tab to "Fallout: New Vegas" should. My first
  read (Windows squashed the window) was wrong: `.agent/done/001-fnv-window-back.ps1` moved the real window to 0,0
  and it went straight back to the strip. That strip is how a D3D9 full-screen game on another monitor looks. The TV's
  desktop was 1152x864 at **30 Hz**; the host also saw a lag scrolling text on the main screen (cause not shown;
  the 30 Hz display is the first suspect). Whatever the setup, FNV only reads input while it has focus.
  Second suspect for the scroll lag: Stewie's Tweaks `bPreventInactiveWindowScrolling = 1` ("prevent scroll-wheel
  affecting windows outside NV"; how it works isn't documented). Test: is the lag there with the game closed?
  Borderless windowed would fix the focus problem, but no installed plugin offers it (checked NVTF.ini, Stewie's,
  JohnnyGuitar.ini on 2026-11-28); it needs OneTweak or a borderless utility (host's OK to install). NVTF's
  `bUseFlipModel` would help a windowed game's latency.
  **Looked up 2026-11-28:** OneTweak for FNV (Nexus 59266, 2.0.1.1, 88 KB, 2015, 680k downloads; borderless window,
  double cursor fix, process priority; needs the game set to windowed). AltTabFix (Nexus 97897) is hidden on Nexus
  right now. ModdingLinked's guide: windowed D3D9 is always vsynced with extra latency unless NVTF
  `bUseFlipModel=1`; keep that as a separate step. Staged, not run: `tools/fnv-install-onetweak.ps1` (backup and
  manifests 12/13, copies the DLL, sets `bFull Screen=0` and `iLocation` to the second display in both Documents
  copies; the game reads the OneDrive one, saved 2026-11-28). The host downloads the archive from Nexus first.
  **Installed 2026-11-28** (details in `host-stack.md`): the first run stopped at the read-only `Fallout.ini`; the DLL
  and the `FalloutPrefs.ini` changes had already gone in, and I took the after manifest by hand (only the 2 OneTweak
  files changed). The script now skips read-only files. The second display is now a different Samsung (`SAM7016`,
  4K) at **3840x2160, 30 Hz, 300% scaling** (Windows reported it as 1280x720 to the script); the game draws
  1920x1080, so it should be set to 1920x1080 at 60 Hz, 100%.
  **First boot with OneTweak (host, 2026-11-28 11:53):** `nvse.log` "OneTweak.dll ... loaded correctly"; the window
  is borderless (style 0x14000000, no caption) and focused. The host had made the Samsung the main display
  (DISPLAY2 at 0,0; the other screen now sits left at -1920), and OneTweak put the window at 0,0 covering it
  (1280x720 in scaled units = the whole 4K screen at 300%). OneTweak.ini (written on first run) has its own
  `WindowPosX/Y=0` and autodetected size, so it decides the place, not `iLocation`. Its defaults: `Active=true` in
  background, priority above normal when focused, below normal when not. Whether the picture is sharp at 300% isn't
  checked; 1920x1080 at 100% avoids the question.
- **OneDrive folder removed (2026-11-28, 13:37; it's in the Recycle Bin).** Documents and Pictures were moved by the
  script below (host ran `-Do` at 12:09). Then a scratch job merged `OneDrive\Desktop` (DaVinci Resolve's media,
  cache and project backups) into the real Desktop and repointed Resolve's settings and 26 shortcuts. It checked
  every file (identical, or newer at home) and recycled the folder. Details and backup are in `host-stack.md`.
  Found along the way:
  - **Steam had the old path:** it was started before the move and wrote `steam_autocloud.vdf` into the OneDrive copy
    at 13:30. Restart Steam (or sign out) so its Steam Cloud syncs the local saves folder.
  - **My Games was safe:** the local copy had more Fallout 4 and Oblivion files than OneDrive had.
  - **A script bug:** a PowerShell function returning `, @(...)` hands `foreach` one array, not its items. Assign
    it to a variable first.
- **Moving Documents and Pictures out of the OneDrive folder (done, see above).** `tools/move-documents-home.ps1`
  (look only by default; `-Do` backs up both registry keys and the 2 files it replaces, copies with robocopy `/XO`,
  checks every file by hash, then repoints `Personal`/`My Pictures` and their known-folder GUIDs; `-Undo` restores
  the registry). Look-only run: Documents 71 files 687 MB (only clashes: the old local `FalloutPrefs.ini` and
  `RendererInfo.txt`, both older), Pictures 12 files 33 MB. Needs the game closed, then a sign-out. A
  `{754AC886-...}` value points at `Desktop\Desktop`: left alone (not part of this).
- **Lesson: Tower's job runner runs a file the moment it lands in `.agent/queue/`** (it ran that script before I
  parse-checked it). Write and check jobs elsewhere, then copy them in.

## 2026-11-28: NPC perception, first pass (script commands only)
- Host picked the topic, "best in class"; membership rules set aside for now.
- Surveyed vanilla, xNVSE, JIP LN, JohnnyGuitar and ShowOff (sources on GitHub; GitHub `main`/`dev` can be newer
  than our pinned builds, so each command was checked by compiling it in game), plus the decomp headers. The GECK
  wiki sits behind a bot check and couldn't be read.
- **Proven in game** ([`perception.md`](perception.md)):
  - Only fully processed actors perceive, 10 of them out to 6500.
  - Line of sight isn't detection: two bighorners had it and hadn't noticed.
  - Detection values move every few seconds (the settler went -17 -> 42 -> -13).
  - Procedures follow JIP's numbering (7 wander, 46 use idle marker, 17 done).
  - Package editor IDs read cleanly.
  - `GetPointInNavMesh` gives the nearest walkable point.
- **Built:** `tower/src/perception.ts` and three tools: `npc_perception`, `npc_scene`, `nav_nearest`. `game_ref` now
  names packages and procedures. `tower/test/perception.test.ts` uses a fake game shaped like today's Goodsprings.
  All checks pass, and all three tools were tried on the running game.
- **Out of reach for script commands** (next rung, VaultStage):
  - where an NPC believes a target is, and when (`DetectionData`);
  - hearing (detection events);
  - navmesh cover bits;
  - a path query that doesn't move the actor.

- **VaultStage 0.4.0 built (host: "Yes, build it"): `npc.detection`** reads an actor's detection records from its
  HighProcess: level, value, line of sight, where it believes the other actor is, and a timestamp. Offsets are cited
  twice and every read is guarded ([`perception.md`](perception.md)). Tower's `npc_perception` shows them as "What
  it believes", or says "needs VaultStage 0.4.0" with the old plugin (seen live). 67 + 11 native tests, all checks
  pass. **Not installed yet:** the game was running.

## 2026-11-29: detection records proven in game
- The host installed VaultStage 0.4.0 and relaunched. Tower wasn't running after the restart, so I started
  `START-TOWER.cmd` minimized.
- **`npc.detection` works.** The record value equaled script `GetDetectionValue` in 6 of 6 pairs. A seen target is
  placed exactly. A lost one keeps its last fix and drifts (237 → 309 off; the settler placed Victor 5441 off).
  The stamp is real-time seconds at the last fix, zero point unknown. No exceptions.
- Tower now shows never-placed records as a count, sorts seen first, and gives `staleBy` (how much older a fix is
  than the actor's newest). Details in [`perception.md`](perception.md).
- Open: the clock's zero point; levels 1 and 2 never seen yet; record `inLOS` vs script `GetLOS` disagree for
  ravens; an NPC seeing the player wasn't tested: the host stood in plain view, but no NPC was close enough to notice (the game's word for that is "hidden"; Tower now says "unnoticed").

## 2026-11-29: the Goodsprings tour (host walked, Tower logged)
- `tools/tour-logger.mjs` polled Tower every 3-5 s for 6.5 minutes:
  - the porch;
  - the general store (talked to Chet);
  - outside (talked to Easy Pete);
  - the Pip-Boy (equipped a Weathered 10mm Pistol);
  - the schoolhouse (fought giant mantis nymphs);
  - back out.
  - The log is in `.agent/out/tour-20261129/`; the write-up is in [`perception.md`](perception.md).
- **Proven:** an NPC that sees the player places them exactly. Chet at 119 and Easy Pete at 90 had the player 0 off
  while talking. Walking away, Pete's fix fell behind (82, then 198 off), and he lost the player at 2453 with his
  last fix 680 off.
- **Corrected:** records of the player keep the engine level at 0 even while detected and in sight. Tower now labels
  from the value (`detects` / `lost`) and keeps the raw `engineLevel`.
- **Corrected:** an actor in another cell is 3.4e38 away (FLT_MAX); Tower says "elsewhere".
- **Broken: every screenshot failed** ("no new screenshot within 6000 ms"): the game was in front, but no
  `ScreenShotN.png` was written. The last one that worked was 2026-11-27; OneTweak went in on 2026-11-28 (suspect, not
  proven). OBS wasn't running, so its screenshot route wasn't tried.
- **Fixed (host: "Yes, fix them"):** `tools/cam-shot.ps1` now copies the game window's pixels from the screen. The
  window is borderless, 3840x2160 at 0,0; the process is made DPI aware first. It writes a 1920-wide JPEG in about 0.4 s,
  with no key press and no PNG in the game folder. It still refuses unless the game is in front.
  - Tested on the pause menu with `-AllowBackground`, then during play (18:29): 3 of 3 clean 1920x1080 frames with
    the HUD, about 0.8 s per `game_screenshot` round trip.
  - `-PrintScreen` keeps the old way. Why the key stopped working isn't known.
  - It's used by F11 marks, `game_screenshot` and the tour logger.

## 2026-11-29: events spike, what was said (host: "Events spike first")
- **VaultStage 0.5.0 built, not installed yet.** It listens to JohnnyGuitar's plugin messages and sends
  `npc.said` (text, emotion, speaker), `world.subtitle`, `actor.dying` and `actor.process`. It uses no offsets and no
  hooks of our own ([`perception.md`](perception.md), events spike). Protocol tests: 80 passed.
- Tower: `world-events.ts` and the `world_events` tool. Tower was restarted through `/api/ops/restart`; the tool
  answers "nothing yet".
- **Host, to prove it:**
  1. Quit the game.
  2. Run `tools\install-vaultstage.ps1`.
  3. Start the game and load the save.
  4. Talk to Chet or Easy Pete.
- 20:28: the host installed it. `vaultstage.log`: "JohnnyGuitar world events: listening".
- **Proven 20:41:** talking to Easy Pete, every line came through word for word, with the speaker named
  (`world_events`). Tower now reloads its world log on start, and a restart kept every line. The player's chosen topic
  isn't captured yet.
- **Tower windows piling up, and a red supervisor window (host):**
  - Two supervisors had run since 14:58, one started by me and one by the host 4 s later. The second couldn't get
    port 7078, went into safe mode every few minutes, and both job runners wrote `runner.json` at once ("Stream was
    not readable"). I stopped the second.
  - Fixes:
    - `tower-supervisor.ps1` holds a named mutex; a second copy says so and closes.
    - `agent-runner.ps1` writes `runner.json` best effort.
    - Tower waits 10 s after the game connects before opening its window. Right after a restart it used to open one
      before the existing window had reconnected, so every restart left another window.
  - The running supervisor still runs the old script until it's next started.

## 2026-12-01: reorientation proposed (phone session, no game work)
- Discussed hooks for the people who only watch. Host: stop making everyone a dweller. **Chat is the siege; the
  good guys are NPCs** defending a place (a caravan, an NCR detachment in Khan territory, scavengers in a RobCo
  facility), same format every time. Everyone gets caps to fund waves, subscribers get more, members are protagonists
  with the companion site and persistent memory.
- Laid out as [`ADR-005`](decisions/ADR-005-siege-format.md) (PROPOSED). Main points: lulls between waves are the
  input windows (latency solved); caps pool into on-screen pots, max ~25% per viewer; a director budget per wave with
  overflow into the last stand; free viewers own named villains that come back, members own the heroes, and a
  villain that downs a hero becomes its nemesis.
- Found: today caps are one Vault-wide number (`meta` in `tower/src/vault.ts`), and nobody spends them
  (`vault-rep.md` section 5). A caps ledger per viewer is new work.
- Found: xNVSE `SetName` names a base form, so named threats need their own base forms unless a per-ref name command
  exists. Unchecked.
- **Host's answers, same day (folded into ADR-005):** three levels. Everyone 1x caps, attack only. Followers (YouTube
  subscribe, Twitch follow) 2x and can aid defenders. Paying monthly (Twitch sub / YouTube membership, never on the
  website; rolls out once eligible) 3x, protagonists, companion site, `jev`-censored voiced lines, memory. Nobody aids
  their own protagonist. Caps expire every stream. Vault Rep goes (protagonists get veterancy); the Vault is an
  occasional siege location. A downed protagonist is taken: sits out the next stream, back with a scar, a nemesis,
  one step of veterancy lost; optional hardcore retirement. Rescue pot set aside as premature.
- **Checked: YouTube shows a channel only its public subscribers** (API `mySubscribers` and Studio alike), and
  subscriptions are private by default. Sources:
  [subscriptions.list](https://developers.google.com/youtube/v3/docs/subscriptions/list),
  [Check your recent subscribers](https://support.google.com/youtube/answer/7280745). A viewer signing in once and
  asking about their own subscription works whatever their setting. Host to pick (ADR-005, Open).
- **Then the follower level was dropped (host):** too much friction (the sign-in check needs Google's app review, a
  public page and rechecks). Now two levels: everyone (1x, attack and aid) and paying members (3x, protagonists and
  everything else). Protagonists still can't aid themselves. Members are flagged in chat on both platforms with no
  extra step.
- **ADR-005 accepted (host), pages rewritten:** new [`sieges.md`](sieges.md) and [`audience.md`](audience.md);
  `vault-rep.md`, `missions.md`, `vault-rooms.md` are stubs now (old text at commit `da6f166`); glossary and roadmap
  rewritten (S-10 Siege 0 to S-13 templates for launch, S-14 to S-16 protagonists after eligibility); ADR-001
  superseded; ADR-002/003, AGENTS.md rule 6, README and HANDOFF note the change.
- **The code still runs the Vault design:** `tower/src/vault.ts`, `desk.ts`, `sim.ts`, the Vault MCP tools and the
  stage protocol's `room.*` / `dweller.*` commands. Nothing changed there yet.

## Waiting on the host
1. ~~OneDrive and the game folder~~ Done 2026-11-28: OneDrive folder removed. Host: restart Steam (or sign out), then
   open DaVinci Resolve once to check it finds its media and projects.
2. ~~Lapsed membership at rollover~~ Moot since ADR-005 (no candidates or citizens).

## 2026-12-01: the perception bench (B-01), built (host: no broadcasting, one NPC, a battery)
- Merged the ADR-005 branch into `main` (now.md conflict: kept both entries). Committed 0.5.0 and the supervisor fixes first.
- **Built, tested against a fake game, not run in game:**
  - the bench (`tower/src/bench.ts`, a port of cp2077's) and 7 recipes in `tower/bench/` (kit probe, P0 selftest,
    sight ladder, view cone, light, sneak, memory);
  - `camPose` for shots relative to the roles, including the NPC's-eye `pov`;
  - the Perception bench section on Tower's page, with a top-down map of what the subject believes;
  - `npc_packet` / `npc_mind` (OpenRouter). Details in [`spikes/B-01`](spikes/B-01-perception-bench.md).
- Tower wasn't running this morning (no supervisor either); started it with `START-TOWER.cmd` minimized.
- **Host, to start:**
  1. Start the game and load the Goodsprings save. Keep the game in front for snapshots.
  2. I run `kit-probe`, then `selftest` twice.
  3. For `npc_mind`: put `{"key": "<OpenRouter key>", "model": "<model id>"}` in `tower/data/openrouter.json`.

- **Scene controls added the same day** (host: the bench had no way to remove characters or build a scene, and an old
  crash was steering the design). Steps `remove` (Disable + MarkForDelete, or Disable only), `clear`, `kill`,
  `revive`; `spawn` now replaces the role's actor (or `near` another role, or `reuse`); a live roster
  (`GET /api/bench/roster`, `bench_roster`) and a Scene block on Tower's page with per-role buttons. Not run in game yet.

- **B-01 in game (2026-12-01 evening):** kit-probe ran its lines on the player (script.eval runs what it compiles) and
  broke the game; retired, with the bench's pre-check. Then `selftest` green, and battery 1: detection is instant and
  follows line of sight; in sight a standing NPC reads 91-98 at 250, about 78 at 500, 13 at 2000, not detected at 4000;
  a lost target's record freezes at its last-seen spot for at least 60 s. The porch spot spoiled light, view cone and
  sneak ([`perception.md`](perception.md)).

- **B-01 battery 2 at an open flat site** (south of town, -72500, -5000): NPCs see about 90-105 degrees either
  side of their facing and nothing behind, and the angle inside that doesn't change the value; midnight light cuts
  the value by a quarter at 1000 and a third at 2000. Sneak gave no data: a fresh, held stimulus wouldn't crouch.

## 2026-12-02 (late, chat session driving the bench): the detection formula
- Read the sight/sound detection formula out of fnv_decomp and the game settings out of the running game; it
  reproduces 99% of all bench samples and predicted the sneak arms exactly (12/12). Page: [`detection-formula.md`](detection-formula.md).
- Found: `tdetect` switches off ALL AI detection (the bench's "hide the player" was really toggling everyone's
  senses). Bench now hides the player with `SetAV Invisibility 1`. SetForceSneak works on an unrestrained actor.
- Fixed: bench spawn could delete another role's actor after a reload (stale ids reused). Tests 61/61; Tower restarted.
- Scene left at site 1: subject FF00132F, stimulus FF00131C, player invisible (Invisibility 1) to the subject's left.
- Hearing (P7): only hostile listeners weigh noises; a heard noise sets the value to exactly -19 ("noticed", never
  "seen") for ~10 s; friendly settlers never react. Loudness mapping of `CreateDetectionEvent` not settled
  ([`detection-formula.md`](detection-formula.md#hearing-bench-p7-2026-12-02)). Bench: new `noise` step, recipes
  `hearing` (friendly, null) and `hearing-hostile`.
- Scene now: subject = NCR trooper FF001324, stimulus = Powder Ganger FF001327 (enemies), both held at site 1.
- Unheld listener test, first try confounded: `reset` (StopCombat) doesn't take an enemy out of combat while its foe
  is still there, so every arm started mid-fight. Second try (fresh pair per arm): even held, the trooper was in
  combat before the noise and before it saw anything (value -10): the ganger spawned beside it, noticed it, and
  hostility put the trooper in combat; released, it turned 180 deg within 1 s. Then the game **crashed** at the next
  arm's delete-then-spawn ([`engine-facts.md`](engine-facts.md), second occurrence, stack named via the decomp).
- Bench: roles now keep the spawned actor's real base (`baseId`), so actors from leveled lists can be deleted.
- Next try (not run): keep one pair for the whole run instead of deleting (Disable / reuse), and stop the noise-maker
  from noticing the listener (its AI off, e.g. `SetActorsAI 0`, to confirm), so the listener's only cue is the noise.
  Then the mind (needs `tower/data/openrouter.json`).

## Next physical step
**B-01:** make the stimulus actually sneak (then rerun sneak), a longer memory watch, then occlusion and hearing. S-10 Siege 0 after the bench has shown how
defenders notice things.

**Earlier plan:** **S-10 Siege 0** ([`roadmap.md`](roadmap.md)): 4 garrison defenders on guard packages at one Goodsprings hold marker
vs one raider wave spawned off camera, pushing in; bodies left until the end, cleanup off air. Needs the game.
Tower-only work that can go first: **S-11** (caps ledger, pots, director budgets) as a simulation like T-02.

## Open (ask when it matters)
First prices, budgets and the target hold rate (S-11 sets starting values to tune); season length for Most Wanted;
how many protagonist seats a siege has. VR awards and the MVP formula went with ADR-005.

## Earlier
- 2026-11-22 afternoon: design simplified: missions are the show, the Vault is the lobby (see vault-rep, missions,
  vault-rooms).
- 2026-11-22 morning: ADRs accepted; FNV install checked (Steam 1.4.0.525, clean, not LAA, no xNVSE/GECK).
- 2026-11-21: repo bootstrapped from the brief review; decomp checks in [`engine-facts.md`](engine-facts.md).

## 2026-12-03: delete-then-spawn crash traced to an engine bug (chat session)
- Arm A (scripted pair, 5 s gap) crashed at cycle 4: third crash, same stack. The decomp shows why: an unscripted actor
  carrying a scripted item sits on its cell's scripted-reference list, and the cell's RemoveReference never takes it
  off; deleted, the list points at freed memory ([`engine-facts.md`](engine-facts.md)). Bench now empties the
  inventory before deleting. **Proven:** 40 no-gap trooper/ganger cycles and 20 settler cycles, no crash. Spawning and
  deleting scripted actors is back on the table everywhere (bench, sieges). Next: rerun the unheld-hearing test with
  fresh pairs.
- Unheld hearing rerun (12 arms, fresh pairs, no crash): at 1500 a heard noise puts the listener in combat in ~1 s
  but it doesn't turn or move in 16 s; controls stay calm. At 500 combat starts before any noise and without
  detection (open; see detection-formula.md). Bench: new `ai` step (`SetActorsAI`), not yet shown to take effect.
- 2026-12-03 evening: clean unheld-hearing runs at site 1. At 1500 a noise sends the trooper after the ganger (turn ~2 s,
  sight 2-3 s, 1000+ moved); at 500/1000 combat starts on release without detection (open). `SetActorsAI 0` doesn't
  work as AI-off. Bench bug seen: a stale "a run is going" flag after a tool wait times out (jobs now reset + retry).
- **Solved: NPCs sense enemies behind them through Perception.** A hostile whose value is above fSneakNoticedMin (-20)
  is "noticed" and a free NPC goes into combat and hunts it; out of sight that's the Perception term alone, so a
  Perception-5 trooper notices an enemy within ~1127 outdoors. Predicted and confirmed 9/9 (1110 yes, 1150 no,
  Perception 8 at 1500 yes). Table of notice radius by Perception in detection-formula.md.
- The "bench stale run" wasn't a bench bug: Tower runs jobs side by side and two of mine overlapped. Job helper now
  waits for an idle bench (`BenchRun` in tools/jobs/tower.ps1).
- Sneak vs the notice radius: a crouched ganger at 1000 behind a Perception-5 trooper reads -31 (formula -31) and isn't
  noticed; standing it reads -19 and is hunted. An observer already in combat is 20% more perceptive (formula exact,
  -27). `CreateDetectionEvent` makes one fixed noise: heard at 1500 always, 2500 rarely, 3500 never.
- Next: real gunfire as the noise; the mind still needs `tower/data/openrouter.json`.
- **Perception toolkit, part 1 (host: polished perception tools first, the mind last):** `npc_why` MCP tool,
  `detect.ts` + unit tests, bench `why` step, `perception-regression` recipe (19/20, one open stale reading). Next tools:
  awareness map (who sees/notices whom, view cones and notice rings on Tower's map), perception memory timeline per
  NPC, real-gunfire hearing.
- **Perception toolkit, part 2: awareness map** (`npc_awareness`, `/api/awareness`, Tower page section). Bench actors:
  formula = engine on every pair. Open: wandering creatures as targets, creatures as observers, the exact "busy" rule.
  Next tool: perception memory timeline per NPC.
- **2026-12-04: the mind answers; perception log built (toolkit part 3).** `tower/data/openrouter.json` filled in by the
  host (model `openai/gpt-6-luna`, host's $10 limit); `npc_mind` smoke test OK in 1.9 s. `mind.ts` now sends
  reasoning effort (`reasoning` in the config, default low; `none` turns it off) and allows 1500 tokens since
  reasoning counts against them. Packet bug to fix before the mind test: two actors with the same name are
  ambiguous (a raven "detected Raven" and took it for itself).
- Perception log (`npc_memory`, `perception_watch`, Memories box on Tower's page): saw / noticed / lost sight / lost
  track per pair, confirmed over two reads, with gear on "saw" and last-known spots on the losses. Live on the bench:
  all four kinds as expected (detection-formula.md). Next (plan order): our own hearing layer + "investigate"
  packages; then gossip and world state (bodies, doors); VaultStage bulk reads and raycasts; creatures; the mind last.
- **Hearing layer, step 1: VaultStage 0.6.0 built, not installed.** The engine marks `OnFire` on the shooting actor in
  `Actor::HandlePostAnimationActions` (0x008ba600, decomp units.json), so xNVSE's event manager sees every shot from
  every actor, scripted or not. 0.6.0 registers native handlers (no esp, no scripts) and emits `world.fire` (source =
  shooter, other = weapon), `world.hit` (victim, attacker), `world.open` / `world.close` (doors, containers),
  `world.combat` (actor, target), `world.death` (actor, killer), each with the source's position; fire and hit
  throttled to one per source per 250 ms. xNVSE drops a repeat of the exact same (source, object, event) in a row, so
  a lone automatic burst may report once: enough for hearing. Native tests 85/85 + 11/11.
  Build fix: jobs started by Tower can lack System32 on PATH, so vcvars found no Windows SDK (`windows.h` missing);
  `tools/build-vaultstage.cmd` now puts System32 first.
  Next: install (host OK, game restart) and check which form is "source" / "other" for each event in game. Then
  Tower's hearing model on `world.fire` (our numbers, not the engine's: loudness by weapon, distance, walls by raycast,
  Perception) and an "investigate" package: xNVSE `SetPackageLocationReference` on a travel package + a marker moved to
  the noise is the candidate (untested).
- **0.6.0 installed and run (host restarts 22:20, 22:45).** `world.fire` never came (unscripted weapons don't mark
  OnFire); combat, hit, death, open work. Added a reader for the engine's own noise records (HighProcess +0x3dc):
  each shot leaves a record with the engine's sound level (seen 50 = normal, 10 = silent; settings 100/50/10) and a
  location that is not the shooter's (impacts?). Details and numbers in detection-formula.md. Next: one controlled
  shooter to pin down what each record is, then Tower's hearing model on `world.noise`, then "investigate".
- Noise records pinned down (host fired 3 aimed shots; 3 more fights): a record is where an NPC's round landed, not
  where it fired; the player's shots leave none. Next: Tower's hearing model (impact at the record + shot at the maker).
- **2026-12-05 00:20: the goal, per the host: an NPC firing draws attention like in real life / a modern game.**
  hearing.ts built (tools `hearing`, `npc_turn`): bystanders within 5000 draw weapons and turn to the shooter. Live:
  weapon drawn 6/6 with hearing on, 0/6 off. Turning not shown: walking NPCs' own AI overrides it within a second.
  Next: hold attention (stop + face), then investigate / take cover. Details in detection-formula.md.
- 00:30: bystanders now stop for 4 s, draw and face the shots (host: a performance, they're performers). A/B: faced
  the shooter and stayed 3/3 on, 0/3 off. Next: faster reaction (~2.1 s now), then cues: armed go look, civilians
  duck or run.
- 00:50: cue starts 250-350 ms after the shot; listeners hold their mark through the freeze. A/B 3/3 vs 0/3.
  Next cues: armed NPCs step toward the shots and scan; civilians duck or run; creatures bolt.
- 01:05 crash (ours): deleted a marker a settler's travel package still pointed at (engine-facts.md). Rules: markers
  pooled, never deleted; release (package off, link reset) before anything else. Built the move cues on those rules:
  unarmed/creatures within 2500 run 1200 away (10 s), armed stop 1.5 s then walk 40% toward the shots (12 s), then
  released. Test `.agent/done/507-cues-live.ps1` (A/B, 3 each) waits for the game: not run yet.

## 2026-12-05 11:00: bystander cues stopped (host): a dead end, rolled back
- The stop-and-turn looked jerky and robotic on screen; we were rewriting engine behavior for effect. `main` reverts
  the four hearing commits in one commit; the code is kept on branch `experiment/bystander-cues` (tag
  `dead-end/bystander-cues`). Lessons: [`dead-ends.md`](dead-ends.md). Kept: VaultStage 0.6.0 events and noise
  records, the perception log, the crash rule about markers.
- Game left at site 1: player invisible; markers from the last run are in the world (never deleted, gone on reload).
- Next steps: to be decided with the host.

## 2026-12-05 12:10: diagnostics (host: "add the diagnostics and move on")
- **One path:** the bench's `spawn` takes `at: {x, y, z?, heading?}` (a marker placed there, used once and deleted right after
  the spawn, both logged; the actor spawns there and calls it home). Every test actor goes through the bench now; no side paths in job scripts.
- **A witness for the next crash:** VaultStage 0.6.1 returns each form's address with `script.eval`; the bench writes
  every spawn, marker, disable and delete with its address to `tower/data/ref-lifecycle.jsonl`; tool `crash_check`
  matches the newest crash log's register and stack values against it. 0.6.1 built (native tests pass); install needs
  the game closed and the host's OK.
- Witness memory (witness.ts): `heard_shot` works live (settlers 1600 and 3800-4200 away, bighorners, no one moved);
  `saw_death` not yet seen in a test (now also reads the engine's own detection record); doors fire only when NPCs use
  them (SetOpenState / Activate on the Goodsprings gate gave no event).
- Correction (host asked why markers can't be deleted): they can. The 01:05 crash points (strongly, but not reproduced)
  at deleting a marker while an actor's travel package still used it as its location. A marker nothing refers to can be deleted like any reference;
  the bench reuses its one marker only to avoid churn. The "never delete markers" line (11:05) over-generalized one cause.
- Host 12:30: crashes are recorded, not designed around. No changes to Tower's design from crash theories; when we don't
  understand something, we build a better way to see it next time. Spawn markers are deleted after each spawn.
- 13:25: VaultStage 0.6.1 in. Lifecycle log works: every bench spawn, marker and delete with its address. Seen: a new
  spawn reuses the deleted ref's id *and* address at once (FF001323 at 4D226000 three times), so crash_check reports the
  history, not just the last owner. `crash_check` on the 11:33 log: nothing of ours (no addresses were recorded then).
- Witness memory works live, all through the bench: `heard_shot` from every processed actor within 5000 (settlers
  1270-2490 away, a settler in town 4130-4730, bighorners 1220-4980, the ganger at 235), `saw_death` with the killer
  from the witnesses, a bighorner and the trooper. (My first two reports said "none": the job asked npc_memory for
  limit 300, over the tool's 200, so it got nothing back. Witness now keeps counters, shown in npc_memory.)
- Bench: roles from an earlier game session are forgotten at the next run (their ids get reused: old "armed" FF001321
  = new "w1" FF001321, and stillOurs then refused to remove either).
- 14:00 creatures pass 2: coyote / rat / mantis ladders repeat (3 runs); seeing isn't charging for aggression-1
  creatures; gecko and radscorpion were killed by our leftover witness settlers in every run (the world log named the
  killers). `bench_reset` doesn't remove roles: use the `clear` step to take test actors away. Next: rerun gecko and
  radscorpion with site 1 clear.
- 14:15 creatures done for now: gecko and radscorpion attack on sight and charge (6/6); coyote, rat, mantis see but
  don't attack in 10 s; behind, notice range follows Perception like NPCs. Table in detection-formula.md.
- **Host, 14:17 (standing principle):** this is a Bethesda game we mod experimentally; it will crash, and we make peace
  with that. Use the bench's normal paths (spawn, adopt, remove with the full delete); no side paths and no "disable
  only" hedges against crashes. When it crashes we record it, learn, and move on. (Twice this session I routed around the
  bench to hedge; that's what this corrects.)
- Bench `adopt {role, ref}`: takes an actor already in the world into a role (base, name, address logged), so leftovers
  are removed through the bench like anything it spawned.

## 2026-12-05 15:15: the mind, step 1: engine descriptions (host: member NPCs get the full kit + vision; the horde basic)
- `describe.ts`: what the engine knows about a person, creature or place, in plain words: sex, gear (outfit, hat,
  weapon held or holstered), health band, crouched, fighting whom, faction relation, distance and direction; the place:
  cell, hour, weather, light, named things around (JIP GetRefs). `signature()` says when a fresh (vision) look is due.
- The packet (npc_packet / npc_mind) is rebuilt on it: You / Where / You see / You sense / What you remember (the
  perception log) / What you heard. Everyone is "Name [id]" (fixes the same-name mix-up). Live (member settler at site
  1, a fight 1200-2300 west): packet in 4-5 s, GPT-6 Luna answered in 1.3-2.2 s and stayed inside what it saw.
- Found and fixed: ids are reused at once, so a new settler inherited an old one's memories. Memories now start at the
  actor's spawn/adopt (lifecycle `bornAt`). Log: `spikes/B-01-runs/2026-12-05-member-packet.log`.
- Next: vision layer (model choice and cost first), places named better than "Mojave Wasteland".
- 15:35 the mind, step 2: vision for members (vision.ts; tools `member`, `vision_look`, `vision_status`). First live
  run: the place and one person described from the stream camera, cached, shown in the member's packet; GPT-6 Luna
  takes ~2,550 input tokens per 1080p frame: $0.0007 for both calls (~$0.0004 each). The place description is good.
  **The person's is the wrong person:** asked for the NCR trooper, the model described a dark-clothed figure next to
  him (the trooper is the one with the hat and the rifle on his back; frames in `spikes/B-01-runs/vision/`). The
  camera is third person (the player is in the shot), and "about N units, left of the middle" isn't enough to point at
  someone. Next: project the person into the frame from the camera's real pose (cam marks already measure it) and
  crop around them: unambiguous, and a smaller image costs less.
- 15:50 vision: frames are cut to where the person stands (projected from the camera's measured pose, 16:9 field 91.3;
  `tools/img-crop.ps1`): ~245 input tokens a look instead of ~2,550 (about $0.0003). Fixed on the way: the crop script's
  `$x` was its own `-X` parameter (PowerShell ignores case). Calibration is blocked by the camera itself: idle in
  third person, the camera orbits the player (cam_pose 1 s apart: heading 105, 91, 77, 63, 48: ~14 deg/s, the
  auto vanity camera), so it moves during the 1-2 s screenshot. Tower measures before and after and skips a frame the
  camera moved too much in. `bDisableAutoVanityMode` (Fallout.ini, read at game start) would stop the orbit: the
  host's call. Tower's own free camera (overhead) doesn't orbit.
- 16:11 crash (main thread, heap free list at end of frame), recorded in engine-facts.md; `crash_check` now also lists
  the last commands the game acknowledged (from VaultStage's files), which it didn't before. Vision now works with any
  camera (Tower's free camera doesn't orbit).
- 16:32 vision works with Tower's free camera: the frame cut at the projected box, both described right: the trooper
  ("dusty brown layered armor, a face-covering wrap, a brimmed helmet ... a long rifle slung over one shoulder") and the
  ganger ("dirty, worn tan shirt ... holding a small blade"). 965 tokens in, 108 out for both: $0.0002. Then a crash
  while the bench removed the trooper (engine-facts.md); crash_check named our trooper and the last commands.
- 16:45 **the member scenario ran end to end, no crash** (Tower's free camera; `spikes/B-01-runs/2026-12-05-member-scenario.log`):
  the member settler saw a Young Bighorner and the Powder Ganger and they were described from the frame (the ganger
  after it died: "lies flat on their back ... dusty"); it only *sensed* the trooper, so the trooper got no look (the
  honesty rule working). Its memory: heard both fire, saw the ganger die "killed by NCR Trooper", lost track of the
  trooper. GPT-6 Luna, 2.1 s: thinks "That Powder Ganger's still lying out there. The NCR trooper was last somewhere to
  the northwest, but I haven't sensed them since." says "Looks like trouble passed through here."
  Vision spend so far $0.0003. Fixed after: a night look of the place was shown in the morning (place looks are now kept
  per part of the day); a look skipped for timing now says so instead of "not in view".
- 17:11 crash (decal on a just-spawned ganger, engine-facts.md). Before it, the higher camera (750 back, 650 up, 32
  down, fov 40) gave a good day look of the place. Added: members' looks are retried each watcher read for anyone they
  still see without one (a sighting while off camera no longer loses its look; the engine line was always there).
- 17:20 **higher camera, two runs, no crash** (`B-01-runs/2026-12-05-member-scenario2b.log`, `-scenario3.log`). Run 1:
  the fight drifted out of frame, so no person looks, but the member's memory still had the trooper as *seen* with the
  engine's facts and the flank ganger as *sensed*: the camera never decides what an NPC knows. Run 2 (fighters held
  12 s in frame): trooper "slim, upright ... helmet, and a face covering ... long firearm", ganger "dark cap ... small
  blade low at his side" (engine: Knife drawn); "saw Powder Ganger die ... killed by NCR Trooper". $0.0004.
  To fix later: the place look mentioned a passing bighorner (cached all morning); a look taken alive stays after death.
- Next open item: **when the member speaks** (triggers: new face, first shot of a burst, a death, being addressed;
  events within ~2 s coalesce; ~20 s per member; priority death > addressed > shots > new face). The host chose
  **subtitles above the NPC's head**: spike `spikes/S-03-head-subtitles.md` shows it can be done (HUD tile via JIP,
  vanilla HUD hidden with JohnnyGuitar's override instead of `tm`, placed by `project()`); following a walker needs a
  per-frame follow in the game. 17:45 crash during that spike (engine-facts.md).
- 19:30 **members speak, lines above their heads** (open item 1; `spikes/S-03-head-subtitles.md`, "Built"): cues
  (new face, first shot of a burst, death seen, addressed), 2 s coalesce, 20 s per member, priority, stale cues dropped;
  one model call per line; the line placed once above the head for 5 s; overhead hides only the vanilla HUD now.
  Two runs on Doc Mitchell's porch: every trigger fired and was logged; lines placed right; the free settler ran out of
  the frame so its fight lines were off screen. Next: open item 2 (the horde side).
- 20:40 **horde test (open item 2)**, Doc Mitchell's porch, overhead; horde vanilla (no looks, calls or lines). Run 1
  crashed spawning the horde, run 2 measured the camera before the overhead took (reload) and spawned nothing (now
  checked), run 3 ran (`B-01-runs/2026-12-05-horde-run3.log`) and crashed at the clean-up (engine-facts.md):
  member settler + 2 NCR troopers vs 6 Powder Gangers. The game held 60 fps (min 56). The **watcher** did not keep up:
  3 actors 0.8 s a read (69 commands); 9 actors 4.6 s a read (72 pairs, 271 commands), slowest 11.9 s, 8 reads skipped
  at a 2 s interval. The troopers won; the member died; it spoke once (stayed quiet) and its later cues went stale in
  the cooldown. Spend: one look, $0.0001.
- 21:00 **watcher trimmed for the horde, run 4 no crash** (`B-01-runs/2026-12-05-horde-run4-trimmed.log`): members get
  the full read; everyone else the basic one (position, facing, sneaking, combat, dead; the engine's detection value,
  no line of sight; names cached); the horde doesn't read itself; reads go out in parallel; Tower polls the stage
  every 25 ms (was 100). 9 actors: **0.35 s a read** (42 pairs, 149 commands; was 4.6 s, 72 pairs, 271), one 6.2 s
  outlier, 3 reads skipped in 60 s. Game 60 fps (min 51). The member said "Gunfire! Stay back!" above its head, then
  was killed by the gangers; one look, $0.0002. `spikes/subtitles/06-horde-on-the-porch.jpg`.
- 21:35 **outdoor places named from the nearest map marker** (host: "the cardinal direction from the nearest
  landmark"): `tools/places/map-markers.py` reads the 189 map markers out of FalloutNV.esm (read only, 1.6 s) into
  `tower/data/map-markers.json` (git-ignored); the packet's "Where:" says "in Goodsprings (outside)" inside a named
  town's radius (TOWNS in describe.ts, first guesses: Goodsprings 3000), else "south-west of Goodsprings"
  instead of "Mojave Wasteland", "at X" within 600. Same worldspace only; base game markers only (DLC worlds not yet).
- 2026-12-06 09:30 **fixes check** (`B-01-runs/2026-12-06-fixes-check.log`; the first try crashed 0.6 s after the member
  spawned, engine-facts.md): the place look left out passers-by; with no cooldown the member spoke three times in 16 s
  (it said "Hope that fight stays far away." twice) and was killed at ~20 s; no explosion was heard in its time.
  **Looks in a crowd went to the wrong person**: with bodies piled on the porch steps, a living ganger holding a rifle
  was described as "sprawled diagonally across the steps", and a look taken alive described someone "curled on the
  ground". The crop is a box around where the camera math puts the target; with others inside it the model describes
  whoever stands out. Retakes after deaths didn't happen before the member died (vision's 5 s gap between looks
  skipped 8). The watcher had slow reads again during vision work (6-11 s).
- 2026-12-06 11:00 **tests wait for a settled game and the host's ready key** (host: not on a timer, on the game's
  state). `game_settled` (settle.ts) reads, each time a job asks: a save loaded and the main loop running, no menu or
  pop-up open (MenuMode), not crossing a load door, controls not locked, and full-speed frames (55+) on 5 reads in a
  row; plus the ready key (F8, watched by VaultStage like F10/F11; pressing it puts a corner message in the game).
  A test job polls it and starts only when both hold. Jobs no longer start on a new game session by themselves.
- 2026-12-06 12:53 **jump test 1, the jump alone: no crash** (`B-01-runs/2026-12-06-jump-alone.log`; host at the
  keyboard, F8). 10 `SetPos` jumps porch <-> site 1, nothing spawned, no camera change, the F8 notice shown at the
  start. The per-jump lines were lost (a PowerShell function's output went into its return value), but the commands
  show a jump every 10.4-11 s, i.e. each jump read settled on the first 5 reads (nothing in the way). So the jump on
  its own, ten times, didn't bring the game down; the crashes after it (10:42, 11:35, 11:57, 12:35) had more going on.
- 2026-12-06 13:10 **siege test 3, no teleport (loaded from a save at site 1): two full waves and most of a third**
  (`B-01-runs/2026-12-06-siege-no-jump.log`). Wave 1: 4 gangers, contact 3 s, over in 6 s; wave 2: 6, contact 3 s,
  20 s; all 5 troopers alive after both; fps 58-60 the whole time. Crash 25 s into wave 3 (9 gangers, 24 actors placed)
  on an AI thread in a wild Young Bighorner's sandbox package (engine-facts.md). **The garrison doesn't hold:** linked
  to the hold marker (their own package follows the linked ref) they still ended waves 430-1,220 (wave 1) and
  780-2,900 (wave 2) from it: they chase. **Waves are too easy and too fast for a show**: 4-6 gangers vs 5 troopers die
  in 6-20 s. Contact always ~3 s after the run starts (they notice each other from ~2,500).
- 2026-12-06 14:24 **holding-ground experiment 1 crashed placing the third trooper** (engine-facts.md 14:23). Part A
  (read only) finished, the first numbers from the running game: fCombatGuardRadiusMult 1.5, fCombatGuardRadiusMin
  384, fGuardPackageAttackRadiusMult 0.5, fCombatGuardFollowBufferDistance 384, fCombatFollowRadiusMult 3 / Min 512,
  fCombatRadiusMinMult 0.9, fCombatTargetLostRemoveDistance 4096, fCombatSearchExteriorMaxRadius 2048,
  iAINumberActorsComplexScene 20, iNumberActorsInCombatPlayer 20; CSNCRTrooper combat radius 2000, take-cover 100;
  `DefaultGuardLinkedRef512StayAtEdLoc400` = defensive combat + continue during combat, radius 400;
  `DefaultFollowLinkedClose` = the same two flags, radius 0. So the guard package's leash in combat should be
  max(400 x 1.5, 384) = 600 from its post, if it stays current. Parts B-D didn't run. Same heap crash as 10:42, no
  jump this time. The job now stops when the game goes away instead of logging "not connected" for 16 s.
- 2026-12-06 15:50 **the bench never deletes a ref out from under a package** (host: "do it"; the 14:54 crash):
  `clear` removes whatever other roles are linked to last (after the actors whose packages point at it), and any
  delete first resets the link of every role linked to that ref (`SetLinkedReference` with no ref) and re-evaluates
  its package. Logged as `unlink` in ref-lifecycle.jsonl.
- 2026-12-06 15:50 **Tower has its own map** (places.md): the ground, water and what is placed in every exterior
  cell, read from FalloutNV.esm; tools `map_place`, `map_sites`, `player_goto` (JIP MoveToCell, the engine's own
  move). Site 2 = -52,224, 136,192 (south-east of Brooks Tumbleweed Ranch), the best open place on the map by its
  filter. Experiment 2 (`tools/jobs/hold-exp2.ps1`) is set for there: all five troopers on guard packages, each linked
  to its own post marker; d1-d3 the 512/400 package, d4-d5 the 1024/128 one.
- 2026-12-06 16:13 **experiment 2 ran twice at once and hung the game** (engine-facts.md 16:13; our mistake: a stop
  file with the wrong name). One F8 now starts one job (`game_settled {claim}`). The first 60 s of the second copy
  are usable data only up to 3 s (the posts were then replaced). Next: rerun experiment 2 once, from the host's save
  after the "leave Goodsprings" prompt, `player_goto` to site 2 first.
- 2026-12-06 16:24 **experiment 2 ran clean at site 2** (holding-ground.md): own posts, guard packages, every trooper
  within ~470 of its post in the fight (their style's combat radius is 10,000; the package's leash wins); the 128
  package about twice as tight at rest. The fight lasted 5 s. No crash, clean-up clean. First test at site 2 after a
  `player_goto` with the re-seat.
- 2026-12-06 17:48 **VaultStage 0.6.2 installed: the heap watch** (host: "Do what you need to with vaultstage").
  Every 5 s, heap 0's full stats on the main thread (the CrashLogger call), timed; a failure is logged with its time
  (stage-protocol.md `mem.heap`). crash_check shows the last good check before a crash and any failure after it.
  Addresses cited in plugin.cpp (fnv_decomp units.json / MemoryManager.h / IMemoryHeap.h; yUI-NVSE CrashLogger). Not
  yet seen running: the first game start will show the walk's cost and the code bytes. Old plugin backed up in
  .agent/out/vaultstage-backup-20261206-174808 (`install-vaultstage.ps1 -Undo`).
- 2026-12-06 18:30 **the heap watch caught it**: heap 0 went bad between 23:25:25.6 and 23:25:30.6 UTC, while
  experiment 4's garrison was placed, ~150 ms after the first trooper's PlaceAtMe; crash 6 s later (engine-facts.md
  18:25). Added `mem.trace` (VaultStage 0.6.2 rebuilt, installed; tool `mem_trace`): heap 0 checked after every
  command and each frame, first failure logged with the checks before it. hold-exp4.ps1 turns it on for its run.
- 2026-12-06 19:39 **experiment 4 ran clean under mem.trace** (9,192 heap checks, all good; the game chugged to 6 fps
  in busy moments). The gangers didn't push: all dead in 4 s, closest 1,170 from the hold (holding-ground.md). The
  heap wasn't damaged this time: the damage doesn't follow the steps every time (engine-facts.md 19:37).
- 2026-12-06 19:59 **experiment 5: the gangers won** (Health 300 each, placed 4,000 out): they pushed in to ~300
  from the hold and the garrison was dead at ~38 s, 2 gangers lost. The fight is now long enough to watch; ganger
  Health is the dial (40 = gone in 5 s, 300 = they win). Under pressure two troopers left their posts (1,190, 840).
  Frame-only mem.trace: 13,827 checks clean at 60 fps median, no crash. Wave B (1000) not run.
- 2026-12-06 20:42 **experiment 6: the fight turns between ganger Health 150 and 200** (holding-ground.md): 100 and
  150 the garrison wins in 22-27 s losing one trooper; 200 the gangers win in 38 s with 2 left; 300 the gangers win
  with 4 left. No crash in either run; the frame trace clean throughout (no failed check). The game was still up at
  60 fps afterwards.
- 2026-12-06 21:40 **research: NPC direction** (npc-direction.md; host: narrative first). The marker + linked ref +
  script package pattern we already use covers go / run / patrol / hang around / hold / follow / ambush / sleep /
  use furniture: 209 vanilla packages read their target from the linked ref. Script verbs cover the rest: UseWeapon
  (shots at a target, AlwaysHit / DoNoDamage), Activate, EquipItem, SetAlert, Look, PlayIdle (1,597 idles, 260
  "Loose" gestures), ForceFlee, StartCombat, SetUnconscious. Seven one-verb probes proposed; nothing built.
- 2026-12-06 21:52 **NPC direction probe 1: walk / run to a point works** (npc-direction.md): walk ~97/s, run
  ~400/s, straight line on open ground, stops at the package's radius (64 / 0) and stays. First test Tower started on
  its own from the settled read. No crash, trace clean.
- 2026-12-06 22:00 **NPC direction probe 2: routes** (npc-direction.md): a chain of linked markers + DefaultPatrolCasual
  walks it non-stop at ~90/s, joins at the nearest point, and goes back and forth; closing the loop didn't make it go
  round. To end at a place, chain travel legs (probe 1). No crash, trace clean.
- 2026-12-06 22:31 **crash on the move to probe 3's spot** (north-east of Nellis, 13k from site 2): 4 s after
  MoveToCell, in an animated static's controller at the destination; heap fine. Probe 3 didn't start
  (engine-facts.md 22:31). crash_check no longer blames our old markers for an address the game has reused.

## 2026-12-07 (evening): AI Studio evaluation grounded against the local repo; perception & direction review
- Archived the host's AI Studio evaluation/brainstorm thread from Google Drive into `raw/2026-12-07-aistudio-eval.md`.
- Wrote [`review-2026-12-07-aistudio.md`](review-2026-12-07-aistudio.md) comparing the AI Studio pitch ("Living Mojave"
  multi-activity TV network: saloon downtime, tribunals, shakedowns, Thorn rookie combines, night watch horror,
  two-track free economy) against what is actually built and measured locally:
  - AI Studio only saw `README.md` and missed that `fnv_decomp`, background-thread VaultStage I/O, the full perception
    + vision + mind + above-head subtitle loop, interior cutaway cameras, guard packages, and the full 16,386-cell
    Mojave map are already built and proven.
  - Conversely, AI Studio assumed NVHR + DXVK were installed; `host-stack.md` shows vanilla heaps (no NVHR), which
    lines up directly with the 6 heap-0 corruption crashes on Dec 5-6.
  - Small-cast interior/arena activities (Saloon Downtime, Tribunal, Faction Shakedowns, Thorn Combine, Night Watch)
    are actually *more* engine-stable and closer to ready than large exterior sieges or multi-cell caravan escorts.
- Updated [`perception.md`](perception.md) with the real Dec 2-6 stack and the 7 remaining gaps to make NPCs "as aware
  as possible" (overheard Tower speech for NPC-to-NPC dialogue, `world.hit` / friendly fire + activity/limb/corpse
  awareness, wall/room hearing occlusion, crowd-crop vision fixes, SQLite two-tier character memory, VaultStage
  `scene.snapshot` bulk read, and closing perception into `npc-direction.md` Probes 3-7).
- Updated [`tools.md`](tools.md) to reflect all 49 registered MCP tools (was 21 from Nov 27).
- **ADR-006 finalized and accepted (2026-12-07 22:57, host):** [`decisions/ADR-006-living-mojave.md`](decisions/ADR-006-living-mojave.md)
  evolves ADR-005 into the **Living Mojave** show spine (persistent hub + rotating activities: Saloon Downtime,
  Tribunals, Faction Shakedowns, Thorn Combine / Grudge Duels, Night Watch Horror, and Exterior Sieges). Key calls:
  1. Living Mojave hub spine (small-cast interior/arena formats first, multi-cell heists/caravans deferred).
  2. **Death rules locked:** paying members always return with debuffs, nemesis style; **any non-payer's death** is a
     **Roman vote** (no coin flip; >= 10 votes to live, else permanent death; multiple deaths = one group vote for
     everyone's fate).
  3. Stream-expiring Caps, no betting at launch (layered with free Crisis Votes, `!back`, `!tip`, dynamic scaling,
     Quorum).
  4. Above-head subtitles (goal: 60 Hz per-frame head-following inside `VaultStage.dll`, willing to settle if brittle)
     + simple AI Radio DJ; **no in-engine lip-sync**.
  5. **Host priority order locked:** **NVHR first** (stability is key; verify against the Dec 5-6 vanilla heap-0 crash
     family), **then VaultStage upgrades** (`scene.snapshot` + head-following subtitles), **then Perception gaps &
     the rest**.
- **Applied unfocused-pause INI fix (2026-12-07 23:07, host OK; backup `.agent/out/s00-backup-14-before-alttab-fix/`,
  manifests `14 -> 15`, only 2 files changed):** `nvse_stewie_tweaks.ini` (`bNoAltTabPause = 1`,
  `bNoPipboyOnAltTab = 1`, `[No Alt-Tab Pause]` `bMuteSounds = 0`) and `OneTweak.ini` (`Background=2`, alongside
  existing `BorderlessWindow=true` and `Active=true`). Untested until next game boot; `tools/cam-shot.ps1` still
  checks foreground window unless `-AllowBackground` is passed.
- **Updated `HANDOFF.md`** for Claude Code (or continuing locally once the Alt+Tab fix is verified on next boot).
- **2026-12-08 17:38: Alt-Tab unfocused-run fix proven live; NVHR installer + soak test staged.**
  - Confirmed live: `FalloutNV.exe` stays at 60.2 fps in `VAULT` while unfocused, Tower MCP (`game_player`) responds
    immediately while chatting in Antigravity.
  - Checked VaultStage 0.6.2 (`stage/vaultstage/src/plugin.cpp`): `CheckHeap` is already SEH-guarded (`__try`) and
    handles `HeapAt(0) == nullptr` safely ("a heap replacer?"), so it is safe for a clean single-variable NVHR A/B test
    before we upgrade VaultStage to 0.7.0.
  - Staged and parse-checked (0 errors):
    - `tools/fnv-install-nvhr.ps1`: manifest-backed (`16 -> 17`) installer + `-Undo` for NVHR (auto-finds archive in
      `Downloads`, picks `AVX2` on Ryzen 5 5600 or single `d3dx9_38.dll`, installs to game root).
    - `tools/jobs/nvhr-soak.ps1`: 5-round garrison + wave + combat + clear soak at site 2 logging VAS/WS/Private memory
      and FPS (the exact workload that triggered vanilla heap-0 corruption on Dec 6).
  - **NVHR built from source and installed (2026-12-08 17:52, host OK):** cloned `iranrmrf/Heap-Replacer` (`4e1ec8b`,
    `ref/Heap-Replacer`), compiled 32-bit x86 `d3dx9_38.dll` + AVX2 `nvhr_avx2.dll` (+ `.pdb`s) with MSVC v143, and
    installed via `tools/fnv-install-nvhr.ps1 -FromBuild` (manifests `16 -> 17`: exactly 4 files added, backup
    `s00-backup-16-before-nvhr`, `-Undo` supported). Verified in NVHR source (`heap_replacer.h`) that it patches `ret`
    over vanilla heap init so VaultStage 0.6.2's `CheckHeap` cleanly sees `HeapAt(0) == nullptr`.
  - **NVHR GitHub build test (2026-12-08 18:12-18:18) — rolled back (`-Undo`, manifest `17-undo-nvhr` matches `15` on
    all binaries/INIs):**
    - Host reported FNV didn't launch after install; neither `hr.log` nor `nvse_steam_loader.log` had been written on
      the Steam launch attempt.
    - Direct `Start-Process FalloutNV.exe` tests from the agent shell loaded NVHR (`hr.log` showed all 30 mheap pools
      + dheap block 0) and xNVSE/VaultStage 0.6.2 (`PostLoad` / `Hook_DirectInput8Create_Execute`), then stalled
      before `MainGameLoop` on `master` (`4e1ec8b`), `v4.1` (`ec85dc9`), AND even after `-Undo` (with `RendererInfo.txt`
      0 bytes), suggesting direct shell launches hang during D3D9/Steam init.
    - Rolled back NVHR cleanly (`d3dx9_38.dll`, `d3dx9_38.pdb`, `Data\NVHR\` removed). **Confirmed 18:41:** clean
      Steam boot to `VAULT` in 4.4 s, 60.1 fps, Tower connected. Host reported a black overlay/Steam window had popped
      up earlier and closing it wedged Steam's launch state (likely NVHR's `AllocConsole()` startup window — passing
      `-Quiet` creates `d3dx9_38.tmp` to suppress it completely).
  - **NVHR `v4.1 -Quiet` booted cleanly via Steam (2026-12-08 18:53):** `hr.log` showed all 30 mheap pools, dheap
    blocks 0-7, and per-thread sheaps active; `vaultstage.log` cleanly saw `"no heap 0 (a heap replacer?)"`; 60.1 fps.
  - **NVHR `v4.1` REJECTED & ROLLED BACK (2026-12-08 19:03, `dead-ends.md` + `engine-facts.md`):**
    - Run 2 (in-place soak at `-57164.4, -15667.4`, **zero teleport**) reproduced the **exact same `0x004EFFEA`
      (`NiAVObject::UpdateTimeControllers`) crash** on the 4th `PlaceAtMe XMarkerHeading`, with `eax = edx = 0xC75F4C65`
      (**`-57164.395f`** = the player/marker's exact X coordinate!) overwritten into a live `NiNode`. Checking run 1
      showed `eax = edx = 0xC74C0000` = **`-52224.0f`** (site 2's exact X coordinate!).
    - So our 2022 GitHub NVHR `v4.1` build had a real allocator corruption/reuse bug (2/2 crashes vs 0 at `0x004EFFEA`
      on vanilla). Rolled back cleanly via `tools/fnv-install-nvhr.ps1 -Undo` (back to manifest 15).
  - **VaultStage 0.7.1 built, installed, & LIVE-PROVEN (2026-12-08 20:19, ADR-006 Step 2 DONE):**
    - Fixed three offsets caught during the 0.7.0 probe & review: `ActorValueOwner::GetPermanentActorValue` = vtable slot **8** (was 4), `g_tileMenuArray` (`0x011F350C`) single dereference, and `SceneGraph::camera` = **`+0xAC`** (not stale FO3 `+0xDC`; FNV PC `NiNode` is `0xAC`, `SceneGraph` is `0xC0`).
    - **`scene.snapshot` PROVEN LIVE:** 23 high-process actors read in **95 us** (`hp_max` 3/3 exact match against `GetPermAV Health`: `40/40`, `40/40`, `65/65`).
    - **`line.follow` / `line.clear` PROVEN LIVE AT 60 HZ:** single `npc_line` call on a `VarNCRTrooper` tracked center (`887, 236`), right +100 (`1111, 241`), right +200 (`1370, 249`), left -150 (`634, 229`), up +80 (`929, 78` — confirming Y orientation), auto-hid behind camera (`vis=0`), and reappeared (`vis=1`) with **zero Tower commands**.
    - Installed via `tools/install-vaultstage.ps1` (`694E4D5906364EDB`; backup `vaultstage-backup-20261208-193745`).
  - **ADR-006 Step 3 — Perception Gaps 1–7 & NPC Direction BUILT & VERIFIED (2026-12-08 20:30):**
    - **Watcher speedup (`awareness.ts`):** wired `scene.snapshot` fast path -> live `perception_watch` benchmark dropped from **350 ms / 149 game cmds (9 actors)** to **46 ms / 1 game cmd (12 actors, 132 pairs)** — 149x fewer commands/tick.
    - **Gap 1 (NPC-to-NPC overheard speech):** `speech.ts` `onSaid` -> `witness.ts` `onTowerSpeech` -> `heard_speech` log + cue with `maxSpeechChain` (default 3) anti-ping-pong loop guard; `mind.ts` merges overheard lines into `"What you said or heard lately"`.
    - **Gap 2 (hits, friendly fire, limbs, posture, activity, corpses):** `witness.ts` wires `world.hit` (`hit` / `saw_hit` + `GetFactionRelation` friendly-fire detection); `describe.ts` & `perception-log.ts` surface crippled limbs, `sitSleep`, and `GetCurrentAIProcedure` activity; `diffCorpses()` surfaces `MiddleHighProcess::DeadDetectList` as `found_corpse`.
    - **Gap 3 (hearing occlusion & richer scenery):** `witness.ts` adds interior-cell mismatch + `GetP2PRayCastRange` (`rayBlocked`) wall occlusion (`wallMult = 0.65`, `"muffled behind cover"`); `describe.ts` `placeFacts` batches reads and categorizes `doors`, `seating/stations` (`FURN`), and `staticHint` cover props.
    - **Gap 4 (vision fixes):** decoupled vision from `plogTick` via async `visionQueue`, deaths bypass `minGapS` (`urgent=true`), engine posture anchor + center-of-crop disambiguation in `vision.ts`, and archetype look caching (`arch:<baseId>|<sig>`).
    - **Gap 5 (two-tier SQLite character memory):** `tower/src/memory-db.ts` (`CharacterMemory`, `node:sqlite`, `tower/data/character-memory.db`) stores persistent character profiles, death counts, nemesis scars (`ADR-006`), episodic memories, and relationships keyed by durable `charId` surviving `FFxxxxxx` respawns; auto-distills from `plog.onAdd`, feeds `mind.ts` `packet({ longTerm })`, exposed via `npc_character`.
    - **Gap 7 (NPC Direction Probes 3, 5, 7 + `direct.ts`):** live-probed `SetAlert`, 9/10 `Loose*` gestures (`IsIdlePlaying=1`), `Look` (`0` head vs `1` turn), and `DefaultSandboxLinkedMarker256`; wired allowlisted `tower/src/direct.ts` into `mind.ts` (`{thought, says, action}`), `speech.ts`, and `npc_direct`.
  - **VaultStage 0.8.0 built, installed, & LIVE-PROVEN (2026-12-08 21:02, Item 8 DONE — all 8 perception items closed, 0 raw hooks):**
    - Installed via `tools/install-vaultstage.ps1` (`3E6CA8233723DC24`; backup `vaultstage-backup-20261208-205925`), `protocol_test` 148/148, `bridge_test` 11/11, 55 MCP tools total.
    - **`nav.cover` (`nav_cover`) PROVEN LIVE:** read 24 loaded navmeshes in **153 us**, finding 7 distinct cover spots (`0x00040000`, `0x01000000`, `0x03800000`) with threat-facing edge normals.
    - **`nav.path` (`nav_path`) PROVEN LIVE:** side-effect-free C++ A\* over 21 loaded navmeshes solved a 14-hop, 15-waypoint, 2,396-unit route in **968 us**, and cleanly flagged disconnected / sky points unreachable.
    - **`combat.cover` (`combat_cover`) PROVEN LIVE:** read `CombatCoverMap` + fighting actors' `CombatProcedure` (`attack_ranged`, `attack_melee`) in **1–3 us** during a live NCR vs Powder Ganger skirmish and surfaced `Cover: in the open.` inside `npc_packet`.
    - **`player.choice` observer:** read-only `DialogMenu` (`g_tileMenuArray[8]`, `pSpeaker +0x80`, `strCurrTopicID +0x84`) wired into `world-events.ts` and `mind.ts` `heardBy()`, running cleanly with zero exceptions in `vaultstage.log`.
  - **First live 3v3 choreographed firefight (`HP=5000` real-damage tabulation, 2026-12-08 22:18):**
    - 38 s, 3 phases (Hold Line -> NCR-3 Left Flank along `nav_path`-verified 698 u corridor -> Push & Fallback), 0 real deaths, 148 `world.hit` bullet impacts, 10.9:1 NCR damage ratio (`1,112.2` vs `101.5`; flanker took `0.0` dmg). Confirmed xNVSE `world.fire` doesn't fire for NPCs (`world.hit` + `world.noise` do).
    - **Found & fixed F10 crash:** stray shots killed the invisible player body standing in the crossfire, and toggling F10 back crashed in `PlayerCharacter` (`0x008B0290`, logged in `engine-facts.md`). Fixed `camOverhead` / `camLeap` in `tower/src/server.ts` with `player.SetGhost 1/0` + dead-body `Resurrect 1` guard before `tfc`.
  - **Controlled equalized firefight A/B Trial 1 + `MarkForDelete` AI-thread UAF discovery (2026-12-08 22:47):**
    - Equalizing both sides (`WeapNVServiceRifle`, `Guns 50`, `HP 5000`): `BASELINE #1` ratio **`1.42x`** (`563.9` vs `396.7`), `FLANK #1` ratio **`2.70x`** (`431.2` vs `160.0`; `NCR-3` hit **`2 u`** of the flank marker, moved `2,000 u`, cut squad damage taken by 60%).
    - Deleting 6 actors + 7 XMarkers between trials crashed `AILinearTaskThread 1` at `0x009938BA` holding a deleted `XMarker` (`0x401CED00`). Updated `firefight-ab.mjs` to **reuse a fixed actor/marker pool across all 6 trials with zero `MarkForDelete`** — huge stability rule for Living Mojave too!
  - **6-trial pooled firefight A/B PASSED 6/6 with ZERO crashes (2026-12-08 23:06, `wiki/spikes/B-01-runs/2026-12-08-firefight-ab.json`):**
    - Fixed 6-fighter + 7-marker pool + `player.SetGhost 1` ran 6 interleaved `ABABAB` 25 s firefights (3m 25s) with **0 crashes, 0 player deaths, 0 friendly fire, clean pool park**.
    - Equalized Service Rifles + Guns 50 in open desert (no cover): **Arm A (Hold)** mean `560.1` PG dmg / `239.0` NCR dmg (**`2.34×`**) vs **Arm B (Open-Field Left Flank)** mean `410.2` PG dmg / `268.2` NCR dmg (**`1.53×`**). Two clear mechanics exposed: Armor DT (`~4.1` vs `~19.5` dmg/hit) and sprinting-fire-uptime penalty when there's no enemy cover to bypass (`28.7 -> 18.3` hits).
  - **Next (ADR-006 Step 4 — Living Mojave Vertical Slice):** stage the Prospector Saloon interior (F10/F11 cutaway already proven) with 2-3 bound member NPCs having autonomous NPC-to-NPC banter (`heard_speech` + 60 Hz subtitles + gestures), a Crisis Vote / Faction Shakedown (`1`/`2`/`3`), and a simple AI Radio DJ sting, then Thorn Rookie Combine, then Exterior Sieges.

## 2026-12-09 (evening): AI Studio Part 2 archived & grounded; pivoting focus to firefight polish
- Archived Turns #12–#23 of the Google Drive AI Studio chat (`1a--Cs_KITkmA1vvPgqooSbBtEwK7mAy7`) into append-only [`../raw/2026-12-09-aistudio-eval-part2.md`](../raw/2026-12-09-aistudio-eval-part2.md).
- Wrote [`review-2026-12-09-aistudio-part2.md`](review-2026-12-09-aistudio-part2.md) preserving the rough insights **as backlog (not an ADR-006 pivot)** grounded against `d7cbd4a`:
  - Two-Speed "Passive Gaming" (headless SQLite sim + time-dilated 3D soundstage + compile-once JSON Directive Compiler + Username-Indexed VODs), noting our Dec 8 zero-`MarkForDelete` pooled cast directly validates the soundstage model.
  - Frictionless onboarding (`⚡ Standing Order Triggered` 5 s broadcast card, Rule of 3 HUD, 4-rung Chat→Web ladder, zero-login browse + 3 presets + 1-use free Drifter test drive, Day-2 Recap Return Rate North Star).
  - Multi-species Silhouette Roster (Ghouls Day-1 parity; Robots & Super Mutants/Nightkin already readable as `0x3C` `ACRE` in `VaultStage 0.8.0` but needing `direct.ts` probes before full direction; 1-of-1 Apex Deathclaw exterior/Thorn only).
  - 3-Tier Mojave Scale (Macro Graph + 5–7 seasonal soundstages + Frontier nodes; 3 s Animated Pip-Boy Map wipe + A/B Dual-Stage switching, which also neutralizes our Dec 6 far-`MoveToCell` crash risk).
- **Immediate focus (host, 2026-12-09):** live **firefight polish** on the running game — equalized cover-rich A/B (testing whether real `nav_cover` + `combat_cover` makes flanking beat holding), tactical choreography / silhouette readability, and reusable pooled firefight tooling in Tower.
- **Track 1 — Cover-rich mirror-match firefight A/B PASSED 6/6 with ZERO crashes (2026-12-09 21:04, `wiki/spikes/B-01-runs/2026-12-09-firefight-cover-ab.json`):**
  - Arena: Cluster A Ruined Compound (`cell -14, -5`, around `-56900, -19100`, already loaded — 0 vanilla NPCs/creatures/doors; `WestSideBuildingTopDES04/05/08` + `Car03HulkBodyStatic`; verified frontal crouch cover blocked vs wide-open East Flank enfilade via `GetP2PRayCastRange`).
  - Fixed 6-fighter + 7-marker pool (**zero `MarkForDelete`**, now **12/12 clean** across both A/B runs), `player.SetGhost 1`, `cam_overhead` (`up 2200, back 1550, pitch 55, fov 38`), `RemoveAllItems` + 10.0 DT mirror armor (`ArmorNVNCRTrooper` vs `ArmorLeatherReinforced`), `SetCombatStyle CSNCRTrooper` (`take_cover = 100`, eliminating `VarPowderGangerAll`'s `CSRaiderMelee` `take_cover = 0` confounder).
  - **Results (3 trials/arm, 30 s/trial, `ABABAB`, 0 crashes, 0 FF, 0 stray hits):**
    - **Arm A (Frontal Hold):** mean PG dmg `149.8` (`23.7` hits) vs NCR dmg `102.6` (`26.0` hits), ratio **`1.46×`**, `NCR-3` `12.7` hits / `0.8` dmg taken.
    - **Arm B (East Flank + Plant into Guard at `mFlank`):** mean PG dmg **`269.5`** (`47.7` hits, **+101% hits / +80% dmg**) vs NCR dmg `190.3` (`56.3` hits), ratio **`1.42×`**, `NCR-3` reached `16–96 u` of `mFlank` in `8.1–12.3 s`, landed **`30.3` hits** (`2.4×` Hold!) and drew `121.7` return dmg — breaking the cover stalemate wide open (total combat tempo **2.1× higher**, `49.7 → 104.0` hits/trial; opposite of open-desert flanking where hits dropped -36%).
  - **Three clean engineering catches for Run 2:**
    1. `PG-2` (`FF00133A`) never entered combat (`procs: {}`, `0` hits in all 6 trials — placed directly on the car-hulk nav edge without `StartCombat`), making it 3v2. Fix: offset 80 u back from the car hulk + explicit `StartCombat` for all 3 pairs.
    2. `SetAV Guns 50` read live as `46` (NCR) vs `36` (PG) due to base/tag offsets (`5.8` vs `3.3` dmg/hit at 10 DT). Fix: use `ForceAV Guns 50` after SPECIAL setup for exact `50 vs 50`.
    3. `CombatCoverMap` reserved live cover (`reserved_count = 1`, `meanCoverReserved = 0.98` in `HOLD #2` where total hits plunged to 13!), yet every actor's reported procedure stayed `attack_ranged` (`0` ticks of `be_in_cover`) — likely because `DefaultGuardLinkedRef*` (`Defensive Combat` + `Continue During Combat`) overrides `CombatGoalUseCover`, or `be_in_cover` runs on a non-Guard package. Worth a 1-trial no-guard vs guard check in Run 2!
- **Run 2 setup crash at `21:24:03` (recorded in `engine-facts.md`):** vanilla heap-0 `0x00AAA60A` (`MemoryHeap`, `NiSkinData`/`NiGeometry`) hit right on `FF00134B.RemoveAllItems` (`0.00 s`) immediately after firing 6 off-camera `PlaceAtMe` calls in 274 ms in the same ~2 h session. Hardened `firefight-cover-ab-v2.mjs` with 250 ms spawn spacing + 600 ms settle before `RemoveAllItems` and fast-fail on stage disconnect.
- **Run 2 fresh-boot silent exit at `21:31:54` (recorded in `engine-facts.md`):** moving the player from `cell -14,-4` into `cell -14,-5` with only a 400 ms sleep (no `game_settled`) and then `SetPosEx`-ing an `XMarker` south across the `-20480` cell boundary into `cell -14,-6` (`-20542.9`) exited silently on the 3rd `PlaceAtMe XMarker`. Fixed: added `game_settled` wait after moving into `cell -14,-5`, pulled `STAGE.pg` inside `cell -14,-5` (`y = -19957..-20050`, still 250–350 u off-camera at `fov 34`), removed redundant `GetPointInNavMesh` spam, and added 80 ms marker pacing.
- **Scouted cell-centered cover arenas across the Mojave (`21:55`):** scanned all 321 gentle cover-bearing exterior cells in `FalloutNV.esm` for baked center `NAVM` cover triangles and `3×3` cell-ring residents. Top pick **Arena A (`cell 0, 19`, East Vegas Parking Lot & Pipe Terrace, `2246, 79908, 4341`)**: table-flat (`relief 17` within 800 u), `1,850–2,246 u` single-cell margin on all 4 sides, **24 live cover spots** around two horizontal wrecked cars (`Car03` / `Car01`) + stone retaining wall + chain-link fence, and 0 nearby actors/creatures. Host marked overhead F11 shot (`raw/camera-marks/20261210T030948-Wilderness.jpg`).
- **Arena A setup crash at `22:17:19` (recorded in `engine-facts.md`):** `AI Linear Task Thread 2` at `0x0056F989` (`TESObjectREFR::FindReferenceFor3D` <- `FOIslandActivationListener`, 36 loaded cells after 97k u `player_goto`), hitting **0.04 s after `GetPointInNavMesh` + `player.PlaceAtMe XMarker`** — the exact same 0.04 s signature as `21:31:54`! Removed ALL `GetPointInNavMesh` calls from `firefight-arena-a-ab.mjs` and trimmed markers to 9 (2 off-camera stage + 6 tactical + 1 flank).
- **Arena A 6-trial mirror-match A/B PASSED 6/6 with ZERO crashes (`22:34`, `wiki/spikes/B-01-runs/2026-12-09-arena-a-ab.json`):**
  - Clean 25-cell Arena A bookmark save (`cell 0, 19`, `2246, 79908`), zero `GetPointInNavMesh`, zero `MarkForDelete`, off-camera North/South spawn & natural jog-in behind the two wrecked cars (`Car03` / `Car01`), exact verified parity (`10/10` DT, `50/50` Guns via `ForceAV`, `CSNCRTrooper`, 6/6 fighting every trial), free PG AI (no Guard lock). Now **18/18 clean trials** across all three 6-trial batteries!
  - **Results (`ABABAB`, 3 trials/arm × 30 s, 0 crashes, 0 FF, 0 stray hits):**
    - **Arm A (Frontal Hold):** PG dmg `307.4` (`59.3` hits, `5.2` d/h) vs NCR dmg `338.8` (`60.3` hits, `5.6` d/h) → **`0.91×`** (near-exact 1.00× baseline symmetry!).
    - **Arm B (Solo Exposed East Flank):** PG dmg `289.0` (`58.0` hits) vs NCR dmg `511.7` (`72.7` hits) → **`0.56×`** (`NCR-3` took **`418.0` dmg** = **82% of all NCR damage**, focus-fired by free-AI PG in the open lane!).
  - **Cover proved huge in real physics (`5×–8×` damage reduction):**
    - `CombatCoverMap` reserved **`2–4`** live cover spots simultaneously (peak `4`, mean `1.8–2.6` vs `0–1` under Guard lock).
    - Behind hard wrecked-car cover: `NCR-2` (`Car03`) averaged just **`32.1` dmg/trial** (`7.0` hits taken vs `18.2` dealt = `2.6×` trade!), `NCR-1` (retaining wall) `59.5` dmg/trial, `PG-1` (`Car01`) `61.0` dmg/trial — vs **`250–418` dmg/trial** for `NCR-3` in the open East lane!
  - **Engine note (`combat.cover`):** `CombatCoverMap` `reserved_count` jumped to `3–4` live, while `m_pkCurrentProcedure` reported `attack_ranged` on 1,795/1,795 samples (ranged combat AI uses `CombatCoverMap` directly inside `attack_ranged`).

## 2026-12-10 (evening): Firefight polish Items 1–3 DONE (High-Ground A/B, Roles & Species Probe, `tower/src/firefight.ts`)
- **Item 1 — Arena A High-Ground Terrace Flank A/B PASSED 6/6 clean (`2026-12-10-arena-a-highground-ab.json`, 4m 37s, `24/24` cumulative clean trials):**
  - Mirror parity (`10/10` DT, `50/50` Guns): Arm A (Frontal Hold) repeated yesterday's baseline (`0.90×`, `403.8` vs `448.3` dmg, `covMap max = 4`).
  - Arm B (`NCR-3` on `+86 u` West terrace `1986, 80033, 4426`): cut `NCR-3` damage taken **-40%** (`297.9 -> 178.1`, just `45.5` in Trial 2 where NCR hit **`2.03×`** and `covMap max = 5`), with parapet clipping in Trial 3 pulling the 3-trial mean to `0.70×`.
- **Item 2 — Mixed Roles (2A) & Multi-Species Silhouettes (2B) PASSED cleanly (`2026-12-10-arena-a-roles-species.json`, `27/27` clean trials, 0 crashes):**
  - Reused Item 1's 6 human fighters (zero extra human spawns): Terrace Marksman (`WeapNVMarksmanCarbine`) went **`26` hits dealt vs `2` taken (`6.6` total dmg)** and LMG Heavy behind `Car03` went `51h` dealt vs `28h` taken; Riot Shotgun Breacher landed `0` hits on an open charge (`Guns 50` / range limit).
  - Live `0x3B` / `0x3C` species probe (`CampSearchlightGhoul`, `VStreetSecuritron`, `CrSuperMutant1GunB`): all 3 read cleanly in `scene.snapshot` (`5000/5000`), `combat.cover` (`attack_ranged`), and 60 Hz `line.follow`; **Super Mutant (`0x3C`) walked `461 u` off-camera to `16 u` of mark** on `DefaultPatrolDuringCombatWeaponDrawnRun` while **Securitron (`0x3C`) stayed put (`distMoved 0`)**; mixed species fought each other until aligned with `RemoveFromAllFactions` + `AddToFaction` (logged in `engine-facts.md`).
- **Item 3 — Productized into Tower (`tower/src/firefight.ts`, `tower-tools.ts`, `server.ts`, `tower/test/firefight.test.ts`):**
  - Built zero-`MarkForDelete`, zero-`GetPointInNavMesh` `FirefightManager` with `ARENAS.arena_a`, 7 loadouts, 4 presets (`hold`, `high_ground`, `east_flank`, `mixed_roles`), timed phase maneuvers + arrival planting, faction alignment, immortal HP tabulation, `world.hit` + `CombatCoverMap` telemetry, and JSON persistence (`tower/data/firefights/`).
  - Exposed 4 new MCP tools (`firefight_status`, `firefight_run`, `firefight_result`, `firefight_park` -> **59 MCP tools** total, verified live on restarted Tower). All offline checks pass (`tests/check.sh`).
- **First Live-Rounds Canonical 4v4 Firefight (`firefight_run { preset: "canonical_4v4" }`, `immortal: false`, 2026-12-10 22:09, 0 crashes):**
  - Added per-fighter canonical stat/gear overrides (`hp`, `guns`, `per`, `agi`, `end`, `weapon`, `ammo`, `armor`), real death/kill-credit tracking, early wipe termination, `Resurrect 1` pool reuse, and `south_4` / `pg_south_w` marks on `arena_a`.
  - **Match 1 (`ff-1-numq`, 60.4 s, `CoverMap max = 4`, 0 FF, 0 stray):** NCR Patrol (`385` HP, avg Guns `55.5`, 10 DT) vs Vault 19 Convict Crew (`395` HP, avg Guns `57.5`, avg 9.5 DT) -> **Convicts won 3 survivors to 1** (`Eddie 'Iron'` 111/130 HP + `Machete Pete` 44/95 + `Buster` 12.5/85 vs lone survivor `Cpl. Vance` 14.3 HP pinned on the high terrace!). Kills: `Eddie 'Iron'` killed `Pvt. Ramirez` @7.4s; `Buster` (`.44` Trail Carbine, 9 hits) killed `Pvt. Reyes` @7.4s and `Pvt. Hollis` @18.6s.
  - **Caught & fixed walk-in early-fire bug:** hostile factions opened fire during the 5.5 s approach before `t=0`, killing `Slick Tommy` (`6` DT) before the bell and chipping `Vance`/`Hollis`. Added `SetGhost 1` during walk-in -> `SetGhost 0` + `RestoreAV Health` at `t=0` so all 8 fighters enter every live-rounds match at 100% HP.
- **4-Match Canonical 4v4 Live-Rounds Series PASSED 4/4 clean (`2026-12-10-canonical-4v4-series.json`, 4m 55s, `31/31` cumulative clean trials, 0 crashes, 0 FF, 0 stray):**
  - Moved `Cpl. Vance` onto ground-level free AI (`ncr_wall`); `SetGhost 1 -> 0` fixed walk-in damage 100%.
  - Outcomes: M1 1v1 Draw (`60.5s`, Vance vs Machete Pete), M2 1v1 Draw (`60.5s`, Ramirez vs Eddie 'Iron'), M3 **Convicts wipe NCR in `21.2s`** (Machete Pete 63/95 HP lone survivor; early wipe-stop worked!), M4 **NCR shuts out Convicts in `34.3s`** (`0` dmg taken, Vance/Hollis/Ramirez all full HP).
  - **Caught & fixed `Resurrect 1` pool-reuse quirk (`engine-facts.md`):** `Resurrect 1` failed on dismembered corpses (`Slick Tommy`) and got interrupted by immediate `SetPosEx` (`Reyes`/`Buster` alternating dead/alive across consecutive matches). Switched `firefight.ts` to bare `Resurrect` (instant full rebuild) + 250 ms settle.

## 2026-12-11 (evening): "Born Under the Atom" Wasteland Zodiac & 3-Layer Battle Experience wired to SQLite memory
- **Host direction:** connect combat to persistent memory so fighters don't just log dry sensor events — they *experience* battle with thoughts, feelings, and distinct personalities driven by a Fallout wasteland spin on astrology/Myers-Briggs (**"Born Under the Atom"**, using Mojave wasteland creatures as the 12 signs).
- **Layer 1 — Wasteland Zodiac & Deterministic Combat Affect (`tower/src/persona.ts`, `tower/test/persona.test.ts`):**
  - 12 Mojave creature signs (*Deathclaw, Bighorner, Radscorpion, Cazador, Nightstalker, Gecko, Brahmin, Coyote, Yao Guai, Mantis, Bloatfly, Lakelurk*), each with an isotope, archetype, speech voice, and 4 numeric weights (`courage`, `temper`, `empathy`, `bravado` in `-2..+2`), plus deterministic `signFor(charId)` fallback.
  - Pure `computeAffect(sign, state)` translates live HP, crippled limbs, incoming/outgoing hits, kills, cover state, and squad losses into `stress` (0–100), `morale` (0–100), primary `emotion` (`steady`, `wired`, `rattled`, `panicked`, `furious`, `bloodlust`, `grieving`, `cornered`, `cold`, `triumphant`, `grim`), and a somatic summary (`ADR-002`: code measures, model voices).
  - Pure `detectCombatBeat(...)` triggers high-salience mid-battle moments (`last_stand`, `squadmate_kia`, `wounded_critical`, `crippled`, `scored_kill`) capped at `<= 2` per fighter with a 6.5 s cooldown so combat stays vivid without LLM spam.
- **Layer 2 — Persistent Persona, Mood, Thoughts & Journals (`tower/src/memory-db.ts`, `tower/src/mind.ts`, `tower/test/memory-db.test.ts`):**
  - Added safe idempotent SQLite migration (`PRAGMA table_info(characters)`) adding `sign`, `bio`, `voice`, `mood` columns to `characters` without touching existing rows.
  - Added `setPersona`, `setMood`, `recordThought`, `recordReflection`, and `personaBlock`; wired `persona` into `mind.ts` `packet()`, `speech.ts` (now saving thoughts to SQLite), `npc_packet`, `npc_mind`, and `npc_character` (`op: "persona"` and `op: "signs"`).
  - Added `reactCombatBeat()` (fast mid-battle reaction) and `reflectBattle()` (post-battle first-person survivor journal + carry-over mood + relationship shifts) in `tower/src/mind.ts`.
- **Layer 3 — Firefight Runner Integration (`tower/src/firefight.ts`, `tower/src/server.ts`, `tower/src/tower-tools.ts`, `tower/test/firefight.test.ts`):**
  - Assigned durable `charId`s, 8 distinct Wasteland Signs, and 1-line bios to the `canonical_4v4` cast (*Vance `<Bighorner>`*, *Hollis `<Brahmin>`*, *Ramirez `<Coyote>`*, *Reyes `<Gecko>`* vs *Eddie 'Iron' `<Deathclaw>`*, *Machete Pete `<Nightstalker>`*, *Slick Tommy `<Cazador>`*, *Buster `<Radscorpion>`*).
  - Wired non-blocking mid-battle beats (`lines.show` in ms — also fixed an existing `secs` vs `ms` bug on opening/phase callouts! — + `charMem.recordThought` + `firefight.beat` SSE events), KIA `recordDeath`, and parallel post-battle `reflectBattle` -> `charMem.recordReflection` (`experience: true` by default on `firefight_run`, `false` for pure mechanical A/B runs).
  - **Live OpenRouter audition (`openai/gpt-6-luna`, 1.1–1.8 s/call):** same `25/100 HP` crippled-arm bullet produced distinct voices — Reyes (`<Gecko>`, `panicked`) gasped *"Oh God, my arm—keep breathing, Reyes, just keep breathing"* / shouted *"Vance, I'm hit! I'm bleeding!"*, while Eddie 'Iron' (`<Deathclaw>`, `furious`) snarled *"That shot bought you nothing but a closer look at my teeth."* / shouted *"Keep shooting, Vance—I'm still coming."*
- **Non-Cookie-Cutter SPECIAL, Trait, Skill & Perk Packages (`tower/src/builds.ts`, `tower/test/builds.test.ts`):**
  - Built **36 Sign × Aspect packages** (3 distinct Callings/Aspects per Wasteland Sign, spanning at least 2 different combat domains per sign so no sign is boxed into one weapon class).
  - Every Trait (`10` base-game traits) and Perk (`54` perks) EditorID was verified directly against `FalloutNV.esm` (Steam 1.4.0.525).
  - `rollBuild(sign, charId, { aspect, level })` starts from the sign's canonical 40-point SPECIAL center + zero-sum aspect shift + deterministic zero-sum organic jitter (`±1` swaps), applies real FNV trait modifiers (`SmallFrame` `+1 AGI`, `GoodNatured` `+5/-5` skills), computes all 13 skills via the real FNV formula (`2 + 2*SPECIAL + ceil(L/2) + 15*tag + levelGrowth`), and unlocks 2–3 perks by level.
  - Auto-migrated `build TEXT` JSON column onto `characters` in `memory-db.ts` (`ensureBuild`, `setBuild`), injected Calling/Traits/Skills/Perks into `personaBlock()` for `mind.ts`, wired SPECIAL & combat skills into `firefight.ts` (`canonical_4v4` fighters each assigned their matching Sign × Aspect), and added `op: "packages"` and `op: "roll"` to `npc_character`.
- **4v8 Caravan Ambush Scenario ("The Heavy Run") built in Tower (`tower/src/firefight.ts`, `tower/src/persona.ts`, `tower/test/firefight.test.ts`):**
  - Added first-class **`staging: "in_place"`** mode (places all actors directly on natural road/ambush positions while `SetGhost 1` + `Aggression 0`, plays `openingExchange`, then ignites — zero pop-in and zero forced off-camera run-in; transitions handled in post).
  - Added **`nonCombatant`** asset tracking (2 live Pack Brahmin: `CrBrahminPackA` "Bessie" + `CrBrahminWater` "Dusty" excluded from `StartCombat`/wipe math/journals, with new `brahmin_hit` & `brahmin_kia` combat beats in `persona.ts`), per-actor **`inventory`** (`AddItem` caps/meds/chems/cargo), **`helmet`**, **`combatStyle`**, and deduplicated **`privateMemory`** intrigue seeding.
  - Added `ARENAS.highway_93` (`cell 9, 6`, Boulder City / 188 Trading Post corridor, `0` vanilla NPCs/creatures) and `preset: "caravan_ambush"` — 4 Crimson Caravan Guards (2 women, 2 men: Carla Mercer `<Bighorner>`, Darius Cole `<Brahmin>`, Mina Reyes `<Coyote>`, Toby Marsh `<Gecko>`) + 2 loaded Pack Brahmin vs 8 Great Khans (2 leaders, 3 skirmishers, 2 melee/chem rushers, 1 ridge spotter) with layered Freeside debt / rad-sickness / stolen-manifest / pocket-Geiger intrigue.
- **Next:** boot FNV, `player_goto` Highway 93 (`cell 9, 6`, `38912, 26624`), snap 1 overhead F11 frame to fine-tune the road/rock ambush marks, make a clean bookmark save, and run `firefight_run { preset: "caravan_ambush", experience: true }` live!
- **Highway 93 Live Scouting & First 2 Live 4v8 Caravan Ambush Runs (2026-12-11, `0` crashes, `14` actors + `15` markers):**
  - Landed dead center on `WastelandRoadJogWaveRight01` (`38912, 26624, 5076`, `0` vanilla NPCs/creatures/doors within 5,000 u) flanked by `ElectricityPylon01` and `+35–48 u` elevated south canyon rocks (`NVNRockCanyon12/13/14`); snapped all 14 marks to exact live ground heights (`14/14` reachable in `nav_path`).
  - **Run #1 (`ff-1-z230`) diagnostic catches (all fixed immediately):** (1) vanilla hostility killed all 4 Caravan Guards + `Nyx` *during* the 14-actor spawn/loadout loop -> fixed by applying `SetGhost 1` + `Aggression 0` + `StopCombat` inside `ensureActor()` on the millisecond of spawn/enable; (2) Khans thought Bessie was *their* brahmin in journals -> fixed by adding `sideAName`/`sideBName` and explicit `allies`/`enemies` rosters to `reflectBattle()`; (3) stale `lastAlliesDead` fired phantom `@1.3s` `squadmate_kia` beats -> initialized from starting deaths at `t=0`; (4) wired built-in automatic cinematic screenshot capture (`01-staged`..`06-aftermath` -> `tower/data/firefights/<id>-shots/`) right into `FirefightManager`.
  - **Run #2 (`ff-1-omhn`, `76.2 s`, `0` crashes, `0` FF, `0` stray, `201` noise bursts, `6/6` cinematic screenshots captured!):**
    - **Crimson Caravan won 3 guards to 1 Khan (`3.64×` dmg ratio, `175.4` vs `638.2` dmg):** `Mina Reyes` (`<Coyote>`, `.44` Trail Carbine, the unwitting Freeside pawn!) went nuclear with **5 kills** (`Corvus @4.9s`, `Jett @13.5s`, `Vex 'Red-Eye' @15.1s`, `Crusher @21s`, `Rhea @23.8s`); `Carla Mercer` (`<Bighorner>`) scored **2 kills** (`Kip @3s`, `Nyx @12.2s`); `Darius Cole` (`<Brahmin>`) fell `@11.1s` to `Rhea`; lone Khan survivor `Sable` (`36.2/80 HP`) killed both Pack Brahmin (`Dusty @1.9s`, `Bessie @4.9s`). Lore inventory `use_combat_item` procs fired live (`Crusher`, `Corvus`).
    - **6 concrete self-improvement catches from inspecting the 6 captured frames + journals:** (1) `03-first-blood.jpg` caught 4 simultaneous `brahmin_hit` overhead subtitles piling on top of each other -> need 1-speaker-per-shared-event + global subtitle spacing; (2) `01-staged.jpg` showed `Bessie` & `Dusty` spawned `76 u` apart slightly overlapping -> spread `180–200 u` along the diagonal highway; (3) `Dusty`/`Bessie` got burst down in 1.9–4.9 s at `0 DT / 160 HP` -> give pack barding (`280 HP / 4 DT`); (4) `Toby Marsh` (`WeapLaserRifle`, `EnergyWeapons`) landed `0` hits (`G11`) and Khans melted too fast to `.44` Trail Carbine (`5 DT`) -> boost Khan armor/HP slightly + Toby `EnergyWeapons 50`; (5) `privateMemory` secrets got edged out of `recallLines(..., 6)` by combat beats, so survivor journals didn't yet surface the Freeside leak / Accuser's Dilemma -> pin `kind = 'secret'` lines into `reflectBattle()`; (6) twilight lighting + leftover decals -> test daytime golden hour (`Set GameHour to 16`) on a clean Highway 93 bookmark save.
  - **All 6 QoL fixes + Run #3 Crash Stability Upgrade built & tested:**
    - Implemented 1-speaker-per-shared-event dedup + Subtitle Director (`>= 2.8 s` same-side / `>= 1.4 s` global HUD gap), `charMem.secrets()` pinned into `reactCombatBeat()` & `reflectBattle()` for the Accuser's Dilemma, 243 u diagonal Pack Brahmin spacing + `280 HP / 4 DT` barding, `EnergyWeapons 58` on Toby + sturdier Khans (`90–130 HP`, `ArmorNVGKArmored`/`ArmorNVGKSoldier`), golden hour (`gameHour: 16.5`), and automatic `diagnoseRun()` + `<runId>-report.md` Markdown self-improvement reports.
    - **Caught & fixed Run #3 setup crash (`0x00AAA62E` heap-0, `106,100` blocks after 42 actors spawned across 2 Tower restarts in the same 5-hour session, logged in `engine-facts.md`):** persisted `FirefightManager`'s actor/marker pool to `tower/data/firefights/pool.json` (keyed by `bootId`) so Tower restarts NEVER spawn duplicate actors again, and cut `in_place` XMarkers from `15` down to `1` single anchor marker.
  - **Next:** reboot FNV, `player_goto` Highway 93 (`38912, 26624`) and make a clean bookmark save (25 cells), then fire **Run #3 (`caravan_ambush`)** in golden hour to inspect the spaced brahmin, clean subtitles, balanced 4v8, and Accuser's Dilemma survivor journals!
  - **Run #3 (`ff-1-49r1`, clean Highway 93 bookmark save `boot 6d3af4a8`, `19.9 s`, `0` crashes, `0` FF, `0` stray, `1` anchor XMarker + `pool.json` persisted!):**
    - **Great Khans won `4–0` in `19.9 s` at a razor-thin `1.04×` damage ratio (`445.0` vs `461.3` dmg) — AND captured BOTH Pack Brahmin alive (`Bessie 235.7/280`, `Dusty 232/280`, `8 DT` with barding)!**
    - **100% of all 12 combatants landed live hits (zero 0-hit fighters!):** `Toby Marsh` (`EnergyWeapons 58`) jumped from `0h -> 4h` before `Nyx` dropped him (`@5.8s`, `Nail Board`, `1` kill); `Crusher` landed `3` machete hits; `Mina Reyes` racked up **4 kills** (`Kip`, `Corvus`, `Sable`, `Crusher`) before `Rhea` dropped her (`@12.9s`, fulfilling Rhea's `@3.5s` shout *"Mina—your name's next on my ledger"*); `Carla Mercer` fought a `@12.9s` `last_stand` (`stress 96, morale 10`) before `Jett` ended it (`@16.4s`).
    - **Emergent faction intrigue worked:** `Rhea` (`<Radscorpion>`) developed `-8` resentment toward `Vex 'Red-Eye'` (*"Vex's Freeside tip got us here... I'll remember who chose to spring the trap, and who left us exposed"*) while `Vex` (`<Deathclaw>`) gained `+8` respect for `Rhea` (*"Rhea brought Mina down after I called her out; I respect the shot"*), and `Jett` (`<Cazador>`) grew `-4` uneasy about the Freeside informant!
    - **Report generated automatically:** `tower/data/firefights/ff-1-49r1-report.md` (pool parked cleanly; skipped shots only because Antigravity was focused on the other monitor).
  - **Run #4 (`ff-2-7bae`, `23.5 s`, `0` crashes, zero-spawn pool reuse) & Dual-Monitor Capture Unlock (`tools/cam-shot.ps1`):**
    - Great Khans won `7–0` (`0.65×`), BOTH Pack Brahmin survived (`146.1/280`, `154.5/280`), `Crusher` & `Corvus` fired `use_combat_item` 14 & 12 times, and `Mina Reyes` remembered Rhea killing Darius from prior SQLite memory (*"damn it, Rhea, you're gonna pay for that"*).
    - Upgraded `tools/cam-shot.ps1` with a 5-point `WindowFromPoint` unobstructed-window check so `OneTweak` borderless FNV captures cleanly at 60 fps even while Antigravity is focused on another monitor; added `shownOnHud` tracking to `FirefightBeat` so `diagnoseRun()` checks actual HUD-displayed shouts instead of suppressed background lines.
  - **Run #5 (`ff-1-awyx`, `30.7 s`, `0` crashes, zero-spawn `pool.json` reuse AFTER a Tower restart, `Diagnostics: clean (no warnings)`!, `6/6` golden-hour frames captured & visually verified!):**
    - **Outcome:** Great Khans won `5–0` at a **`0.91×`** damage ratio (`445.0` vs `407.2` dmg, `0` FF, `0` stray, `110` noise). BOTH Pack Brahmin captured alive (`Bessie 81.1/280`, `Dusty 218.8/280`).
    - **Combat highlights:** `Toby Marsh` (`<Gecko>`, Laser Rifle, `EnergyWeapons 58`) landed **`7` hits** and killed `Jett` (`@17.6s`), holding out alone for 12 s before `Sable` dropped him (`@26.7s`); `Crusher` (`<Yao Guai>`, Machete) killed `Carla Mercer` (`@14.7s`, 0 dmg taken); `Mina Reyes` (`<Coyote>`) killed `Corvus @2s` and `Kip @4.2s` before `Rhea` dropped her (`@14.1s`).
    - **Visual proof (`tower/data/firefights/ff-1-awyx-shots/01-staged.jpg`..`06-aftermath.jpg`):** crisp golden-hour highway (`16:30`), Pack Brahmin cleanly separated ~243 u apart on the asphalt (`01-staged.jpg`), zero HUD subtitle overlap (`02-opening.jpg`, single `"Cover Dusty! Hold the line!"` in `03-first-blood.jpg`, single `"Stay down, Toby!"` in `06-aftermath.jpg`), live golden tracer streaks across the asphalt (`03-first-blood.jpg`, `04-midfight.jpg`), and emergent Khan faction friction in the survivor journals (`Rhea` `-8` & `Sable` `-5` vs `Vex 'Red-Eye'`, while `Vex` gave `Rhea` `+10` for dropping Mina).
    - **Minor tuning notes from Run #5:** (1) Great Khans have won 3 straight after the armor/HP bump (`1.04×`, `0.65×`, `0.91×` — close, ~65/35 Khan-favored because 8 fighters focus-fire Darius at `@2.5–4.9s`); bumping Darius to `ArmorCombat` (`15 DT`) or Guards `+15 HP` would hit ~50/50 and surface **Caravan-victory Accuser's Dilemma** survivor journals (Carla & Toby vs Mina); (2) `Bessie` read `0 DT` on reuse while `Dusty` read `8 DT` — worth re-asserting `ForceAV DamageThreshold` on pool reuse if a brahmin stays alive across runs.
    - **Report:** `tower/data/firefights/ff-1-awyx-report.md` (pool parked cleanly in `tower/data/firefights/pool.json`).
  - **Run #6 (`ff-1-n0wt`, `17.7 s`, `0` crashes, `0` new actor spawns, `Diagnostics: clean (no warnings)`!, `6/6` frames verified!):**
    - **Off-camera East road march + staggered Khan intercept (`tower/src/firefight.ts`):**
      - Moved pooled actors to off-camera `stagePos` *before* `Enable` (`ensureActor()`), eliminating any 1-frame on-camera pop-in.
      - Added `approachPkg: "walk" | "run"` (`DefaultTravelToLinkedPackage64` vs `DefaultPatrolDuringCombatWeaponDrawnRun`) and `approachDelaySec` (`SetRestrained 1 -> 0`) + mid-approach `duringApproach` dialogue and automatic `approach` / `intercept` frame captures.
      - Live-measured `CrBrahminPackA` (`Bessie`, `0x3C` `ACRE`): walks smoothly along the asphalt road at **`~58 u/s`** on `DefaultTravelToLinkedPackage64` and gallops at **`~200–240 u/s`** on `DefaultPatrolDuringCombatWeaponDrawnRun` (logged in `engine-facts.md`).
      - **`01-approach.jpg` & `02-intercept.jpg` visual proof:** Caravan (Darius, Bessie & Dusty single-file, Carla, Mina, Toby) marched naturally down Highway 93 from off-camera East (viewer-side, bottom-left) with Toby's quiet road banter overhead, then all 8 Great Khans sprinted in at an intercepting angle from South (pylon) and West (roadblock ahead). Caught 3 Khans barely peeking at the extreme top/right edges during hold (`01-approach.jpg`) and immediately pushed all 8 Khan staging marks 250–360 u further out (all 8/8 `nav_path` verified, `approachDelaySec: 8.0`).
    - **Mutual mission asset valuation (`respectNeutralAssets: true` -> `SetEnemy` + `SetAV Aggression 1`):**
      - Root-caused why Khans previously executed neutral `CrimsonCaravanAnimalFaction` Pack Brahmin (`15` hits / `304.1` dmg in Run #5): `SetAV Aggression 2` (Very Aggressive) attacks *both* enemies and neutrals on sight, whereas `SetEnemy <facA> <facB>` + `SetAV Aggression 1` (Aggressive) targets **enemies only**!
      - **Live proof in Run #6:** **Bessie `280/280 HP` (`0` hits) and Dusty `280/280 HP` (`0` hits)** — both sides fought strictly over the human guards (`100%` of 12 combatants landed hits, Khans won `5–0` at `0.79×` in `17.7 s`), while real projectile collision still allows stray crossfire to wound or kill brahmin imperfectly when the fight crosses them.
    - **Report & frames:** `tower/data/firefights/ff-1-n0wt-report.md` and `ff-1-n0wt-shots/01-approach.jpg`..`06-aftermath.jpg`.
  - **Run #7 (`ff-1-2aa4`, `19.6 s`, `0` crashes, `0` new spawns, `Diagnostics: clean (no warnings)`!, `6/6` broadcast-clean frames verified!):**
    - **100% empty-edge approach verified (`01-approach.jpg`):** ZERO Khans visible on any frame edge while the Crimson Caravan marches calmly in from off-camera East (bottom-left) along Highway 93 with Toby's banter overhead; then all 8 Khans burst in at an intercepting angle (`02-intercept.jpg`) from behind the pylon and across the right-hand roadblock ahead of Darius.
    - **Live combat proof (`04-first-blood.jpg`..`06-aftermath.jpg`):** muzzle flash inside the pylon steelwork + twin golden tracers slicing across the road, two cleanly separated opposing-side shouts (`"Keep firing! Make them pay!"` / `"Carla, Toby—still with me?"`) with zero overlap, **Toby's Laser Rifle disintegrating Rhea into a glowing ash pile beside the pylon (`@12.8s`)**, and **both Pack Brahmin finishing completely untouched (`Bessie 280/280`, `Dusty 280/280`, `0` hits)** under `SetEnemy` + `Aggression 1` (`100%` of 12 combatants landed hits; Khans won `6–0` at `0.63×` with `Sable` clinging on at `5.5/95 HP`, sparking Crusher's `-18` vengeance grudge against Toby and Sable/Nyx's lingering suspicion of Vex's Freeside tip).
    - **Report & frames:** `tower/data/firefights/ff-1-2aa4-report.md` and `ff-1-2aa4-shots/01-approach.jpg`..`06-aftermath.jpg`.
