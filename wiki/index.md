# Wiki Index (`new-vegas-shelter`)

The wiki is a notebook, not marching orders. Discovered truths win; update the page when they do.

## Working memory
- [`now.md`](now.md) — current state and the next physical step.
- [`../HANDOFF.md`](../HANDOFF.md) — handoff to Claude Code.
- [`sieges.md`](sieges.md) — the siege machine: shape, template schema, threat and aid menus, director budget, engine questions.
- [`audience.md`](audience.md) — two levels, caps and pots, named threats, protagonists (taken, scars, veterancy, seats), set-aside ideas.
- [`roadmap.md`](roadmap.md) — spikes with pass conditions; the siege first (S-10 to S-13), protagonists after eligibility.
- [`camera.md`](camera.md) — iso views per locale: F10 / F11, the views that work, what we've seen.
- [`tools.md`](tools.md) — Tower's MCP tools for agents: the list, scopes (host / member), what they found.
- [`perception.md`](perception.md) — what NPCs perceive: detection, sight, activity, navmesh; proven readers and the gaps.
- [`detection-formula.md`](detection-formula.md) — the engine's sight/sound detection formula from fnv_decomp, confirmed in game (99% of samples; sneak predicted exactly).
- [`holding-ground.md`](holding-ground.md) — research: can NPCs guard a fixed point in a fight? Guard + Continue During Combat, combat radius, vanilla Hoover Dam precedent, experiments proposed.
- [`places.md`](places.md) — Tower's own map of the Mojave: ground, water and residents per cell from FalloutNV.esm, open sites, moving the player (player_goto).
- [`npc-direction.md`](npc-direction.md) — research: telling one NPC what to do (go, patrol, hang around, use, gesture, shoot, look); 209 vanilla linked-ref packages, script verbs, probes proposed.
- [`engine-facts.md`](engine-facts.md) — brief's engine claims checked against `fnv_decomp`, with addresses.
- [`dead-ends.md`](dead-ends.md) — what we built, measured and stopped, and what still holds (bystander gunfire cues, 2026-12-05).
- [`stage-protocol.md`](stage-protocol.md) — Tower ↔ VaultStage protocol v3 (draft).
- [`host-stack.md`](host-stack.md) — install facts and the stack to pin.
- [`review-2026-12-09-aistudio-part2.md`](review-2026-12-09-aistudio-part2.md) — preserved backlog insights from the 2026-12-09 AI Studio continuation ("Passive Gaming" Two-Speed sim + Directive Compiler, Username-Indexed VODs, 4-rung onboarding, multi-species Silhouette Roster, 3-tier Mojave scale / A-B dual-stage), grounded against `d7cbd4a` (not an ADR-006 pivot).
- [`review-2026-12-07-aistudio.md`](review-2026-12-07-aistudio.md) — local-grounded review of the 2026-12-07 AI Studio evaluation & "Living Mojave" show direction, perception completion gaps, and open forks vs ADR-005.
- [`review-2026-11-21-brief.md`](review-2026-11-21-brief.md) — review of the original brief (history; the design has moved on).
- Superseded (history stubs): [`vault-rep.md`](vault-rep.md), [`missions.md`](missions.md), [`vault-rooms.md`](vault-rooms.md), [`dialogue.md`](dialogue.md).
- [`glossary.md`](glossary.md) — terms.

## Decisions
- [`ADR-001`](decisions/ADR-001-show-format-and-core-loop.md) — SUPERSEDED 2026-12-01 by ADR-005: missions are the show, the Vault is the lobby.
- [`ADR-002`](decisions/ADR-002-models-and-viewer-text.md) — ACCEPTED (revised): `jev` classifies, LLM writes templates offline, code measures.
- [`ADR-003`](decisions/ADR-003-control-plane-and-state.md) — ACCEPTED (flexible): reuse Tower; SQLite source of truth; broadcast save + hydrate.
- [`ADR-004`](decisions/ADR-004-engine-ladder.md) — ACCEPTED (gives way to discovered truths): data first, hooks last.
- [`ADR-005`](decisions/ADR-005-siege-format.md) — EVOLVED 2026-12-07 by ADR-006: chat is the siege, NPCs defend; everyone attacks or aids; paying members are protagonists.
- [`ADR-006`](decisions/ADR-006-living-mojave.md) — ACCEPTED 2026-12-07: Living Mojave hub + rotating activities (saloon downtime, tribunals, shakedowns, Thorn combine, night watch, sieges); paying members return with debuffs/nemesis, non-payer deaths decided by Roman vote (10+ to live, group vote for multiple, no coin flip); stream-expiring caps, no betting; head-following subtitles + Radio DJ, no lip-sync; build order: NVHR -> VaultStage upgrades -> Perception -> Living Mojave slice.

## Spikes (`spikes/`)
- [`T-01`](spikes/T-01-tower-copy.md) — Tower copied to `tower/` on port 7078. PASSED 2026-11-22.
- [`S-00`](spikes/S-00-install-list.md) — game stack installed, pinned and booted to the baseline save. PASSED 2026-11-26.
  Build tools installed too (MSVC x86, CMake, xNVSE source, fnv_decomp in `ref/`).
- [`S-01`](spikes/S-01-stage-bridge.md) — VaultStage plugin: file bridge, heartbeat, handshake. PASSED 2026-11-26 (OBS card: mock only).
- [`B-01`](spikes/B-01-perception-bench.md) — the perception bench: one NPC, recipes, a battery of experiments. P0 green in game 2026-12-01; battery 1 run (sight ladder, memory); light, view cone, sneak need an open spot.
- [`T-02`](spikes/T-02-vault-sim.md) — Vault model + 200-viewer simulation. PASSED at launch scale 2026-11-22.
  Built for the old design; its draft rules now rotate protagonist seats.
  Raw outputs in [`spikes/T-02-runs/`](spikes/T-02-runs/).

## Lineage
- `../cp2077-live` — the first show: Tower, stage protocol v2, director, chat queue, broadcast program, soak method.
- `kts-zombie` — individual unit ownership, pre-commitment.
- `momusdigital/fnv_decomp` — reference decompilation of FalloutNV.exe 1.4.0.525 (Steam).
