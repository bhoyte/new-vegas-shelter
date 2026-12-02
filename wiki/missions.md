# Missions (superseded)

**Superseded 2026-12-01 by [`ADR-005`](decisions/ADR-005-siege-format.md).** The current design is
[`sieges.md`](sieges.md). The full old page is in git history (last version at commit `da6f166`).

## What it was (host design, 2026-11-22)
Templated 3-5 minute fights for squads of 6-8 dwellers, one VR tier at a time, every ~8-10 minutes: briefing,
insertion at a start marker, play, extraction. Four objectives (`clear`, `grab`, `hold`, `escort`). One or two
**choice beats** per mission: 2-4 options gated by the squad's best stats, a 30 s window, `jev` mapping free text to
an unlocked option, outcomes `fight` / `bypass` / `reward` / `ambush` / `trade`.

## What lives on
- **One machine, many templates; no per-mission scripts.** The same rule runs sieges.
- **Templates written offline by an LLM from the census, checked by a validator, approved by the host.** Now siege
  templates.
- **`hold`** is the siege's only objective now.
- **`jev` mapping free text to a choice:** now free text to pots, and members' votes in the lull.
- Stat-gated choice beats went with the dwellers' SPECIAL stats.
