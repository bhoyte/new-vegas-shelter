# The Vault on screen: one room at a time

Host design 2026-11-22. The Vault is a **lobby and showcase**: dwellers waiting for a mission, shown working in their
job rooms, and the place where results are read out. It is not simulated.

## The trick
- All rooms live in **one interior cell**, built as separate **dioramas** far apart from each other (beyond each
  other's fade distance), not as a connected Vault. No ceilings (built open for the iso camera). No RoomMarkers or
  portals needed. One cell means **no loading screens** inside the Vault.
- Each room has an **enable parent** (and one per decor tier, switched on automatically as caps grow).
- Only the room on air and the next room are enabled. Only their dwellers are claimed from the pool, so the
  50-slot actor cache never matters, however many viewers have enlisted.

## The shot cycle (per room, ~15-20 s)
1. **Iso establishing shot** of room A (telephoto, 8-10 s): everyone working, nameplates.
2. **Third-person close-up** on one dweller in room A (6-8 s): name card on the overlay.
   **While this shot is on air**, the stage enables room B, claims and places B's dwellers, and lets them settle
   (the CP2077 rule: spawns happen off camera).
3. **Cut** to room B's iso shot. The jump between dioramas is hidden by the cut, so the Vault reads as contiguous.
4. Room A is disabled and its dwellers released.

## Who appears
- Each room shows up to ~8 waiting dwellers of that job, rotated so everyone waiting gets floor time.
- Close-ups go to the dwellers who have waited longest for a mission, plus fresh enlistees (their "arrival" moment).
- Mission returns: the results card plays over the squad's rooms; survivors are back at work.

## Things to prove in the spike
Telephoto framing per diorama; close-up framing; enable + claim + settle time for a room (must fit inside the
close-up); audio from the focal point; no lighting bleed between dioramas; fps.
