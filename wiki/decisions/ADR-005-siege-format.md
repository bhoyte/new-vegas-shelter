# ADR-005: The siege (chat attacks, NPCs defend)

- **Status:** EVOLVED 2026-12-07 by [`ADR-006`](ADR-006-living-mojave.md) (originally ACCEPTED 2026-12-01). Sieges
  remain an activity inside the Living Mojave show, and expiring Caps / no betting / named threats carry forward; the
  show spine is now a persistent character-driven hub with rotating activities.
- **Replaces:** [`ADR-001`](ADR-001-show-format-and-core-loop.md) (missions are the show, the Vault is the lobby).
- **Detail lives in:** [`sieges.md`](../sieges.md) (the format) and [`audience.md`](../audience.md) (levels, caps,
  named threats, protagonists). This page keeps the decision and the reasons.
- A notebook, not marching orders. Change it when the show teaches something.

## Why
- The Vault design made every viewer a dweller first. Enlisting was free, but it was still a commitment, and every
  hook built on it (VR, caps, bets, nemeses) served people who had already signed up. Most of an audience never will.
  Host, 2026-12-01: stop making everyone a dweller and go the other way.
- T-02 showed seats are the bottleneck: at 200 viewers many who enlisted got no mission that stream. The attacking
  side of a siege has no seats. Anyone in chat is playing the moment they type.

## Decision
1. **The good guys are NPCs defending a place; chat is the siege.** Same machine every time, different data, in
   familiar New Vegas places: a caravan and its guards holding off raiders, an NCR detachment lost in Great Khan
   territory, scavengers trapped in a dead RobCo facility.
2. **A siege is waves with lulls between them.** Lulls (30-60 s) are the input windows, so 2-8 s of stream delay
   never matters. A director budget per wave keeps it winnable; saved-up caps build to a last stand.
3. **Two levels.** Everyone gets caps and can fund attacks or aid. Paying monthly members (Twitch sub, YouTube
   channel membership; never payment on the website) earn 3x and are the only ones who can be protagonists, with the
   companion site, persistent memory and voiced lines. A protagonist's owner can't aid them.
4. **Caps are votes, not money.** Earned by chatting, pooled into shared pots, at most ~25% of a pot per viewer,
   expire every stream, never bought, cashed out or won.
5. **Ownership on both sides.** Free viewers own named villains that come back if they survive; members own the
   heroes. A villain that takes a hero becomes that hero's nemesis.
6. **Protagonists come back at a price.** Taken, they sit out the next stream and return with a scar, a nemesis and
   one step of veterancy lost. Memories, the diary and the character are never lost. Retirement is opt-in.
7. **Vault Rep goes.** So do tiers, candidates, citizens, `!<stat>` enlisting and the Vault lobby. The Vault is an
   occasional siege location.
8. **Launch is the everyone level.** Protagonists roll out once the channel is eligible (Twitch Affiliate, YouTube
   Partner Program).

## What carries over, what goes
| Piece | Fate |
| :--- | :--- |
| Tower, VaultStage, stage protocol, OBS card | Kept as is. |
| Iso camera, interior cutaways, camera marks | Kept. A defended interior (the RobCo facility) reads well as a cutaway. |
| Perception (detection records, believed positions) | Kept, and more central: protagonists' memories, nemeses, the enemy's-eye overlay. |
| MCP tools | Kept. The Vault tools need replacing. |
| Spawning (`PlaceAtMe` from leveled lists), `GetKiller` | Kept; the core of waves and aid. |
| Templates + census + validator | Kept, as siege templates. |
| `jev` | Free text to pots, members' lull votes, the censor for voiced lines. |
| Draft (fresh-first, session wait) | Kept, only to rotate members through protagonist seats. |
| Vault Rep, tiers, candidates, citizens, bobbleheads | Gone. Protagonists have veterancy instead. |
| `!<stat>` enlisting | Gone. |
| Vault lobby dioramas | Gone. Between sieges the show stays at the place. |

## Set aside
- **A follower level** (YouTube subscribe / Twitch follow for 2x caps and aid): too much friction. YouTube shows a
  channel only its public subscribers, and private is the default. Checking would need each viewer to sign in once
  and grant our app access, which needs Google's app review, a public page and rechecks for unsubscribes.
  Everyone can aid instead. Details in [`audience.md`](../audience.md).
- **Rescue pot** for a taken protagonist: premature. Revisit once protagonists exist.

## Revisit when
Real shows give the hold rate, how many viewers fund anything, and whether named villains bring people back.
