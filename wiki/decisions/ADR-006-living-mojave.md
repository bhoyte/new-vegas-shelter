# ADR-006: Living Mojave (character-driven hub, rotating activities, practical stack)

- **Status:** ACCEPTED 2026-12-07 (host).
- **Evolves:** [`ADR-005`](ADR-005-siege-format.md) (sieges remain an activity inside the show rather than the whole show).
- **Source & grounding:** [`../../raw/2026-12-07-aistudio-eval.md`](../../raw/2026-12-07-aistudio-eval.md) and
  [`../review-2026-12-07-aistudio.md`](../review-2026-12-07-aistudio.md).
- A notebook, not marching orders. Change it when the show or the game teaches something.

## Why
- **A siege is a mechanic, not a show.** Action waves get clicks, but viewers come back next week for continuity:
  characters with memory and personality, grudges, politics, downtime drama, and real stakes.
- **Engine reality favors the pivot.** Our Dec 5-6 measurements show that small-cast interior and enclosed-arena
  activities (4-8 actors, roof-cutaway cameras already proven in `camera.md`, ~0.35 s watcher reads, no exterior
  wild-creature interference, no long `MoveToCell` transitions) are *more* stable and closer to ready in FNV than
  25-actor exterior sieges.
- **We are pioneers.** Finishing deep NPC perception + engine-native direction powers every activity in the show —
  combat and social drama alike.

## Decision

### 1. Show spine: Living Mojave Hub (rotating activities, sieges as action scenes)
The broadcast is a persistent, character-driven Mojave drama anchored in **one hub + its immediate interiors** per
segment/night (avoiding mid-show long exterior teleports, which crashed 2 in ~15 moves on Dec 6; region changes use
clean bookmark saves + OBS Standby per `ADR-003`).

Activities rotate for tonal variety (Action -> Paranoia -> Politics -> Comedy -> Tragedy), built in engine-reliability
order:
- **Build first (Tier 1 — small cast, interior / enclosed arena):**
  1. **Saloon Downtime & Drama:** defenders sandbox, drink, patch up, react to memories, and talk/argue with each other
     using Tower's perception + speech loop.
  2. **Wasteland Tribunal:** courtroom drama in the saloon triggered by blunders, friendly fire (`world.hit`), cowardice,
     or an accused saboteur; witnesses testify from real memory logs; free viewers vote the verdict (`1` Acquit / `2`
     Exile / `3` Trial by Combat / `4` Execute).
  3. **Faction Shakedowns:** a small armed envoy walks in (`npc-direction.md` Probe 1) and makes a demand; chat votes
     to pay, bribe, or ambush them point-blank.
  4. **Rookie Combine & Grudge Matches (The Thorn / enclosed pit):** televises new-recruit qualifiers (solves the member
     seat bottleneck without a boring waitlist) and settles NPC rivalries with chat-voted stipulations.
- **Build second (Tier 2 — outdoor / larger scale):**
  5. **Night Watch Horror:** same town cell at night/storm (`detection-formula.md` night light + Stealth Boy Nightkin),
     2-3 guards on watch while the town sleeps.
  6. **Exterior Sieges (`ADR-005`):** waves with lulls, guard packages + pushing attackers (`holding-ground.md`),
     trickle reinforcements + Health dials instead of dumping 30 actors at once.
- **Deferred (Tier 3 — harder FNV pathing/streaming):**
  - Multi-room Timed Vault Heists (needs door-crossing travel probes) and Highway Caravan Escorts (exterior cell border
    + wild-creature instability).

### 2. Stakes & death rules: Nemesis returns (members) + Roman vote (non-payers)
- **Paying members always return with debuffs, nemesis style:** when a paying member's character is downed, they come
  back scarred/debuffed with a nemesis grudge against whoever took them (protecting member investment while keeping
  real consequences).
- **Any non-payer's death is decided by a Roman vote (no coin flip):**
  - When a non-paying cast character falls, chat votes on whether they live or die permanently.
  - **Mercy threshold:** at least **10 votes to live** (starting number, tunable). **If nobody votes (or fewer than 10
    vote to spare them), they die permanently** — chat can condemn their own by action or apathy.
  - **Multiple deaths = one group vote:** if more than one non-payer dies in the same event/beat, a single group vote
    decides everyone's fate together.

### 3. Economy & free-viewer hooks: Start simple (stream-expiring Caps, no betting)
- **Keep `ADR-005` Caps at launch:** earned by chatting, spent by pooling into shared pots, **expire at the end of
  every stream**, never bought, cashed out, or won. **No betting** at launch (avoids hyperinflation and platform TOS /
  gambling friction). Revisit persistent currency, Pocket Caps, Standing, or predictions only after real shows tell us
  what's missing.
- **Free-viewer hooks from minute 1 (no paywall on caring):**
  - **Zero-cost Crisis Votes (`1`/`2`/`3`):** frequent 60 s dilemmas driven by real game telemetry (tribunals,
    shakedowns, resource shortages).
  - **Free Champion Backing (`!back <NPC>`):** free viewers adopt a defender, get alerts when their champion is hurt,
    and can pool Caps for aid.
  - **Radio Rumor Mill (`!tip`):** top community-upvoted rumors (filtered/censored) get read by the Radio DJ or picked
    up by NPCs in the saloon.
  - **Crowd balance guardrails:** dynamic pool scaling by `ActiveChatters` (works at 15 viewers and 5,000), Quorum
    co-signing (`!cosign`) on major world-altering actions, and 30-60 s input/intercept windows (latency-proof per
    `AGENTS.md` rule 7).

### 4. Voice, radio & subtitles: Practical over flashy
- **Above-head subtitles (`line.ts` / `S-03`)** are the primary character-speech display.
  - **Goal:** upgrade from static placement to **per-frame head-following inside `VaultStage.dll`** (`OnMainGameLoop`
    reading the actor's world position + active `NiCamera` projection onto the JIP HUD tile — eliminating the ~570 ms
    Tower round-trip lag seen in `S-03`).
  - **Fallback:** host is willing to settle for static/refreshed placement if in-engine projection proves brittle.
- **AI Radio New Vegas DJ:** simple, high-impact OBS audio narration reacting to structured Tower events (deaths,
  shakedowns, raid funders, top rumors, aftermath recaps).
- **No in-engine lip-sync:** `BSFaceGenAnimationData` phoneme/lip-sync is explicitly **out** — too many unknowns and
  low visual payoff at iso/cutaway distances ("siren song").

### 5. Host stack & engine optimization: Optimize where valid
- Approved to optimize both the host stack and `VaultStage.dll` where measurable wins exist (`AGENTS.md` rule 2:
  measure before and after, manifest backups before touching the game folder):
  - **Test NVHR (New Vegas Heap Replacer)** (and DXVK if helpful) against the vanilla heap-0 free-list crash family
    (6 crashes on Dec 5-6 in `engine-facts.md`). *Note:* NVHR replaces vanilla heap 0, so disable/guard `mem.trace`'s
    vanilla heap walk when NVHR is active.
  - **Bulk perception snapshot (`scene.snapshot`) in `VaultStage.dll`** to replace ~150 script evals/tick with 1
    main-thread read (< 2 ms).
  - **Actor pooling** fits a persistent Living Mojave cast naturally (fixed defender cast + reusable wave/visitor slots)
    and reduces spawn/delete churn without violating the "record crashes, don't hedge blindly" rule.

## What carries over, what evolves, what's out

| Piece | Fate |
| :--- | :--- |
| Tower, VaultStage, Protocol v3, MCP tools, OBS card | Kept as is; add `scene.snapshot` and optional head-following subtitle projection in VaultStage. |
| Perception stack (`detect`, `awareness`, `perception-log`, `witness`, `describe`, `vision`, `mind`, `speech`) | **Immediate priority:** finish the 7 remaining awareness gaps (`perception.md`) before building show loops. |
| NPC direction (`npc-direction.md`, linked-ref packages, `Loose*` idles) | Kept and promoted: essential for saloon downtime, tribunals, shakedowns, and natural acting. |
| F10/F11 iso & interior cutaway cameras (`camera.md`) | Kept and promoted: interior cutaways already fit Saloon/Tribunal/Shakedown sets. |
| Sieges (`sieges.md`, `holding-ground.md`) | Kept as one activity type inside the Living Mojave rotation. |
| Expiring Caps, shared pots, named threats, `jev` censor | Kept for launch; layered with free Crisis Votes, `!back`, `!tip`, dynamic scaling, and Quorum. |
| Betting / pari-mutuel Bookie | Deferred ("no betting" at launch; revisit with real audience data). |
| In-engine lip-sync (`BSFaceGenAnimationData`) | Out (too many unknowns; subtitles + OBS TTS / Radio DJ instead). |
| Long exterior Caravan Escorts & multi-room Vault Heists | Deferred to Tier 3 until hub/interior/arena formats are proven stable. |

## Immediate build order (host, 2026-12-07)
1. **Stability first — test NVHR (New Vegas Heap Replacer):** install with manifest backup (`tools/fnv-manifest.ps1`),
   guard/disable `mem.trace`'s vanilla heap-0 walk while NVHR is active, and verify whether it eliminates the Dec 5-6
   `0x00aaa60a` heap-0 corruption crash family before running more live tests. (Also QoL: enable Stewie's
   `bNoAltTabPause = 1` + `bNoPipboyOnAltTab = 1` and OneTweak `Background = 2` so FNV keeps running when unfocused.)
2. **VaultStage upgrades:**
   - `scene.snapshot` bulk perception read in C++ (< 2 ms vs ~150 script evals/tick).
   - 60 Hz per-frame head-following subtitles in `OnMainGameLoop` (`TESObjectREFR` pos + `NiCamera` projection -> JIP
     HUD tile; fallback to static placement if brittle).
3. **Finish Perception ("as aware as possible") & NPC Direction:** close the remaining gaps in
   [`perception.md`](../perception.md) (NPC-to-NPC overheard Tower speech, `world.hit` / friendly fire, activity +
   crippled limbs + corpse discovery, wall/room hearing occlusion, vision crowd-crop fixes, SQLite two-tier character
   memory) and finish [`npc-direction.md`](../npc-direction.md) Probes 3-7.
4. **First Living Mojave vertical slice:** one hub interior (Prospector Saloon) running Downtime + Crisis Vote /
   Faction Shakedown + Radio DJ sting, then Thorn Rookie Combine, then Exterior Sieges.

## Revisit when
- Real broadcast tests show whether expiring Caps + Crisis Votes + `!back` sustain engagement or need persistent
  Standing / prediction mechanics.
- In-engine head-following subtitles and NVHR are measured against baseline stability and FPS.
