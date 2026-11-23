# Glossary

| Term | Meaning |
| :--- | :--- |
| **Vault** | The lobby: one interior cell of separate room dioramas, shown one room at a time. Not simulated. |
| **Room** | A diorama tied to one SPECIAL stat (S Power, P Water, E Security, C Radio, I Medical, A Food, L Salvage). |
| **Dweller** | A viewer's named unit, enlisted with `!<stat>`. Lives in Tower's database; drawn by a pool NPC. |
| **Pool dweller** | A pre-placed, disabled NPC with its own base form, claimed for a viewer when needed. |
| **Candidate** | A free viewer's dweller. Lost on death; VR lasts one campaign. |
| **Citizen** | A paid member's dweller. Recovered on death; VR carries over; SPECIAL reset between campaigns; bobbleheads. |
| **Campaign** | A season (about 3 weeks). Candidates reset at its end. |
| **VR (Vault Rep)** | Trust score earned only on missions. Starts at 1000; tiers every 250. |
| **Tier** | VR band (T1-T5). Sets the package and which missions a dweller can be drafted into. Tiers never mix. |
| **Package** | The fixed gear set for a tier. Nobody picks items. |
| **Day labor** | AI house NPCs that fill empty squad seats; rank below candidates; never vote. |
| **Mission** | A 3-5 minute run of the mission machine from a template: location, objective, hostiles, choice beats. |
| **Template** | Mission data written by an LLM offline, validated against the census, approved by the host. |
| **Choice beat** | A pause with 2-4 options gated by the squad's best stats; `jev` maps free text to an unlocked option. |
| **Present** | Chatted in the last 15 minutes; only present viewers are drafted. |
| **Fresh-first** | Draft rule (on since 2026-11-22): a dweller with no mission in 4 h goes before anyone who played more recently. |
| **Max-skip** | Tier-choice rule (on since 2026-11-22, N = 5): a tier with 2+ present viewers that sat out the last N missions runs next. |
| **Session wait** | Draft lever (off until the host decides): a viewer's wait counts from their first chat after 2 h of silence, not from a mission days ago. |
| **Desk** | `tower/src/desk.ts`: chat lines in, Vault changes, bot lines out; the show and the simulation share it. |
| **Bobblehead** | Citizen-only rare loot: +1 to one stat, max 10. |
| **Caps** | Vault-wide progress counter from missions; upgrades happen automatically. |
| **Census** | List of the game's own records (cells, markers, NPCs, items) that templates and packages may use. |
| **Focal point** | Where the invisible player stands; the camera is offset from it. |
| **Broadcast save** | The one clean save every show boots from. Never overwritten during a show. |
| **Hydrate** | Tower sending the database state to the stage after boot or a crash. |
| **Tower, Stage, Gate, Macro, Producer, Reflex cut, HOLD** | As in `cp2077-live/wiki/glossary.md`. |
