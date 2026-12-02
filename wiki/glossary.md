# Glossary

Rewritten 2026-12-01 for the siege format ([`ADR-005`](decisions/ADR-005-siege-format.md)). Old Vault terms (dweller,
candidate, citizen, VR, tier, room, day labor, choice beat) are in the superseded pages and git history.

| Term | Meaning |
| :--- | :--- |
| **Siege** | One run of the siege machine from a template: setup, 3-5 waves with lulls, last stand, result. 12-20 min (first guess). [`sieges.md`](sieges.md) |
| **Template** | Siege data written by an LLM offline, validated against the census, approved by the host: place, defenders, menus, waves, budgets, lines. |
| **Scenario** | The story a template tells ("a caravan broke an axle south of Primm"). |
| **Defenders** | The NPCs holding the place: the garrison plus any protagonists. The good guys. |
| **Garrison** | The host's AI defenders in every siege; they also fill empty protagonist seats. |
| **Hold** | The marker the defenders hold and the attackers push toward. Defenders who hold it to the end win. |
| **Wave** | Funded threats spawning off camera and pushing in, plus any funded aid, all at once when a lull ends. |
| **Lull** | The 30-60 s between waves: the input window. Pots fill, defenders reposition, members vote. |
| **Last stand** | The final wave; it gets all the attack overflow chat saved up. |
| **Caps** | What chatters earn by chatting and spend by pooling. Votes, not money: never bought, cashed out or won; expire every stream. [`audience.md`](audience.md) |
| **Pot** | A shared on-screen bar for one threat or one aid. Fills from many viewers (max ~25% each); when full, the item lands at the next wave. |
| **Attack / aid** | The two kinds of pot: threats against the defenders, help for them. Everyone can fund both. |
| **Threat menu / aid menu** | What a template sells, fitted to the place (Khan raiders in Khan territory, robots in a RobCo facility). |
| **Director budget** | Per-wave limits on attack and aid spending; attack overflow rolls into the next wave. Code tunes budgets toward a target hold rate. |
| **Named threat** | A funded threat bearing its top funder's name ("@Kel's Deathclaw"). Kills are credited to it and its funders; it comes back if it survives. |
| **Most Wanted** | The board of named threats still alive, by kills and sieges survived. Season length not set. |
| **Member** | A paying monthly viewer (Twitch sub, YouTube channel membership). 3x caps; can be a protagonist. |
| **Protagonist** | A member's named defender (pool NPC with its own base form) with persistent memory, the companion site and voiced lines. Its owner can't aid it. |
| **Taken** | What happens to a downed protagonist: out for the next stream, back with a scar, a nemesis and one veterancy step lost. |
| **Scar** | A permanent mark in a protagonist's story (and maybe a small trait) from being taken. |
| **Nemesis** | The named threat that took a protagonist; weighted to appear in that member's later sieges. |
| **Veterancy** | A protagonist's sieges held. Steps unlock gear packages. Replaces Vault Rep. |
| **Package** | The fixed gear set for a veterancy step. Nobody picks items. |
| **Present** | Chatted in the last 15 minutes. Present viewers earn the caps trickle; only present members get protagonist seats. |
| **Fresh-first / session wait** | T-02's draft rules, now for protagonist seats: no siege in 4 h goes first; waiting counts from the first chat after 2 h of silence. |
| **Census** | List of the game's own records (cells, markers, NPCs, items) that templates and packages may use. |
| **Desk** | `tower/src/desk.ts`: chat lines in, state changes, bot lines out; the show and the simulation share it. (Still built for the Vault design.) |
| **Focal point** | Where the invisible player stands; the camera is offset from it. |
| **Broadcast save** | The one clean save every show boots from. Never overwritten during a show. |
| **Hydrate** | Tower sending the database state to the stage after boot or a crash. |
| **Tower, Stage, Gate, Macro, Producer, Reflex cut, HOLD** | As in `cp2077-live/wiki/glossary.md`. |
