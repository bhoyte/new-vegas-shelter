# ADR-001: Show format and core loop

- **Status:** SUPERSEDED 2026-12-01 by [`ADR-005`](ADR-005-siege-format.md) (chat is the siege, NPCs defend). Kept
  as history. Was ACCEPTED 2026-11-22, revised the same day (Vault becomes a lobby; VR only from missions; citizenship).
- **Lineage:** `kts-zombie` (individual unit ownership), `cp2077-live` (line -> autonomous fights -> lobby).
- A notebook, not marching orders. Change it when the show teaches something.

## Decision

### Missions are the show; the Vault is the lobby
| Layer | What it is | Viewer does |
| :--- | :--- | :--- |
| **Vault** | Showcase of waiting dwellers, one room at a time ([`vault-rooms.md`](../vault-rooms.md)); results read-outs. Jobs are decoration. No simulation. | `!<stat>` to enlist, chat to stay present |
| **Missions** | Templated 3-5 minute fights for squads of 6-8, one tier at a time, every ~8-10 minutes ([`missions.md`](../missions.md)) | Choice beats (free text -> `jev` -> gated option) |

Vault Rep, tiers, packages, citizenship and the draft: [`vault-rep.md`](../vault-rep.md).

### Core loop to prove first
`!strength` -> card -> dweller appears in the Power room -> Tower drafts it at its tier -> mission -> results card ->
VR change -> back in the Vault (or gone, if a candidate died).

### Camera
Fair rotation across Vault rooms; event cuts in missions. No per-viewer camera command.

### Latency rules (2-8 s stream delay)
1. No input window shorter than 30 s.
2. Confirmation is the overlay's job; chat replies batched and capped (8 / 30 s, as CP2077 measured).
3. Every viewer action names the viewer on screen when it lands.

## Reasons
- It is the CP2077 shape that already ran a 16-round program untouched, so most of Tower carries over.
- Removing the Vault simulation removes the open-world RPG weight: no resources, no inventory, no XP.
- Bigger squads, shorter missions and higher frequency give more viewers a turn per hour.
