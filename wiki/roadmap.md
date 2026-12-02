# Roadmap: spikes with pass conditions

Revised 2026-12-01 for the siege format ([`ADR-005`](decisions/ADR-005-siege-format.md)); the 2026-11-22 Vault
roadmap is in git history (commit `da6f166`). Each spike proves one primitive before anything is layered on it.
Passed only when its "proven when" happened and the evidence is linked from `wiki/spikes/*.md`. A plan, not
marching orders: re-order or drop spikes when we learn something, and write down why.

Measuring rule (from CP2077): 3-6 trials per arm, reject levers that don't move the number, record the rejects.
Two tracks run in parallel: **Tower** (no game needed) and **Stage** (needs the game and the stack).

## Stage 0: foundations (all passed)
| Spike | Result |
| :--- | :--- |
| **T-01 Tower copy** | PASSED 2026-11-22 ([`spikes/T-01`](spikes/T-01-tower-copy.md)). Tower in `tower/`, port 7078. |
| **T-02 Enlist, VR, draft** | PASSED at launch scale 2026-11-22 ([`spikes/T-02`](spikes/T-02-vault-sim.md)). Built for the Vault design; its draft rules now rotate protagonist seats, and its simulation is the method for S-11. |
| **S-00 Host stack** | PASSED 2026-11-26 ([`spikes/S-00`](spikes/S-00-install-list.md)). |
| **S-01 Stage bridge** | PASSED 2026-11-26 ([`spikes/S-01`](spikes/S-01-stage-bridge.md)). |

Also proven along the way, outside the old plan: script commands from Tower (S-02a), the iso camera and interior
cutaways ([`camera.md`](camera.md)), NPC perception and detection records ([`perception.md`](perception.md)), Tower's
MCP tools ([`tools.md`](tools.md)), and what NPCs say (VaultStage 0.5.0, `world_events`).

**B-01 Perception bench** ([`spikes/B-01`](spikes/B-01-perception-bench.md), host 2026-12-01: no broadcasting for now).
One NPC through a battery of perception recipes (sight, view cone, light, sneak, memory, then occlusion, hearing,
social, threat) on a cp2077-style bench, plus the NPC packet and a model's take on it. Feeds S-10 and S-15. Proven when
`selftest` passes twice in game and each battery recipe has a run file and a write-up in `perception.md`.

## Stage 1: the siege (launch needs all of it)
| Spike | Builds | Proven when |
| :--- | :--- | :--- |
| **S-10 Siege 0** | 4 garrison defenders on guard packages at one Goodsprings hold marker vs one wave spawned off camera from leveled lists, pushing in on a travel package; bodies left until the end, cleanup off air. Takes over the goal of [`S-02`](spikes/S-02-squad-fight.md). | 6 sieges on autopilot, 0 crashes, readable from iso at 1080p; fps with the wave on screen recorded. |
| **S-11 Waves and pots** | Caps ledger per viewer per stream; earning (first line, present trickle, 3x members); attack and aid pots; ~25% cap; `jev` free text to pots; director budgets with overflow; lull timing. Tower-only first: simulate a stream like T-02. | Simulated streams at 50 and 200 viewers: every caps change in the ledger, budgets never exceeded, hold rate near target after tuning; host reviews the numbers. Then live with mock chat. |
| **S-12 Named threats and aid** | Named threat pool (own base forms, or a per-ref name if one exists), top-funder naming, kill credit to funders, survivors saved and brought back, Most Wanted board; aid that lands (supply drop, medic, reinforcements); handle filter. | Over 6 sieges every kill by a named threat is credited, every survivor returns in a later siege with its record, every aid lands at its wave. |
| **S-13 Siege templates** | Census, validator, LLM batch writer, host approval, shuffled pool; three scenarios (caravan, NCR detachment in Khan territory, trapped scavengers). | 9 approved templates (3 per scenario) pass the validator and run without hand fixes. |

**Milestone A (first show):** sieges on autopilot at the everyone level, overlay with pots, kill feed and Most
Wanted.

## Stage 2: protagonists (after Twitch Affiliate / YouTube Partner Program)
| Spike | Builds | Proven when |
| :--- | :--- | :--- |
| **S-14 Protagonists** | Member flag from chat (Twitch badge, YouTube `isChatSponsor`); pool defenders bound to members; seat rotation (present, fresh-first, session wait); no self-aid; veterancy and packages; taken / scar / nemesis / back next stream; opt-in retirement. | A rollover on test data gives the expected state for 30 mixed members; nemeses appear at their weighted rate over simulated streams. |
| **S-15 Memory and voice** | Perception-based memories per protagonist; `jev`-censored voiced lines through OBS; standing orders and lull votes. | Memories only contain what the detection records showed; every voiced line passed the censor; orders change packages in game. |
| **S-16 Companion site** | Diary, memories, nemeses, scars, look and voice; member-scoped tools ([`tools.md`](tools.md)). No payment on it. | A member sees only their own protagonist; diary entries match the database. |

## Stage 3: media and set pieces (off the critical path)
Vault Radio DJ, voiced setup and result lines, the Vault as an occasional siege location, the enemy's-eye overlay
(where attackers believe the defenders are). Each gets a spike page when its turn comes.

## Dropped 2026-12-01
S-03 objectives (only `hold` is left), S-04 choice beats, S-06 candidate death and citizen recovery, S-07 diorama
rooms, S-08 decor tiers, S-09 citizenship. Reason: [`ADR-005`](decisions/ADR-005-siege-format.md).
