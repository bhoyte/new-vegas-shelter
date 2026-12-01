# ADR-005: The siege (chat attacks, NPCs defend)

- **Status:** PROPOSED 2026-12-01 (host's idea, laid out in a phone session; nothing built). Revised the same day with
  the host's answers on levels, protagonist death, caps, Vault Rep and the Vault.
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
- Viewers get caps and spend them on waves of violence and chaos. Following earns more and lets you help the
  defenders; paying earns more again and makes you a protagonist.

A second reason: T-02 showed seats are the bottleneck (at 200 viewers many who enlist get no mission that stream).
The attacking side has no seats. Anyone in chat is playing the moment they type.

## Three levels (host, 2026-12-01)
| | Caps | Attack (fund waves) | Aid (fund help for NPCs and protagonists) | Protagonist, companion site, voiced lines, memory |
| :--- | :--- | :--- | :--- | :--- |
| **Everyone** | 1x | yes | no | no |
| **Follower** (YouTube subscribe; Twitch follow) | 2x | yes | yes, by choice | no |
| **Paying monthly** (Twitch sub; YouTube channel membership) | 3x | yes | yes, except for their own protagonist | yes |

- **Following is the hook for people we haven't sold yet.** It costs nothing and changes what you can do: follow and
  you can save the caravan. No website or anything else for followers.
- **Paying monthly** brings everything: a protagonist seat, the companion site, persistent memory, nemeses, the diary,
  the look and voice, and **voiced lines**: a member types a line, `jev` censors it and rewrites it in lore, TTS
  speaks it (through OBS first; voice inside the game isn't proven).
- **No payment on the website.** Monthly payment is a Twitch sub or a YouTube channel membership only. Twitch subs
  need Affiliate and YouTube memberships need the Partner Program, so **launch is everyone + followers**. The paid
  level rolls out once the channel is eligible.
- **Nobody aids their own protagonist.** A member can't fund aid while their protagonist is in the siege, so nobody
  pays to protect their own character.

### Who followed
- **Twitch:** the follower list is readable with a moderator token (`moderator:read:followers`, Get Channel
  Followers); Tower already has EventSub for new follows.
- **YouTube: the list exists, but we only see part of it.** The channel owner, signed in, can list subscribers
  through the Data API (`subscriptions.list`, `mySubscribers`), and Studio shows recent ones. Both show **only
  subscribers who made their subscriptions public**, and subscriptions are private by default. So a script reading
  the list misses most subscribers. Checked 2026-12-01 against Google's API reference and help page (sources in
  `now.md`); not tried on our channel yet.
- **Reliable YouTube route (not decided):** a one-time check where the viewer signs in with Google on a tiny link
  page and we ask YouTube "does this account subscribe to us?" (`subscriptions.list` with `mine` and
  `forChannelId`). That works whatever their privacy setting is. It isn't the companion site, but it is a page.

## The format: one machine, many sieges
Same rule as the missions design: every siege is the same machine with different data. No per-siege scripts.

### A siege (first guess: 12-20 min)
1. **Setup** (iso establishing shot): the place, the defenders, the protagonists by name, what they're short of.
   The threat menu, the aid menu and the pots open.
2. **Lull, then wave**, 3-5 times. In each lull (30-60 s) pots fill and defenders reposition. When the lull ends, the
   funded threats spawn **off camera** at the template's spawn markers and push in; funded aid lands at the same time.
3. **Last stand:** the final wave gets everything chat saved up.
4. **Result:** defenders hold (they win) or fall (chat wins). Results card: who held, who fell, which named threats
   did the damage, who funded them, who sent help.

**This fixes latency for free.** Lulls are the input windows (30 s or more, AGENTS.md rule 7). Threats and aid land at
the next wave, not the next second, so 2-8 s of stream delay never matters.

### Template (data, validated against the census)
```json
{
  "id": "caravan-mojave-road-01",
  "scenario": "A Crimson Caravan wagon broke an axle on the road south of Primm.",
  "location": {"cell": "<census id>", "hold": "<marker>", "spawns": ["<marker>", "<marker>"]},
  "defenders": {"garrison": [{"npc": "<census id>", "count": 4}], "protagonist_seats": 3},
  "threat_menu": ["traps", "raiders", "cazadors", "deathclaw"],
  "aid_menu": ["supply drop", "medic", "reinforcements"],
  "waves": 4,
  "budget": {"attack": [300, 500, 800, 1200], "aid": [100, 150, 200, 250]},
  "lines": {"setup": "...", "held": "...", "fell": "..."}
}
```
- **The menus fit the place.** The Khan scenario sells Khan raiding parties, the RobCo facility sells malfunctioning
  robots. Chat buys chaos, but it's lore-accurate chaos, and every template feels different.
- An LLM writes templates offline from the census; a validator checks them; the host approves (as ADR-002).
- **The Vault is an occasional set piece:** a siege template whose location is a Vault. Nothing else of the Vault
  stays.

## Caps
- **Earned by chatting**, no enlisting: a bonus for your first line of a stream, then a trickle while present
  (presence is already tracked: chatted in the last 15 min). Followers earn 2x, paying members 3x.
- **Spent only by pooling.** Each threat and each aid is a shared pot shown on screen as a filling bar. Plain words
  count ("send the deathclaw", "get them a medic"): `jev` maps free text to a pot, as it maps text to choice-beat
  options today.
- **Nobody buys the outcome:** one viewer can put in at most ~25% of a pot (first guess).
- **Caps expire at the end of every stream** (host, 2026-12-01). Every stream starts even; no hoarding; a newcomer
  matters as much as a regular.
- **Never bought with money, never cashed out, never won.** Caps buy chaos or help; there's no prize. That keeps us
  clear of gambling problems (still check each platform's rules before launch).
- Tower's database holds a caps ledger per viewer per stream: every change has a reason. Today caps are one
  Vault-wide number (`meta` in `tower/src/vault.ts`) that nobody spends, so this is new work.

### The director budget (the balance knob)
Each wave has an attack budget and an aid budget from the template. Chat can't spend past either. **Attack overflow
rolls into the next wave**, so a chat that saves up builds to a huge last stand: a climax without any script. Code
tunes the budgets between sieges toward a target hold rate (first guess: defenders hold ~50-60%). If defenders always
win, chat feels powerless. If they always fall, nobody roots for them. The aid budget stays smaller than the attack
budget so followers can swing a siege but not make it safe.

## Ownership (the loop that brings people back)
- **Free viewers own the villains.** A funded threat takes the top funder's name: "@Kel's Deathclaw". Its kills are
  credited to it and to everyone who funded it. **A named threat that survives a siege comes back:** "@Kel's
  Deathclaw, 3 sieges, 7 kills". A season's Most Wanted board. A free viewer comes back next week because their
  monster is still out there.
- **Followers can be the cavalry.** Aid is credited the same way: "@Mara's supply drop kept the medic alive."
- **Members own the heroes.** A protagonist is a named defender (a pool NPC with its own base form) with persistent
  memory from the perception work: what it saw, who it lost, **which named threat downed it**. That threat becomes its
  nemesis and is weighted to show up in that member's next sieges.
- **Free viewers make villains for paying members.** The conflict between the two groups is the content, and
  neither side needs the other to sign up for anything.

## Protagonists (paid level, after eligibility)
- **Downed means taken, at a price** (host, 2026-12-01). The character always comes back; the price is time and
  scars, never what members pay for. Memories, the diary and the character itself are never lost.
  - Taken in a way that fits the scenario: the Khans take prisoners, the robots drag scavengers into the facility.
  - They **sit out the next stream**, then come back with a **scar** (a permanent mark in their story and on the
    site, maybe a small lasting trait), a **nemesis** (the named threat that took them), and **one step of veterancy
    lost** (they lose earned gear, not the character).
  - **Optional hardcore:** a member can choose a final last stand. If they fall, the character retires as a legend
    (a set piece, a grave, a lasting place on the site) and they start a new protagonist. Never forced.
- **Veterancy, not Vault Rep.** VR goes with the Vault. A protagonist's veterancy is sieges held; it unlocks better
  gear packages. No tiers to keep apart.
- **Standing orders, not controls** (latency): stance (hold the line, fall back, protect the medic), loadout
  between sieges, and decisions put to a vote in the lull ("blow the bridge?"). The game's AI does the fighting.
- **More members than seats:** the T-02 draft code (fresh-first, session wait) carries over to rotate members
  through protagonist seats.
- **The companion site:** the protagonist's diary, memories, nemeses, scars, look and voice (the host's earlier idea,
  see [`tools.md`](../tools.md)). No payment on it.

### Set aside
- **Rescue pot** (others fund a taken protagonist's return in the same stream): host, 2026-12-01: premature. Revisit
  once protagonists exist.

## What carries over, what goes
| Piece | Fate |
| :--- | :--- |
| Tower, VaultStage, stage protocol, OBS card | Kept as is. |
| Iso camera, interior cutaways, camera marks | Kept. A defended interior (the RobCo facility) reads well as a cutaway. |
| Perception (detection records, believed positions) | Kept, and more central: protagonists' memories, nemeses, and the enemy's-eye overlay. |
| MCP tools | Kept. |
| Spawning (`PlaceAtMe` from leveled lists), `GetKiller` | Kept; it's the core of waves and aid now. |
| Templates + census + validator (S-05) | Kept, as siege templates. |
| `jev` on choice beats | Becomes free text to pots, members' lull votes, and the censor for voiced lines. |
| Draft (fresh-first, session wait) | Kept, only for protagonist seats. |
| Vault Rep, tiers, candidates, citizens | Go. Protagonists have veterancy instead. |
| `!<stat>` enlisting | Goes. |
| Vault lobby dioramas (S-07, S-08) | Dropped. The Vault is an occasional siege location. Between sieges the show stays at the place (camp, results card), so no cell change. |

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
- **Handles in the game** (named threats, credits, voiced lines) need a filter before they go on screen or on air.

## Roadmap if accepted
Launch needs steps 1-4 (everyone + followers). Step 5 waits for Affiliate / the Partner Program.
1. **Siege 0** (replaces S-02's goal): 4 defenders at one Goodsprings spot vs one spawned raider wave pushing to a hold
   marker, cleanup off air. Proven when: 6 sieges on autopilot, 0 crashes, readable from iso.
2. **Waves and pots:** mock chat fills attack and aid pots in the lulls; level multipliers; the director budgets;
   overflow to the last stand. Tower-only first (simulate it like T-02), then live.
3. **Named threats and credited aid:** naming by top funder, kill credit, survivors saved and brought back;
   follower check on Twitch and YouTube.
4. **Siege templates:** census, validator, three scenarios (caravan, NCR detachment, trapped scavengers).
5. **Protagonists:** pool defenders bound to paying members, memory, nemesis weighting, taken-and-returned, voiced
   lines, companion site.

## Open (host)
1. **YouTube followers:** accept that only public subscribers are seen, or add the one-time sign-in check (a small
   page, not the companion site)?
