# Local review of the 2026-12-09 AI Studio continuation ("Passive Gaming", Onboarding, Species, Mojave Scale)

Source turns archived in [`../raw/2026-12-09-aistudio-eval-part2.md`](../raw/2026-12-09-aistudio-eval-part2.md) (Turns #12–#23, continuing [`../raw/2026-12-07-aistudio-eval.md`](../raw/2026-12-07-aistudio-eval.md)).

> **Framing (host, 2026-12-09):** This is **not** an ADR-006 pivot. We have plenty on our plate right now and the immediate focus stays on **firefight polish** and proving the live stage. This page preserves the rough insights from the chat and grounds them honestly against what our repo and `FalloutNV.exe` probes actually proved through `d7cbd4a`, so nothing gets lost when we are ready for these layers.

---

## 1. Reality check: what AI Studio didn't see on disk (commits `236094e..d7cbd4a`)

AI Studio could only see the GitHub landing page (`151` commits, `d7cbd4a`), not `wiki/`, `tower/`, or `stage/vaultstage/`. Several pieces it recommended are **already built or directly validated** by our Dec 8 work — and a few assumptions need local engine guardrails:

| Topic in AI Studio Part 2 | Actual local state (`d7cbd4a`, 2026-12-09) |
| :--- | :--- |
| **"Materialize only 2–20 actors from a reusable pool on the 3D soundstage"** | **Directly validated by our Dec 8 firefight work.** Deleting 6 actors + 7 `XMarker`s between trials crashed `AILinearTaskThread 1` at `0x009938BA`; switching to a fixed 6-fighter + 7-marker pool with **zero `MarkForDelete`** ran **6/6 trials clean (3m 25s, 0 crashes)**. Pooling isn't just clean architecture — it's an engine stability win. |
| **"Parse `FalloutNV.esm` directly for Mojave coordinates, items, and factions"** | **Partially built already.** `tools/esm-census.py`, `tools/places/world-map.py`, and `tools/places/map-markers.py` already parse all `16,386` exterior cells and `189` map markers from `FalloutNV.esm` (`places.md`). Extending the extractor to pull weapon/armor DT/damage and faction tables into SQLite is a small incremental job. |
| **"Track persistent character stats, memories, relationships in SQLite"** | **Foundation already live.** `tower/src/memory-db.ts` (`tower/data/character-memory.db`, `node:sqlite`) already tracks persistent `charId` profiles, death counts, nemesis scars, episodic memories, and relationships surviving `FFxxxxxx` respawns (`npc_character`). |
| **"Non-human species (`Character` vs `Creature`) inside `VaultStage.dll`"** | **Half-ready, half needs probing.** `VaultStage 0.8.0` already reads both `0x3B` (`ACHR` NPCs) and `0x3C` (`ACRE` Creatures) in `scene.snapshot` (`95 µs`) and `combat.cover` (`1–3 µs`). **Gotcha:** `tower/src/direct.ts` (`Loose*` human gestures, `EquipItem`, human furniture, `DefaultGuardLinkedRef*`) is only proven on humanoids — Robots and Super Mutants/Nightkin need a quick 1-probe check per class before promising full direction. |
| **"Full native `.lip` sync for Ghouls / no lip-sync shortcut for Robots"** | **Already settled in `ADR-006`.** We dropped in-engine lip-sync in favor of 60 Hz head-following subtitles (`line.follow`, proven live in `VaultStage 0.7.1`) + TTS/Radio DJ. The Robot/helmeted-species visual advantage still holds in close-ups, though. |
| **"Jump `FalloutNV.exe` across towns with `coc`/`MoveTo` behind a 3 s map wipe"** | **Engine caution (`engine-facts.md` Dec 6).** We observed **2 crashes in ~15 far `MoveToCell` teleports** into newly loaded exterior cells (even with nothing spawned). That makes AI Studio's **A/B Dual-Stage** idea (keeping Stage A and Stage B parked on pre-loaded sets, or loading clean bookmark saves during wipes) *much* safer than hot-teleporting one FNV process across the Mojave every 5 minutes. |
| **"Offline 30-day fast-forward sim testing"** | **Pattern already in repo.** `tower/src/sim.ts` already ran headless 200-viewer multi-stream simulations for `T-02`; the same Node harness pattern generalizes naturally to a headless Mojave sim. |

---

## 2. Preserved rough insights (backlog, not current scope)

### A. Two-Speed "Passive Gaming" & the Directive Compiler ("Behavioral Landmines")
- **Core idea:** Break the Twitch/YouTube timezone lock. A viewer tweaks their character's standing orders for 2 minutes on their phone, goes about their day, and comes back to a personalized VOD recap of what their character caused.
- **Two-Speed split:**
  1. **Headless World Sim (Tower, Node 24 + SQLite):** tracks 50–300 persistent citizens, locations, gear, grudges, resources, and armed viewer directives (`<5 ms/tick`, zero FNV memory pressure). Scores situations by **Drama Score**.
  2. **Director + Time-Dilated 3D Soundstage (`VaultStage.dll`):** picks the highest-drama incident (or neglected viewer), materializes **only the 2–20 cast needed** from the actor pool, lets real FNV combat/AI/physics decide the outcome live on camera, and writes lean deltas back to SQLite.
- **Directive Compiler (compile once, detonate for \$0):**
  - Never feed 100 raw viewer prompts into an LLM every tick.
  - At submission time, run **1 cheap structured LLM + moderation call (~\$0.001)** translating plain English into an allowlisted JSON schema of triggers/verbs our engine actually supports + a `roleplay_flavor` string, and immediately show the viewer their compiled **"Pip-Boy Standing Orders"** card (rejecting impossible requests in-character).
  - Evaluate triggers deterministically in TypeScript (`$0 / <1 ms`) until two dormant directives collide (`Drama Score` spike → stage the confrontation live, using `roleplay_flavor` only for on-camera dialogue).
- **Three design traps to remember when we build this:**
  1. **Lean Sim ↔ FNV contract:** sync only `location`, `hp`, `crippled_limbs`, `primary_weapon`, `ammo_count`, `armor`, `stimpaks`, `caps`, `status_effects`, `relationships`, and `compiled_directives` — never junk items or chair coords.
  2. **Keep live chat agency:** let background landmines ignite the spark, then run the climax in real time so live chat still votes/intervenes (`ADR-006` Crisis Votes / Roman Vote).
  3. **Anti-"Kill on Sight" griefing:** unprovoked murder tags `HOSTILE / WANTED` (triggering a Tribunal / Bounty Hunt), plus a Nerve/Cooldown budget so clever conditional traps survive longer and get more screen time than KOS.

### B. Username-Indexed VODs ("Your Time on Screen")
- **Zero video AI / OCR required:** because Tower is the Director, Tower already knows the exact cast, owners, backers, and triggered directives for every scene.
- Log one row per scene against the OBS stream/recording clock: `(vod_id, start_sec, end_sec, location, incident_type, headline, cast_usernames[])`.
- **Tier 1 (\$0 storage):** YouTube Live archives VODs free; companion site renders a per-username timeline with embedded `&t=START_SEC` deep links.
- **Tier 2 (optional local supercuts):** `ffmpeg -ss START -to END -c copy` (~0.2 s/clip, no re-encode) for shareable clips/DMs.

### C. Frictionless Onboarding (Broadcast + Companion Site)
- **Pass the 10-second mute test with `⚡ Standing Order Triggered`:** whenever a landmine fires on camera, flash a 5-second Fallout-styled card (`@VaultRat99, armed 6 hrs ago: "If anyone insults Biscuit, throw a punch"`). Explains Passive Gaming instantly without a tutorial.
- **Broadcast "Rule of 3" HUD:** (1) top-left diegetic cam stamp (`CAM 04 • PROSPECTOR SALOON • DAY 14`), (2) single-line bottom news chyron, (3) contextual vote prompt shown *only* during active votes — plus an 8-second AI Radio DJ rolling reset every 15 minutes.
- **4-Rung Ladder (Chat first → Web second):**
  - Rung 0: Watch (`⚡` pop-up / firefight).
  - Rung 1: 1-keystroke chat vote (`1`/`2` or `!back`), zero login.
  - Rung 2: Companion site **100% public browse before login** ("Catch Me Up in 20 Seconds", Live Cast Cards, Top Clips, QR code on camera wipes).
  - Rung 3: 1-click Twitch/YouTube/Discord OAuth or chat `!link` magic link — **no passwords** — plus **3 one-click directive presets** (*Opportunist*, *Ride-or-Die*, *Chaos Gremlin*) above the text box to kill blank-page anxiety.
  - Rung 4: **Free 1-use "Whisper / 1-Day Drifter" test drive** so free viewers experience their first Day-2 personalized VOD recap before ever being pitched a membership.
- **4 SQLite funnel metrics:** First-Chatter Activation, Chat-to-Web Pull, Web-to-First-Directive, and **Day-2 Recap Return Rate** (North Star).

### D. Playable Non-Human Wasteland Species (The Silhouette Rule)
- Because viewers own 3rd-person autonomous actors (no first-person viewmodels, Pip-Boy wrist rigging, or armor-mesh fitting), FNV's native `Character` and `Creature` cast unlocks a 25-year Fallout fan fantasy while solving **isometric readability** (distinct silhouettes read in 0.5 s on a phone screen):
  - **Ghouls (`Character`):** Day-1 zero-friction parity (all armor, weapons, chairs, `direct.ts`). Unique hook: rad-immunity + "Feral Drift" meter.
  - **Robots (`Creature` — Securitron, Protectron, Mr. Gutsy, Eyebot):** different survival economy (Scrap Metal + human mechanic with Repair instead of food/Stimpaks → instant faction interdependence), swappable Securitron face monitors, Eyebot PiP drone cam. *Needs live probe for `direct.ts` travel/guard packages.*
  - **Super Mutants / Nightkin (`Creature`):** towering silhouette, heavy weapons, Stealth-Boy paranoia stat, automatic NCR/BoS friction. *Needs exterior/Thorn/wide-saloon gating (no human chairs/tight doors).*
  - **1-of-1 Seasonal Apex Slot:** Intelligent Talking Deathclaw (perimeter/Thorn only, huge meat upkeep, loyalty cracks if starved) + Cyberdog mascot.
  - **Season 2+ deep cuts:** Y-17 Trauma Harness, Ghost People (humanoid rigs, masked).
- **Asymmetric politics without pay-to-win:** unlock rare species via community heists/goals (e.g., Repconn Fission Battery for a Securitron) and bake in real weaknesses (EMP for robots, hitbox/rations for mutants, melee/door limits for Deathclaw).

### E. 3-Tier Mojave Scale (Beyond Goodsprings Without Diluting Drama)
- **Two real limits on scale** (neither is CPU):
  1. **Collision density ("Game of Thrones Rule"):** 40 characters scattered across 60 towns never collide. Concentrate cast across **5–7 seasonal anchor sets** connected by roads.
  2. **3D Soundstage authoring tax:** each live set needs navmesh marks, camera marks (`camera.md`), ghost-player anchors, and cleanup.
- **Three layers:**
  1. **Layer 1 — Macro Mojave Graph:** ~30–40 connected towns/landmarks in SQLite with real ESM coordinates and travel times, visible on the companion Pip-Boy Map from Day 1.
  2. **Layer 2 — Seasonal Corridor (5–7 live 3D sets, start with 2–3):** e.g., Goodsprings + The Thorn + Bison Steve Hotel / Mojave Outpost; expand to Nipton/Novac as in-world community scouting arcs.
  3. **Layer 3 — Frontier Nodes:** off-camera locations generating map markers, text logs, radio dispatches, loot, and scars until promoted to a live set.
- **High-leverage broadcast tech to keep in the hopper:**
  - **3-second Animated Pip-Boy Map OBS transition** (Indiana Jones route trace masking cell/save loads while the DJ narrates).
  - **A/B Dual-Stage FNV switching:** Stage B pre-loads the next town while Stage A is live → 0 ms cuts, PiP, instant CTD failover, and eliminates risky mid-broadcast far `MoveToCell` jumps.
  - **Caravan-speed rumor propagation + `sqlite-vec`** (semantic memory inside our existing SQLite DB; bounties/news travel at caravan speed).
  - **Append-only event log** for offline 30-day sim balancing and end-of-season Mojave map timelapses.

---

## 3. What helps our current firefight polish work right now (zero scope creep)

We do **not** need to build a companion site, directive compiler, or 6-town graph today. Three lightweight overlaps directly sharpen our current **firefight polish** track:

1. **Productize the zero-`MarkForDelete` pool (`tower/src/firefight.ts` or bench module):** turning our proven 6/6 pooled firefight harness into a clean Tower module gives us repeatable tactical A/B polish *now* and becomes the exact actor-pool primitive the Soundstage needs later.
2. **Test the Silhouette Rule in isometric firefights:** once armor/weapon mirror-matching and cover-vs-flank mechanics are measured, dropping contrasting silhouettes (e.g., a Ghoul flanker, Securitron anchor, or Super Mutant heavy) into a tactical skirmish lets us test both visual readability for the stream audience and `ACRE` (`0x3C`) combat/package behavior in one shot.
3. **Structured scene/phase logs:** recording `(t_start, t_end, phase, cast, hits, damage)` per firefight run already matches the exact metadata schema needed later for OBS tactical chyrons and Username-Indexed VODs.
