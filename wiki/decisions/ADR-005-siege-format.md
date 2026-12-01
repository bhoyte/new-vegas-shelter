# ADR-005: The siege (chat attacks, NPCs defend)

- **Status:** PROPOSED 2026-12-01 (host's idea, laid out in a phone session; nothing built).
- **Would replace:** ADR-001's "missions are the show, the Vault is the lobby", and with it most of
  [`vault-rep.md`](../vault-rep.md), [`missions.md`](../missions.md) and [`vault-rooms.md`](../vault-rooms.md).
  Those pages stay as written until the host accepts this.
- A notebook, not marching orders. Change it when the show teaches something.

## Why rethink
The Vault design makes every viewer a dweller first. Enlisting is free, but it's still a commitment, and every hook
built on it (VR, caps, bets, nemeses) serves people who have already signed up. Most of an audience never will. The
host's turn, 2026-12-01: stop making everyone a dweller and go the other way.

- **The good guys are NPCs** defending a place. **Chat is the siege.**
- Same format every time, in familiar New Vegas places: a caravan and its guards holding off raiders; an NCR
  detachment lost in Great Khan territory; scavengers trapped in a dead RobCo facility.
- **Everyone** gets caps and spends them on waves of violence and chaos.
- **Subscribers** get more caps.
- **Members** become protagonists: a named defender, the companion site, persistent memory, everything from the
  perception work.

A second reason: T-02 showed seats are the bottleneck (at 200 viewers many who enlist get no mission that stream).
The attacking side has no seats. Anyone in chat is playing the moment they type.

## The format: one machine, many sieges
Same rule as the missions design: every siege is the same machine with different data. No per-siege scripts.

### A siege (first guess: 12-20 min)
1. **Setup** (iso establishing shot): the place, the defenders, the protagonists by name, what they're short of.
   The threat menu and pots open.
2. **Lull, then wave**, 3-5 times. In each lull (30-60 s) pots fill and defenders reposition. When the lull ends, the
   funded threats spawn **off camera** at the template's spawn markers and push in.
3. **Last stand:** the final wave gets everything chat saved up.
4. **Result:** defenders hold (they win) or fall (chat wins). Results card: who held, who fell, which named threats
   did the damage, who funded them.

**This fixes latency for free.** Lulls are the input windows (30 s or more, AGENTS.md rule 7). Threats land at the
next wave, not the next second, so 2-8 s of stream delay never matters.

### Template (data, validated against the census)
```json
{
  "id": "caravan-mojave-road-01",
  "scenario": "A Crimson Caravan wagon broke an axle on the road south of Primm.",
  "location": {"cell": "<census id>", "hold": "<marker>", "spawns": ["<marker>", "<marker>"]},
  "defenders": {"garrison": [{"npc": "<census id>", "count": 4}], "protagonist_seats": 3},
  "threat_menu": ["traps", "raiders", "cazadors", "deathclaw"],
  "waves": 4,
  "budget": [300, 500, 800, 1200],
  "lines": {"setup": "...", "held": "...", "fell": "..."}
}
```
- **The threat menu fits the place.** The Khan scenario sells Khan raiding parties, the RobCo facility sells
  malfunctioning robots. Chat buys chaos, but it's lore-accurate chaos, and every template feels different.
- An LLM writes templates offline from the census; a validator checks them; the host approves (as ADR-002).

## Caps (for everyone)
- **Earned by chatting**, no enlisting: a bonus for your first line of a stream, then a trickle while present
  (presence is already tracked: chatted in the last 15 min).
- **Subscribers earn faster** (first guess: 2x). That gives them more votes, not a win button.
- **Spent only by pooling.** Each threat is a shared pot shown on screen as a filling bar. Plain words count
  ("send the deathclaw"): `jev` maps free text to a pot, as it maps text to choice-beat options today.
- **Nobody buys the outcome:** one viewer can put in at most ~25% of a pot.
- **Expire at the end of the stream** (first guess). Every stream starts even; no hoarding; a newcomer matters as
  much as a regular.
- **Never bought with money, never cashed out, never won.** Caps buy chaos; there's no prize. That keeps us clear of
  gambling problems (still check each platform's rules before launch).
- Tower's database holds a caps ledger like the VR ledger: every change has a reason and a stream.

### The director budget (the balance knob)
Each wave has a budget from the template. Chat can't spend past it. **Overflow rolls into the next wave**, so a chat
that saves up builds to a huge last stand. That gives each siege a climax without any script. Code tunes the budgets
between sieges toward a target hold rate (first guess: defenders hold ~50-60%). If defenders always win, chat feels
powerless. If they always fall, nobody roots for them.

## Ownership on both sides (the loop that brings people back)
- **Free viewers own the villains.** A funded threat takes the top funder's name: "@Kel's Deathclaw". Its kills are
  credited to it and to everyone who funded it. **A named threat that survives a siege comes back:** "@Kel's
  Deathclaw, 3 sieges, 7 kills". A season's Most Wanted board. A free viewer has a reason to come back next week:
  their monster is still out there.
- **Members own the heroes.** A protagonist is a named defender (a pool NPC with its own base form) with persistent
  memory from the perception work: what it saw, who it lost, **which named threat downed it**. That threat becomes its
  nemesis and is weighted to show up in that member's next sieges.
- **Free viewers make villains for paying members.** The conflict between the two groups is the content, and
  neither side needs the other to sign up for anything.

## Members: protagonists
- **Downed, not dead** (first guess). Members are paying; losing their character for good would cost them. The
  stakes are scars and memories: the injury carries for a siege, the nemesis gets made, and the diary on the
  companion site records it.
- **Standing orders, not controls** (latency): stance (hold the line, fall back, protect the medic), loadout
  between sieges, and decisions put to a vote in the lull ("blow the bridge?"). The game's AI does the fighting.
- **More members than seats:** the T-02 draft code (fresh-first, session wait) carries over to rotate members
  through protagonist seats.
- **Veterancy** (VR reworked): sieges held unlock better gear packages. No tiers to keep apart any more.
- **The companion site:** the protagonist's diary, memories, nemeses, look and voice (the host's earlier idea, see
  [`tools.md`](../tools.md)).

## What carries over, what goes
| Piece | Fate |
| :--- | :--- |
| Tower, VaultStage, stage protocol, OBS card | Kept as is. |
| Iso camera, interior cutaways, camera marks | Kept. A defended interior (the RobCo facility) reads well as a cutaway. |
| Perception (detection records, believed positions) | Kept, and more central: protagonists' memories, nemeses, and the enemy's-eye overlay. |
| MCP tools | Kept. |
| Spawning (`PlaceAtMe` from leveled lists), `GetKiller` | Kept; it's the core of waves now. |
| Templates + census + validator (S-05) | Kept, as siege templates. |
| `jev` on choice beats | Becomes free text to pots, plus members' lull votes. |
| Draft (fresh-first, session wait) | Kept, only for member protagonist seats. |
| VR, tiers, packages | Reworked into veterancy for members. Candidates and tiers go. |
| `!<stat>` enlisting for everyone | Goes. |
| Vault lobby dioramas (S-07, S-08) | Dropped or deferred. Between sieges the show stays at the place (camp, results card), so no cell change. |

## Engine questions to answer (not proven)
- **How many actors fight at once before fps drops.** Waves stack up; measure at Goodsprings first.
- **Cleanup.** Deleting the last fight's actors and spawning at once crashed the game once (a freed ref ID reused).
  Leave bodies until the siege ends, then clean up off air. Measure before trusting it.
- **Attackers push in, defenders hold.** Spawned raiders need a package to travel to the hold marker; defenders need
  guard/sandbox packages on it.
- **Names.** xNVSE `SetName` names a base form, so every ref of that base shares it. A named threat needs its own base
  form (like the dweller pool) unless a per-ref name command exists. Check JIP, JohnnyGuitar and ShowOff.
- **Kill credit.** `GetKiller` named 2 of 6 in the first fight and 4 of 4 later (S-02). An `OnDeath`/`OnHit` handler
  may make it exact.
- **Handles in the game** (named threats, chat lines) need a filter before they go on screen.

## Roadmap if accepted
1. **Siege 0** (replaces S-02's goal): 4 defenders at one Goodsprings spot vs one spawned raider wave pushing to a hold
   marker, cleanup off air. Proven when: 6 sieges on autopilot, 0 crashes, readable from iso.
2. **Waves and pots:** mock chat fills pots in the lulls; the director budget; overflow to the last stand. Tower-only
   first (simulate it like T-02), then live.
3. **Named threats:** naming by top funder, kill credit, survivors saved and brought back.
4. **Siege templates:** census, validator, three scenarios (caravan, NCR detachment, trapped scavengers).
5. **Protagonists:** pool defenders bound to members, memory, nemesis weighting, companion site.

## Open (host)
1. **Subscriber vs member.** Read here as: subscriber = a Twitch sub or YouTube channel member (more caps); member =
   the show's own membership through the companion site (protagonist). Twitch subs need Affiliate and YouTube
   memberships need the Partner Program; a site membership doesn't, so it could come first. Right?
2. Can protagonists die for good, or only be downed?
3. Do caps expire each stream, or last a week?
4. Can chat also fund help for the defenders (a supply drop), so people can switch sides? Or is chat always the
   siege?
5. Does the Vault survive in any form, or is it gone?
