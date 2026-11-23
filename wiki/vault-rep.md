# Vault Rep, citizenship and the draft

Host design, revised 2026-11-22 (replaces the earlier "VR from Vault work" version). **Starting values, not law:**
every number is a first guess to tune with a mock crowd, then real shows.

## In one paragraph
Type a stat, get a dweller. It waits in the Vault (a showcase, its job is decoration) until Tower calls it up for a
mission at its Vault Rep tier. Missions earn VR; VR unlocks better gear packages and harder missions. Free viewers are
**candidates**: if their dweller dies, it's gone. Paid members are **citizens**: they're recovered, their VR carries
over between campaigns, they reset SPECIAL between campaigns and collect bobbleheads.

## 1. Enlisting: `!<stat>`
- Commands: `!strength` `!perception` `!endurance` `!charisma` `!intelligence` `!agility` `!luck`, plus
  `!str !per !end !cha !int !agi !lck`. No `jev` needed: it's a plain command.
- The chosen stat rolls **8-10**; the other six roll **2-7**. The stat also sets the dweller's Vault job:

  | Stat | Job (room) |
  | :--- | :--- |
  | S | Power |
  | P | Water |
  | E | Security |
  | C | Radio |
  | I | Medical |
  | A | Food |
  | L | Salvage |

- Reply (batched bot line + overlay card): `@name: Vault Candidate, Power. S9 P4 E6 C3 I5 A7 L2. VR 1000.`
- One dweller per viewer. Typing a stat command again shows your card. A candidate re-enlists only after its dweller
  dies; a citizen resets between campaigns.

## 2. Vault Rep
- New dweller: **1000 VR**.
- VR changes **only through missions** (Vault work is ornamental):

  | Result | VR |
  | :--- | :--- |
  | Objective completed, survived | +60 |
  | Objective failed, survived | +20 |
  | Squad MVP (most damage + objective actions, computed in code) | +20 extra |
  | Candidate killed | dweller and VR are gone |
  | Citizen downed and recovered | +0 |

- **Tiers** every 250 VR (about 4-5 successful missions per tier):

  | Tier | VR | Package (gear the Vault trusts you with) |
  | :--- | :--- | :--- |
  | T1 | 1000-1249 | Volunteer (pistol, jumpsuit, 1 stimpak) |
  | T2 | 1250-1499 | Scavenger (varmint rifle, leather armour, 2 stimpaks) |
  | T3 | 1500-1749 | Guard (service rifle, security armour, 3 stimpaks) |
  | T4 | 1750-1999 | Regulator (carbine or shotgun, metal armour, grenade) |
  | T5 | 2000+ | Ranger / Vault Elite (combat armour, best weapons) |

  Item names come only from a census of the game's own records (`FalloutNV.esm` + DLC ESMs).
- **Candidates:** VR lasts the whole campaign (across streams), so a free viewer can climb by running frequent low-tier
  missions. Wiped at campaign end.
- **Citizens:** VR carries over between campaigns, so they reach the top tiers and run the dramatic missions often.

## 3. Citizens (paid members) vs candidates (free)
| | Candidate | Citizen |
| :--- | :--- | :--- |
| Dweller | Lost on death ("recovery not authorized") | Recovered by a Mr. Handy medic team |
| VR | Campaign only | Carries over |
| SPECIAL | Rolled at enlist, fixed | Re-allocated between campaigns (40-point budget, max 10) |
| Bobbleheads | No | Rare mission loot: +1 to that stat, max 10 |
| Later | | Content pack: voice, personality profile, traits |

Stat inflation is fine: tiers never mix, and each tier's missions are tuned for that tier.
**Reality check:** Twitch subs need Affiliate and YouTube memberships need the Partner Program, so launch is
candidates only. Membership status comes from Twitch EventSub / YouTube member data once available.

## Measured (T-02 simulation, 2026-11-22; [`spikes/T-02-vault-sim.md`](spikes/T-02-vault-sim.md))
The rules below run as written in `tower/src/vault.ts`. What the simulation showed:
- **Capacity:** ~46 seats an hour (squad 6-8, a mission every 8-10 min). At 200 viewers half of those who enlist
  never get a seat in that stream (median wait 37 min) under the original rules; at 50 viewers 94% do.
- **Draft order:** "longest wait since the last mission" lets stayers go again before newcomers. **Fresh-first
  adopted 2026-11-22** (host): 50% -> 78% at 200 viewers, 94% -> 98% at 50.
- **Tier choice:** "most present waiting viewers" means a small top tier never runs (0 T3 missions in a 12-stream
  campaign at 200 viewers). **Max-skip 5 adopted 2026-11-22** (host): 12 T3 missions over that campaign.
- **Newcomers vs regulars:** with fresh-first alone, a regular who last played two days ago counted as "waiting
  since then" and went ahead of a newcomer who enlisted today. **Session wait adopted 2026-11-22** (host): wait
  counts from the first chat after 2 h of silence. At 200 viewers (streams 2+): newcomers drafted 44% -> 78%,
  returning 72% -> 68%, people present 60+ min without a seat 4.1 -> 0.2 per stream. No effect at 50 viewers.
- **Tier step:** at 200 viewers a regular gets ~1 mission a stream; 250 VR per tier tops out at T3 over 12 streams;
  150 opens all five. At 50 viewers 250 reaches T5. **Kept at 250** (host, 2026-11-22). Revisit with real audience
  numbers: at 200+ viewers candidates will mostly top out around T3 in a campaign.
- **Presence:** ~11 watching-but-quiet viewers are skipped per draft at 200 viewers (working as designed).
- Lapsed membership at rollover is coded as "retired like a candidate" (unconfirmed).

## 4. The draft (automatic)
- A mission has a tier and a squad size of **6-8**. Only dwellers of **that tier** go. High and low never mix.
- **Present:** a viewer must have chatted in the last 15 minutes to be drafted, so nobody's dweller fights while they're
  away. (It earns nothing; it only avoids empty seats.)
- **Order inside a tier:** anyone with no mission in the last **4 hours** (in practice: hasn't played this stream)
  goes first; then longest wait, counted from the later of their last mission (or enlisting) and the start of
  their current chat session (first line after 2 h of silence). (Fresh-first and session wait, host 2026-11-22;
  it was pure longest-wait since the last mission before.)
- **Day labor:** AI house NPCs fill empty seats; they rank below candidates and never vote, and never earn VR or MVP.
- **Which tier runs next:** the tier with the most present, waiting viewers, but a tier needs **at least 2 viewers** to
  run (otherwise the mission stars AI). **Except:** a tier with 2+ present viewers that sat out the last **5** missions
  runs next (max-skip, host 2026-11-22), so a small top tier still gets missions.
- Cadence: a mission every ~8-10 minutes, each 3-5 minutes of play (see [`missions.md`](missions.md)).

## 5. Caps
Caps come from missions and only show how advanced the Vault is. Upgrades happen automatically at thresholds (room
decor tiers switch on). Nobody spends caps; nothing fills up; no power or water simulation.
