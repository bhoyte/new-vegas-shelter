# Sieges: one machine, many places

Host design 2026-12-01 ([`ADR-005`](decisions/ADR-005-siege-format.md)). Replaces [`missions.md`](missions.md).
**Starting values, not law:** every number here is a first guess to tune with a mock crowd, then real shows.

Same rule the missions design had: **every siege is the same machine with different data.** No per-siege scripts.
If an idea can't be expressed in the template fields, it doesn't ship.

## In one paragraph
NPCs defend a place in a familiar New Vegas setting. Chat attacks them in waves, paid for with caps, and can also
send help. Between waves there's a lull where the pots fill. The game's own AI does all the fighting. The defenders
hold or fall, and the results card names who did what.

## Shape of a siege (first guess: 12-20 min)
1. **Setup** (iso establishing shot): the place, the defenders, the protagonists by name, what they're short of. The
   threat menu, the aid menu and the pots open.
2. **Lull, then wave**, 3-5 times.
   - In the lull (30-60 s) pots fill and defenders reposition.
   - When it ends, funded threats spawn **off camera** at the template's spawn markers and push toward the hold
     marker. Funded aid lands at the same moment.
3. **Last stand:** the final wave gets everything chat saved up (see the director budget).
4. **Result:** defenders hold (they win) or fall (chat wins). Results card: who held, who fell, which named threats
   did the damage, who funded them, who sent help.

**Latency:** lulls are the input windows (30 s or more, AGENTS.md rule 7). Threats and aid land at the next wave, not
the next second, so 2-8 s of stream delay never matters.

**Between sieges** the show stays at the place: camp, the results card, the Most Wanted board. No cell change, so no
loading screen between sieges at the same place.

## Template (data, validated against the census)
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
- **The menus fit the place.** The Khan scenario sells Khan raiding parties; the RobCo facility sells malfunctioning
  robots. Chat buys chaos, but it's lore-accurate chaos, and every template feels different.
- **Garrison:** the host's NPCs that defend every siege. **Protagonist seats** are filled by paying members' named
  defenders when there are any ([`audience.md`](audience.md)); empty seats go to the garrison.
- Item, NPC and place names come only from the census of the game's own records (`FalloutNV.esm` + DLC ESMs).

### Starting scenarios
1. A caravan and its guards holding off raiders.
2. An NCR detachment lost in Great Khan territory.
3. Scavengers trapped in a dead RobCo facility.
Each needs a lore check against the census (a real place, its navmesh, markers that work).

**The Vault** is an occasional set piece: a siege template whose location is a Vault. Nothing else of the Vault
design stays ([`vault-rooms.md`](vault-rooms.md)).

## The director budget (the balance knob)
- Each wave has an **attack budget** and an **aid budget** from the template. Chat can't spend past either.
- **Attack overflow rolls into the next wave**, so a chat that saves up builds to a huge last stand: a climax without
  any script.
- The aid budget stays smaller than the attack budget, so the defence can swing a siege but not make it safe.
- Code tunes the budgets between sieges toward a target hold rate (first guess: defenders hold ~50-60%). If defenders
  always win, chat feels powerless. If they always fall, nobody roots for them.
- Code owns every number here (ADR-002): what spawned, who funded it, who killed whom.

## LLM-written templates
- An LLM writes templates **offline, in batches**, from the census and these rules.
- A validator checks every template (schema, ids exist in the census, budgets, menus fit the place, text length, no
  forbidden content) before the host approves it into the pool.
- Tower shuffles the approved pool, no repeat of a template within the last N sieges.

## Engine questions (not proven)
- **How many actors fight at once before fps drops.** Waves stack up; measure at Goodsprings first. Limit to watch:
  GMST `iAINumberActorsComplexScene` (default 20, hard array 50; [`ADR-004`](decisions/ADR-004-engine-ladder.md)).
- **Cleanup.** Deleting the last fight's actors and spawning at once crashed the game once (a freed ref ID reused,
  [`spikes/S-02`](spikes/S-02-squad-fight.md)). Leave bodies until the siege ends, then clean up off air. Measure before
  trusting it.
- **Attackers push in, defenders hold.** Spawned attackers need a package to travel to the hold marker; defenders need
  guard or sandbox packages on it.
- **Names.** xNVSE `SetName` names a base form, so every ref of that base shares it. A named threat needs its own
  base form (a pool, like the old dweller pool) unless a per-ref name command exists. Check JIP, JohnnyGuitar and
  ShowOff.
- **Kill credit.** `GetKiller` named 2 of 6 in the first fight and 4 of 4 later (S-02). An `OnDeath`/`OnHit` handler
  may make it exact.
- **Aid.** How a supply drop, a medic or reinforcements appear in the game (spawn, `AddItem`, heal) isn't tried yet.
