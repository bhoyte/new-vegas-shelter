# Dead ends (`new-vegas-shelter`)

Things we built, measured and stopped. Each entry says what we tried, what we learned that still holds, why we stopped,
and where the code is kept. Nothing here is a rule; it's what saves the next person a day.

## Bystander gunfire cues (`hearing.ts`), 2026-12-04/05: stopped by the host

**Goal (host):** when an NPC fires, the NPCs around it should notice, as in real life or a modern game. Vanilla FNV only
lets the shooter's enemies react; townsfolk and friends keep walking.

**What we built:** Tower heard every NPC shot (VaultStage 0.6.0 noise records + hits) and cued every non-fighting NPC
within 5000: freeze (`SetRestrained`), draw (`SetAlert 1`), turn to the shots (`SetAngle Z` in 30-degree steps), and later
run away (unarmed) or walk part way toward the shots (armed) with a travel package to a marker. Measured: cue began
250-350 ms after the shot; in A/B runs the bystander faced the shots 3/3 with hearing on, 0/3 off.

**Why we stopped (host, 2026-12-05 11:00):** the stop-and-turn reads as jerky and robotic on screen. We were rewriting
engine behavior for effect ("frankensteining") and building logistics we'd have to untangle later: freezes, overridden
facing, moving actors to markers, releasing them, a marker pool. Numbers said it worked; the picture said it didn't. For
a show, the picture wins.

**Code:** branch `experiment/bystander-cues`, tag `dead-end/bystander-cues` (last state, including the roster fix and the
final run's log). `main` reverted it in one commit; nothing of it runs in Tower.

**What still holds (measured in game, use freely):**
- `Look <ref>` does not turn a free NPC's body (0/9). `SetAlert 1` draws the weapon (9/9) but doesn't turn.
- A restrained (`SetRestrained 1`) actor doesn't turn on its own; `SetAngle Z` still turns it. Stepped `SetAngle` is a
  rotation of the whole model in place: no turning animation, which is what looks robotic.
- A walking NPC's own AI resets its facing within about a second of a `SetAngle`.
- `DefaultTravelToLinkedPackage64` (FalloutNV.esm `0017BA1E`, travel to linked ref, radius 64) + JIP `SetLinkedReference`
  to a marker we place + `AddScriptPackage` sends any NPC to any point: walk ~97 u/s, run (`SetForceRun 1`) ~370 u/s,
  stops ~60 from the mark. `RemoveScriptPackage`, `SetLinkedReference` (no target), `EvaluatePackage` hand it back to
  its own package (checked: back to `GSSettlerSandbox`).
- **Deleting a marker an actor's package points at** is the likeliest cause of the 01:05 crash (`TESPackage::GetLocationCoord`,
  AI thread; strong evidence, not reproduced: `engine-facts.md` 2026-12-05).
- FalloutNV.esm has 15 FleeNotCombat packages (e.g. `GoodspringsFleePackage` `00107480`) and 100 travel-to-linked-ref
  packages (census of PACK records, 2026-12-05).
- Goodsprings settlers within a few hundred units of a fight run off by themselves (vanilla); farther away they ignore it.
- `PlaceAtMe` with a large distance doesn't put the actor that far (asked 2000-2500, got 40-1960). An actor spawned at
  one spot and moved calls the spawn spot home and walks back to it; spawn it where it should stay (a marker's
  `PlaceAtMe`).
- Weapon-drawn as a cue was clean (6/6 vs 0/6) and costs one command; it's the one piece that looked natural.

**What stays from the same work (not a dead end):** VaultStage 0.6.0 game events and the engine noise records
(`detection-formula.md`), and the perception log.

**If gunfire attention comes back,** start from the engine's own reactions (who already reacts, and why: factions,
aggression, the detection events the engine makes for hostiles) and from animation-driven behavior (packages, idles),
not from moving actors by hand.
