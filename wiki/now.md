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

## Waiting on the host
1. OneDrive and the game folder: exclude `OneDrive\Documents\My Games\FalloutNV` from sync before shows? (host's call)
2. Lapsed membership at rollover: coded as "treated as a candidate (retired)". Confirm.

## Next physical step
S-02 (squad fight at one vanilla location): the first game commands (`mission.load`, spawning pool NPCs with
packages, kill attribution, `mission.end`) and the first engine work that needs decomp citations. Tower-side prep
(`mission.load` / `mission.end` wiring, a stage simulator for rehearsals without the game) can go first.

## Open (ask when it matters)
Exact VR awards; how membership is read on each platform; MVP formula (coded: damage + 100 x objective actions,
survivors only, ties by kills then VR).

## Earlier
- 2026-11-22 afternoon: design simplified: missions are the show, the Vault is the lobby (see vault-rep, missions,
  vault-rooms).
- 2026-11-22 morning: ADRs accepted; FNV install checked (Steam 1.4.0.525, clean, not LAA, no xNVSE/GECK).
- 2026-11-21: repo bootstrapped from the brief review; decomp checks in [`engine-facts.md`](engine-facts.md).
