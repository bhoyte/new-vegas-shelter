# T-02 Enlist, VR, draft: PASSED at launch scale (2026-11-22)

**Closed by the host 2026-11-22** at launch scale: for one stream at 50 and 100 viewers every condition passes
(tiers never mixed, only present viewers drafted, VR exact, bot under its cap, nobody present 30+ min left without
a seat). At 200 viewers and across campaigns the 30-min condition misses (opening rush, small tiers with lurkers):
**tracked from here**, rerun `node src/sim.ts` when the audience grows or S-02 measures real mission length.
Draft defaults: fresh-first 4 h, max-skip 5, session wait 2 h; tiers every 250.

**Proven when** (roadmap): 200 mock viewers over 3 simulated hours: every present viewer drafted at least once, tiers
never mixed, VR moves as specified, bot under its cap; host reviews the printed numbers.

**Status:** four of five conditions pass on every run. "Every present viewer drafted" **cannot pass as written**
(see Finding 1); the host decides what replaces it. **2026-11-22: host turned on fresh-first (4 h) and max-skip (5)
as the defaults**; reruns under the new defaults are `T-02-runs/11-14` (identical to the lever arms above, as
expected: 78% drafted at 200 viewers, 98% at 50; 12 T3 missions in the 200-viewer campaign).

## What runs
- `tower/src/vault.ts`: SQLite (`node:sqlite`): dwellers, VR ledger, missions, campaigns, viewers. Enlist, card,
  tiers, packages, candidates/citizens, presence (15 min), draft (one tier, longest wait first, day labor fills),
  tier choice, results (`mission.end` shape from `stage-protocol.md`), abort, rollover, respec, bobbleheads.
- `tower/src/desk.ts`: chat line -> Vault -> bot lines (one code path for the show and the simulation).
- `tower/src/sim.ts`: the crowd on a virtual clock through `desk.ts` and the real `Outbox`; checks every rule against
  its own shadow ledger. Flags are listed at the top of the file.
- Tests: `tower/test/vault.test.ts` (14 tests: every rule in `vault-rep.md`, restart recovery, campaign rollover).

## Numbers (5 seeds per arm unless noted; mean (min-max); full outputs in [`T-02-runs/`](T-02-runs/))

### One 3-hour stream, host rules (squad 6-8, a mission every 8-10 min)
| Viewers | Enlisted | Missions | Viewer seats | Drafted at least once | Median / p90 wait to first draft | Idle dwellers skipped as "not present" per draft |
| ---: | ---: | ---: | ---: | :--- | :--- | ---: |
| 50 | 42 | 20 | 129 | 39 (94%) | 7 / 14 min | 2.8 |
| 100 | 85 | 20 | 136 | 62 (73%) | 17 / 27 min | 4.9 |
| **200** | **171** | **20** | **138** | **85 (50%)** | **37 / 51 min** | **10.8** |

Pass at 200 on all seeds: tiers never mixed (0 mixed seats), only present viewers drafted (0), VR exact (98 results
vs the shadow ledger, 0 VR and 0 MVP mismatches), bot max **7 msgs / 30 s** on Twitch (our cap 8, Twitch's 20),
YouTube at its cap of 2, longest line 278 chars. Peak enlist burst: 16 in one minute. No reply went stale.

### Levers at 200 viewers, one stream
| Arm | Drafted at least once | Median / p90 wait | Never-drafted: longest present-and-waiting |
| :--- | :--- | :--- | ---: |
| host rules | 50% (46-51) | 37 / 51 min | 54 min |
| squad always 8 | 54% | 34 / 47 | 50 |
| a mission every 6-8 min | 58% | 31 / 43 | 47 |
| squad 8 + every 6-8 | 61% | 27 / 38 | 42 |
| **fresh-first** (no mission in 4 h goes first) | **78% (76-80)** | **16 / 37** | 34 |
| fresh-first + squad 8 + every 6-8 | **90% (89-92)** | **6 / 27** | 30 |

### A campaign: 12 streams x 3 h, 200 viewers per stream from 350 regulars (3 seeds)
| Arm | Missions by tier over the campaign (T1/T2/T3/T4/T5) | Dwellers by tier at the end | Top VR |
| :--- | :--- | :--- | ---: |
| host rules | 183 / 52 / **0** / 0 / 0 | 133 / 137 / 23 / 0 / 0 | 1547 |
| fresh-first + max-skip 5 | 178 / 45 / 12 / 0 / 0 | 138 / 135 / 17 / 1 / 0 | 1773 |
| fresh-first + max-skip 5 + **tiers every 150** | 131 / 55 / 28 / 14 / 5 | 105 / 100 / 69 / 12 / 6 | 1747 |
| 50 viewers (pool 90), host rules | 102 / 65 / 46 / 17 / 3 | 19 / 18 / 18 / 14 / 6 | 2160 |

## Findings
1. **Seats are the limit, not the code.** ~46 seats an hour (7 per mission, one every 9 min). At 200 viewers about
   171 enlist in a stream; most stay ~50 min, and the median wait is 37 min, so half leave or go quiet before their
   turn. Viewers who arrive in the last ~15 min can never be drafted, so the condition "every present viewer drafted
   at least once" fails at any size (even 50 viewers: 94%). Proposed replacement: **no viewer present and waiting
   for more than N minutes is left undrafted**, with N from the table (host rules at 200: 54 min; with fresh-first: 34).
2. **The draft order favours stayers.** "Longest wait since the last mission" lets someone who played at minute 20
   go again before someone who enlisted at minute 60. Fresh-first (anyone who hasn't played in 4 h goes first) takes
   coverage from 50% to 78% with the same seats. Bigger squads and a faster cadence help less (61%).
3. **The top tier starves.** "The tier with the most waiting viewers runs next" means T1 always wins at 200 viewers:
   ~20 dwellers reach T3 over a campaign and **no T3 mission ever runs**. Max-skip 5 (a tier with 2+ present
   viewers that sat out the last 5 missions goes next) fixes it at almost no cost to T1.
4. **Tiers every 250 are too far apart at 200 viewers for a 12-stream campaign.** A regular gets about one mission a
   stream, so ~4-5 streams per tier: nobody reaches T4. At 50 viewers the same 250 reaches T5. Either the step
   scales with the audience, or candidates are meant to top out at T3 and T4-T5 is citizen territory (VR carries
   over). **Host kept 250 (2026-11-22).**
5. **Presence bites lurkers.** At 200 viewers ~11 watching viewers per draft are skipped because they haven't
   chatted in 15 min; 30-40% of the never-drafted are lurkers. That is the rule working as designed (nobody's
   dweller fights while they're away); a "you're up soon, say anything" ping is the obvious lever if the host wants it.
6. **Bot:** fine at every size. Enlist cards batch 6 to a message; on a burst the rest collapse into "+N more" (the
   overlay shows every card).

7. **Newcomers wait behind regulars (found after adopting fresh-first).** Across streams, a returning regular's
   wait counts from their last mission days ago, so every returning regular goes ahead of a viewer who enlisted
   today. One 200-viewer campaign seed: 55 viewer-streams sat present 60+ min without a seat (47 T1, 8 T2), all
   newcomers or late enlistees.
   **Measured and adopted 2026-11-22: session wait** (`sessionGapMs`, 2 h, on by default since; reruns
   `T-02-runs/21-22` are identical to the measured arm): a viewer's wait counts from
   the later of their last mission and their first chat after a 2 h silence, so a regular back after two days
   queues from when they showed up today. 12-stream campaign, streams 2+ only (stream 1 has no returning viewers):

   | Arm | Newcomers drafted | Returning drafted | 60+ min present without a seat | T3 missions / campaign | Top VR |
   | :--- | :--- | :--- | :--- | :--- | ---: |
   | 200 viewers, defaults (5 seeds) | 44% of 703 | 72% of 8645 | 224 in 55 viewer-streams (4.1 per stream) | 12 | 1816 |
   | 200 viewers, + session wait (5 seeds) | **78%** of 698 | 68% of 8717 | **11** (0.2 per stream) | 10 | 1768 |
   | 50 viewers, defaults (3 seeds) | 91% of 143 | 80% of 1248 | 7 | 48 | 2127 |
   | 50 viewers, + session wait (3 seeds) | 88% of 146 | 81% of 1228 | 4 | 44 | 2120 |

   Overall coverage doesn't move (70% either way at 200): seats are fixed, the lever only changes who gets them.
   Newcomers gain 34 points, returning viewers give up 4, and tier climbing slows a little. At 50 viewers there are
   enough seats and it makes no difference beyond noise. One stream: identical to the defaults (sanity check).
   Runs: `T-02-runs/15-20`.

## The 30-minute condition (host, 2026-11-22)
"Every present viewer drafted" is replaced by **nobody present and waiting 30+ min is left without a seat**
(`LEFT_OUT_MIN` in `sim.ts`; reported, not a build failure, since it depends on the crowd model). Current defaults:

| Run | Result | Over the line | Longest present-and-waiting without a seat |
| :--- | :--- | ---: | ---: |
| 50 viewers, one stream (5 seeds) | PASS | 0 | 17 min |
| 100 viewers, one stream (5 seeds) | PASS | 0 | 25 min |
| 200 viewers, one stream (5 seeds) | FAIL | 7 of ~855 viewer-streams | 34 min |
| 200 viewers, one stream, squad 8 + every 6-8 | FAIL (by a hair) | 1 | 30 min |
| 200 viewers, 12-stream campaign (5 seeds) | FAIL | 409 of ~10,200 (~7 per stream) | 145 min |
| 200 viewers, campaign, squad 8 + every 6-8 | FAIL | 207 | 122 min |
| 50 viewers, 12-stream campaign (3 seeds) | FAIL | 33 of ~1,500 | 131 min |
| 50 viewers, campaign, a tier runs with 1 viewer | FAIL (worse) | 49 | 78 min |

Traced, not bugs (`neverDrafted` now carries arrival, session start and wait start):
- **Opening rush.** In a campaign returning viewers have a dweller the moment they show up, so ~60 people want a
  seat in the first 5 minutes and seats come 7 at a time every ~9 min. Of 105 over-the-line cases in one 200-viewer
  seed, 79 were T1, 45 had arrived in the first 10 minutes, and they were queued in arrival order; they left after
  30-45 min of waiting. First-come order works; the seats aren't there.
- **Small tiers and lurkers.** The 60+ min cases are T2+ lurkers: present only now and then, in a tier that gets
  about one mission in five. At 50 viewers the long waits are spread over all tiers, T5 included.
- Untested levers for the opening rush: bigger or back-to-back missions in the first 20 minutes; a shorter cadence
  once S-02 measures real mission length.

## Rejected levers (don't retry)
- **A tier runs with 1 viewer** (`--min-viewers 1`): 50-viewer campaign got worse (33 -> 49 over the line); the
  lone-viewer missions spend mission slots on one seat.
- **Wall-clock aging** (a tier whose front viewer waited 45 min runs next): T2 missions fell 51 -> 31 and T3 still
  never ran. Across streams every returning viewer has "waited" two days, so it can't tell tiers apart. Replaced by
  max-skip (counts missions, not minutes).

## Assumptions (in `sim.ts`, printed with every run)
Arrivals 30% in the first 5 min; 15% stay to the end, the rest ~50 min. Chat: lurker 30% (1 line / 40 min), casual
50% (1 / 8 min), chatty 20% (1 / 2 min). 85% enlist within 3 min of arriving; 20% on YouTube. Success 80-60% by
tier; candidate death 2-9% per seat by tier (x2.5 on failure); 70% of the dead re-enlist. Campaign: streams 2 days
apart, attendance weighted by loyalty. None of this is in the show code.
