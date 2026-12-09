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

## NVHR built from GitHub source (`iranrmrf/Heap-Replacer` `v4.1`), 2026-12-08: rejected (2/2 crashes)

**Goal (ADR-006):** test whether New Vegas Heap Replacer eliminates the Dec 5-6 vanilla heap-0 free-list corruption
crash family (`0x00aaa60a`).

**What we built and measured:** cloned `github.com/iranrmrf/Heap-Replacer` (`ref/Heap-Replacer`), compiled 32-bit x86
`d3dx9_38.dll` + AVX2 `nvhr_avx2.dll` (`v4.1`, commit `ec85dc9`) with MSVC v143, and installed with `-Quiet`
(`d3dx9_38.tmp` to hide the startup console, which had otherwise collided with Steam launch). Boot via Steam was clean
(`hr.log` showed all 30 mheap pools + dheap blocks + per-thread sheaps, 60.1 fps).

**Why we stopped (rolled back via `tools/fnv-install-nvhr.ps1 -Undo`):**
- Crashed **2 out of 2 runs** on the very first `PlaceAtMe XMarkerHeading 1` (before Round 1 even finished placing
  markers), with the **exact same instruction (`0x004EFFEA`, `NiAVObject::UpdateTimeControllers`)** and a **player X
  coordinate float overwritten into a live `NiNode` pointer (`eax`/`edx`)**:
  - Run 1 (18:54, at site 2 `-52224`): `eax = edx = 0xC74C0000` (`-52224.0f` IEEE-754) on `VERT5Merc01REF`.
  - Run 2 (19:02, in place at `-57164.4`, zero teleport): `eax = edx = 0xC75F4C65` (`-57164.395f` IEEE-754) on
    `WastelandShrub01`.
- Zero vanilla runs on Dec 5-6 ever crashed at `0x004EFFEA`. Notably, `v4.1..master` on GitHub has later commits titled
  `fix cells still existing in address array after removal` (`5fbaf6e`) and `fix coalescing issue` (`549e539`), and
  Viva New Vegas later dropped NVHR over stability risks.

**What still holds:**
- `tools/fnv-install-nvhr.ps1` and `tools/jobs/nvhr-soak.ps1` remain in the repo if the host ever wants to test the
  official Nexus 4.3 binary instead of the 2022 GitHub source.
- Reducing FNV heap churn directly via **VaultStage 0.7.0 `scene.snapshot`** (replacing ~150 script evals/tick with 1
  read-only C++ pass) and testing `NVTF.ini` `iReplaceTextureCreationLocks = 1` are safer stability levers.
