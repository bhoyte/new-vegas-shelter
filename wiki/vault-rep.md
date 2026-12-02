# Vault Rep, citizenship and the draft (superseded)

**Superseded 2026-12-01 by [`ADR-005`](decisions/ADR-005-siege-format.md).** The current design is
[`audience.md`](audience.md) (levels, caps, protagonists) and [`sieges.md`](sieges.md) (the format). The full old page
is in git history (last version at commit `da6f166`).

## What it was (host design, 2026-11-22)
Every viewer typed `!<stat>` to enlist a Vault dweller. Dwellers waited in the Vault until Tower drafted them, by
Vault Rep (VR) tier, into 3-5 minute missions. Missions earned VR; VR tiers (every 250) unlocked gear packages.
Free viewers were candidates (dweller and VR gone on death); paid members were citizens (recovered, VR carried over,
SPECIAL reset between campaigns, bobbleheads). Caps were one Vault-wide progress number nobody spent.

## Why it was replaced
Every hook in it served people who had already enlisted, and seats were the bottleneck: in T-02, at 200 viewers,
many who enlisted got no mission in a stream.

## What lives on
- **The draft rules** (present, fresh-first, session wait) rotate paying members through protagonist seats
  ([`audience.md`](audience.md)). Max-skip and the tier step went with the tiers.
- **The tier packages** (Volunteer, Scavenger, Guard, Regulator, Ranger) are a starting point for veterancy steps.
- **T-02's measurements** stay in [`spikes/T-02`](spikes/T-02-vault-sim.md) as history and as the method.
- **Code:** `tower/src/vault.ts`, `desk.ts`, `sim.ts` and the Vault MCP tools still implement this design. Nothing has
  been changed there yet.
