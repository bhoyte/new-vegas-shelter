# The audience: levels, caps, named threats, protagonists

Host design 2026-12-01 ([`ADR-005`](decisions/ADR-005-siege-format.md)). Replaces [`vault-rep.md`](vault-rep.md).
**Starting values, not law:** every number here is a first guess to tune with a mock crowd, then real shows.

## Two levels
| | Caps | Attack (fund waves) | Aid (fund help for NPCs and protagonists) | Protagonist, companion site, voiced lines, memory |
| :--- | :--- | :--- | :--- | :--- |
| **Everyone** | 1x | yes | yes | no |
| **Paying monthly** (Twitch sub; YouTube channel membership) | 3x | yes | yes, except for their own protagonist | yes |

- **Everyone picks a side, every lull,** with nothing to sign up for. Saving the caravan, or burning it, is the hook
  for people we haven't sold yet, and it costs them nothing.
- **Only paying members are protagonists** (below).
- **No payment on the website.** Monthly payment is a Twitch sub or a YouTube channel membership only. Twitch subs
  need Affiliate and YouTube memberships need the Partner Program, so **launch is the everyone level**; the paid level
  rolls out once the channel is eligible.
- **Seeing who pays:** Twitch marks subscribers on every chat message (the subscriber badge; EventSub has sub
  events). YouTube's chat data flags channel members (`isChatSponsor`). No extra step for the viewer.

## Caps
- **Earned by chatting**, no enlisting:
  - a bonus for your first line of a stream;
  - a trickle while present (chatted in the last 15 min; Tower already tracks this);
  - paying members earn 3x.
- **Spent only by pooling.** Each threat and each aid is a shared pot shown on screen as a filling bar. Plain words
  count ("send the deathclaw", "get them a medic"): `jev` maps free text to a pot.
- **Nobody buys the outcome:** one viewer can put in at most ~25% of a pot.
- **Caps expire at the end of every stream** (host). Every stream starts even; no hoarding; a newcomer matters as much
  as a regular.
- **Never bought with money, never cashed out, never won.** Caps buy chaos or help; there's no prize. That keeps us
  clear of gambling problems (still check each platform's rules before launch).
- **Ledger:** Tower's database keeps one row per change (viewer, stream, amount, reason, siege), like the VR ledger
  did. Today caps are one Vault-wide number (`meta` in `tower/src/vault.ts`) that nobody spends, so this is new work.

Prices and budgets: [`sieges.md`](sieges.md).

## Named threats and credited aid (ownership for everyone)
- A funded threat takes the **top funder's name**: "@Kel's Deathclaw". Its kills are credited to it and to everyone
  who funded it, in the kill feed and on the results card.
- **A named threat that survives a siege comes back:** "@Kel's Deathclaw, 3 sieges, 7 kills". A season's **Most
  Wanted** board (season length not set). A free viewer comes back next week because their monster is still out
  there.
- **Aid is credited the same way:** "@Mara's supply drop kept the medic alive." Anyone can be the cavalry.
- Handles go on screen and on air, so they pass a filter first.

## Protagonists (paying members, after eligibility)
A protagonist is a member's named defender: a pool NPC with its own base form, filling a protagonist seat in a siege.

- **Persistent memory** from the perception work ([`perception.md`](perception.md)): what it saw, who it lost,
  **which named threat took it**. That threat becomes its **nemesis** and is weighted to show up in that member's next
  sieges. Free viewers make villains for paying members; the conflict between the two groups is the content.
- **Voiced lines:** the member types a line, `jev` censors it and rewrites it in lore, TTS speaks it (through OBS
  first; voice inside the game isn't proven).
- **The companion site:** the protagonist's diary, memories, nemeses, scars, look and voice. No payment on it.
- **Standing orders, not controls** (latency): stance (hold the line, fall back, protect the medic), loadout between
  sieges, and decisions put to a vote in the lull ("blow the bridge?"). The game's AI does the fighting.
- **No self-aid:** a member can't fund aid while their protagonist is in the siege. Everyone else can help them.

### Taken, at a price (host, 2026-12-01)
The character always comes back; the price is time and scars, never what members pay for. Memories, the diary and
the character itself are never lost.
- A downed protagonist is **taken**, in a way that fits the scenario: the Khans take prisoners, the robots drag
  scavengers into the facility.
- They **sit out the next stream**, then come back with:
  - a **scar**: a permanent mark in their story and on the site, maybe a small lasting trait;
  - a **nemesis**: the named threat that took them;
  - **one step of veterancy lost**: they lose earned gear, not the character.
- **Optional hardcore:** a member can choose a final last stand. If they fall, the character retires as a legend (a
  set piece, a grave, a lasting place on the site) and they start a new protagonist. Never forced.

### Veterancy
Sieges held, counted per protagonist. Steps unlock better gear packages. Steps and packages aren't set; the old tier
packages (Volunteer, Scavenger, Guard, Regulator, Ranger) are a starting point. Item names come only from the census.

### More members than seats
A siege has a few protagonist seats (the template sets how many; first guess 3). The T-02 draft rules carry over to
rotate members through them:
- **Present:** only members who chatted in the last 15 minutes are seated.
- **Fresh-first:** a member with no siege in the last 4 h goes first.
- **Session wait:** waiting counts from their first chat after 2 h of silence, not from a siege days ago.
- Arithmetic, not measured: 3 seats every 15-20 min is 9-12 seats an hour, so past about 10 present members some
  wait a whole siege or more. T-02's measured numbers were for 6-8 seats every 8-10 min; rerun the simulation with
  siege numbers before trusting either. Raw T-02 results stay in [`spikes/T-02`](spikes/T-02-vault-sim.md).

## Set aside
- **A follower level** (YouTube subscribe / Twitch follow for 2x caps and aid), host 2026-12-01: too much friction.
  - YouTube shows a channel only its **public** subscribers (Data API `subscriptions.list` with `mySubscribers`, and
    Studio's recent subscribers alike), and subscriptions are private by default. Sources:
    [subscriptions.list](https://developers.google.com/youtube/v3/docs/subscriptions/list),
    [Check your recent subscribers](https://support.google.com/youtube/answer/7280745).
  - The reliable check is a viewer signing in once and granting our app access to their own subscriptions. That
    needs Google's app review (a sensitive permission, as far as we know), a public page, and rechecks for
    unsubscribes.
  - Twitch follows are readable with a moderator token, but one platform alone isn't worth a level.
- **Rescue pot** (others fund a taken protagonist's return in the same stream): premature. Revisit once protagonists
  exist.
- **A personal dweller for every viewer, Vault Rep, tiers, candidates and citizens:** the old design
  ([`vault-rep.md`](vault-rep.md)). Replaced because it only served people who had already signed up.
