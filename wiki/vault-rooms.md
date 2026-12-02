# The Vault on screen (superseded)

**Superseded 2026-12-01 by [`ADR-005`](decisions/ADR-005-siege-format.md).** There's no Vault lobby any more. The
Vault is an occasional siege location ([`sieges.md`](sieges.md)). The full old page is in git history (last version
at commit `da6f166`).

## What it was (host design, 2026-11-22)
A lobby showing waiting dwellers at work, one room at a time. Seven rooms (one per SPECIAL stat) built as separate
dioramas far apart in one interior cell, with no ceilings for the iso camera. A shot cycle of iso establishing shot,
third-person close-up, cut to the next room, with the next room enabled and populated off camera during the
close-up so the jump between dioramas was hidden by the cut. Decor tiers switched on as Vault caps grew.

## Ideas worth keeping (not proven; never built)
- **Prepare the next shot off camera while the current one is on air.** The same trick suits spawning a wave during
  a lull.
- **One cell, dioramas beyond each other's fade distance, enable parents:** a way to build a set piece without
  loading screens, if a Vault siege ever needs one.
