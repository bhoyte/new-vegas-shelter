# Roadmap: spikes with pass conditions

Revised 2026-11-22 for the lobby-Vault design. Each spike proves one primitive before anything is layered on it.
Passed only when its "proven when" happened and the evidence is linked from `wiki/spikes/S-xx-*.md`. A plan, not
marching orders: re-order or drop spikes when we learn something, and write down why.

Measuring rule (from CP2077): 3-6 trials per arm, reject levers that don't move the number, record the rejects.
Two tracks run in parallel: **Tower** (no game needed) and **Stage** (needs the game and the stack).

## Stage 0: foundations
| Spike | Builds | Proven when |
| :--- | :--- | :--- |
| **T-01 Tower copy** (PASSED 2026-11-22, [`spikes/T-01`](spikes/T-01-tower-copy.md)) | Copy `cp2077-live/tower` to `tower/`, port 7078, strip CP2077 round/catalog/program logic; keep chat, OBS, ops, recorder, overlay, mock Twitch; `node:sqlite` database. | `tests/check.sh` passes; mock Twitch connects; overlay serves. |
| **T-02 Enlist, VR, draft** (PASSED at launch scale 2026-11-22, [`spikes/T-02`](spikes/T-02-vault-sim.md)) | `!<stat>` enlist + card, VR ledger, tiers, packages, candidate/citizen rules, presence (15 min), draft by tier + wait time, day labor, tier selection, mission results applied ([`vault-rep.md`](vault-rep.md)). Unit tests + a simulated 3-hour stream. | 200 mock viewers over 3 simulated hours: every present viewer drafted at least once, tiers never mixed, VR moves as specified, bot under its cap; host reviews the printed numbers. **2026-11-22 (host): replaced by "nobody present and waiting 30+ min is left without a seat". Passes for one stream at 50 and 100 viewers; misses at 200 (34 min) and in 12-stream campaigns (opening rush, small tiers). Host closed T-02 at launch scale (one stream, <=100 viewers); the 30-min number is tracked from here. See the spike page.** |
| **S-00 Host stack** (PASSED 2026-11-26, [`spikes/S-00`](spikes/S-00-install-list.md)) | Install confirmed: Steam 1.4.0.525 clean ([`host-stack.md`](host-stack.md)). Left (host's OK first): 4GB patcher, xNVSE, JIP LN, JohnnyGuitar, ShowOff, lStewieAl's Tweaks, NVTF, crash logger, GECK + Extender; broadcast save. | Game boots to the broadcast save with the stack; versions pinned. |
| **S-01 Stage bridge** (PASSED 2026-11-26, real-OBS card still to see; [`spikes/S-01`](spikes/S-01-stage-bridge.md)) | `VaultStage` x86 plugin: `sys.*`, `hb`, `ack` over files; IO thread + `MainGameLoop` drain; Tower FNV adapter. | Ping < 200 ms; game restart re-handshakes; killing the game raises the TECH_DIFF card within 3 s. |

## Stage 1: missions first (the show)
| Spike | Builds | Proven when |
| :--- | :--- | :--- |
| **S-02 Squad fight** | 6-8 named NPCs (pool base forms) in packages vs a hostile group at one vanilla location (vanilla actors and trigger refs disabled in the ESP); isometric telephoto camera outdoors; kill attribution and MVP in code; stinger over the cell load. | 6 missions on autopilot, 0 stalls; readable at 1080p from iso; mission length 3-5 min. |
| **S-03 Objectives** | `clear`, `grab`, `hold`, `escort` in the mission machine. | Each objective runs 3 times at 2 locations with the right result recorded. |
| **S-04 Choice beats** | Gated options from squad stats, 30 s window, `jev` mapping, outcomes ([`missions.md`](missions.md)). | 20 mock beats: every message logged with option and confidence; outcomes match the rules. |
| **S-05 Templates** | Census of cells/markers/NPCs/items; template validator; LLM batch writer; host approval; shuffled pool per tier. | 30 approved templates across 3 tiers pass the validator and run without hand fixes. |
| **S-06 Death & recovery** | Candidate death (dweller + VR gone), citizen recovery by a Mr. Handy medic team, results card. | Every downed dweller ends in the right state in the database. |

**Milestone A (first show):** missions on a ~10-minute cadence, Vault shown as an overlay screen (rooms, waiting
dwellers, tiers) until S-07 lands. Candidates only (no membership yet).

## Stage 2: the Vault lobby
| Spike | Builds | Proven when |
| :--- | :--- | :--- |
| **S-07 Diorama rooms** | Seven rooms as separate dioramas in one cell; iso shot -> 3rd-person close-up -> next room enabled and populated during the close-up -> cut ([`vault-rooms.md`](vault-rooms.md)). | 1-hour cycle: no pop-in on air, room prep always fits inside the close-up, fps >= 50 while streaming. |
| **S-08 Decor tiers** | Caps thresholds switch on decor enable parents automatically. | Tier changes appear on the next visit to each room. |
| **S-09 Citizenship** | Member status from Twitch/YouTube; VR carry-over; SPECIAL reset between campaigns; bobbleheads. | A campaign rollover on test data gives the expected state for 50 mixed viewers. |

**Milestone B:** full show: Vault lobby + missions every ~10 minutes, autopilot soak with a mock crowd, 0 stalls.

## Stage 3: media (off the critical path)
Radio (legal crate, DJ from templated news), voiced briefings and NPC lines, citizen content pack (voice, personality,
traits), ending slides. Each gets a spike page when its turn comes.
