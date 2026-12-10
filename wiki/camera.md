# Camera: iso views per locale

Notebook of what we've seen work. Built up as we go (host, 2026-11-27: "we'll start to get a sense of what works as
we go instead of trying to pre-think everything"). Locales get picked ahead of time; the host sets the camera by hand
until it looks right and marks it.

## The wide shot (host's guideline, 2026-11-27)
A guideline to keep in mind, not a rule. The host makes the call on each view.
- **Framing:** corner to corner. However big the place is, its two furthest opposite corners roughly touch the edges
  of the screen. This is the standard wide shot for an area. Other shots can be marked too.
- **Orientation:** whichever way shows the most rooms. The player's facing doesn't matter. Goodsprings Home has five
  rooms; the chosen angle keeps the three largest in view.

## How it works today
- **Shots relative to NPCs** (2026-12-01, the bench): `camPose` in `server.ts` puts the free camera at an absolute eye
  pose with `camOverhead`'s mechanics. The bench computes `pov` (at an NPC's eyes, 25 forward, looking its way),
  `closeup`, `two` (side-on to two actors) and `overhead` from the actors' positions and headings
  ([`spikes/B-01`](spikes/B-01-perception-bench.md)). Not tried in game yet.
- **F10** (or Tower's camera button): iso overhead <-> first person. Outside: 2200 up, 55 deg, fov 30. Inside: a ray
  straight up finds the ceiling and the camera goes 356 above it, 42 deg down, fov 70, back 0.81 x its height
  (the host's first saloon view). The host then adjusts with the free camera (`tfc` is on).
- **F11** (or "Mark this view" in Tower): measures the camera (position, pitch, heading, fov, the cell, the player,
  the ceiling) and presses Print Screen for a JPEG of the view. Each mark is one line in
  [`../raw/camera-marks/marks.jsonl`](../raw/camera-marks/marks.jsonl) with its image next to it (append-only, like
  the rest of `raw/`). A menu click plays in the game when a mark is taken.
- How the camera is measured, and the commands behind it: [`engine-facts.md`](engine-facts.md) (reticle rays,
  `GetP2PRayCastRange`).

## Views that work (host's call)
fov 70 for all. "Above ceiling" = camera height over the first ceiling straight above the player.

| Locale (cell) | Above feet | Above ceiling | Back | Pitch | Mark |
| :--- | ---: | ---: | ---: | ---: | :--- |
| Prospector Saloon (`GSProspectorSaloonInterior`) | 648 | 393 | 251 | 39 | [view](../raw/camera-marks/20261127T161934-GSProspectorSaloonInterior.jpg): bar, pool room and back rooms |
| Doc Mitchell's House (`GSDocMitchellHouse`) | 760 | 506 | 664 | 38.8 | [view](../raw/camera-marks/20261127T163119-GSDocMitchellHouse.jpg): whole house, living room to bedrooms |
| Goodsprings General Store (`GSGeneralStore`) | 504 | 249 | 299 | 49.7 | [view](../raw/camera-marks/20261127T163624-GSGeneralStore.jpg): one room, counter and shopkeeper |
| Goodsprings Home (`GSHouseInterior04`) | 792 | 602 | 456 | 47.6 | [view](../raw/camera-marks/20261127T165522-GSHouseInterior04.jpg): wide shot, corner to corner; the three largest of five rooms in view; dark, unlit |
| **Arena A — East Vegas Parking Lot** (`cell 0, 19`, `2246, 79908`, exterior) | 2,314 | — | 1,540 | 55.0 | [view](../raw/camera-marks/20261210T030948-Wilderness.jpg): heading `180` (facing South), `fov 30` (`36` for combat); flat parking lot, two horizontal wrecked cars (`Car03` / `Car01`), stone retaining wall + pipe terrace, chain-link fence flank lane |

*(Safety note, 2026-12-08: `camOverhead` now sets `player.SetGhost 1` so stray bullets during combat cannot kill the invisible player body; `camLeap` restores `player.SetGhost 0` plus a `GetDead` -> `Resurrect 1` backup guard.)*

The first three came before the wide-shot guideline; Goodsprings Home is the first one framed by it.

## Observations so far
- From above, the ceiling and the walls facing away aren't drawn, so the camera over the roof gives a cutaway with
  nothing extra. Rays still hit the ceiling's collision.
- Ceilings in all three Goodsprings buildings sit 251-256 above the feet (all single-storey).
- Bigger buildings wanted the camera higher (Doc Mitchell's 506 over the ceiling vs the store's 249).
- The camera's heading never followed the player's (Doc Mitchell's: camera 124, player 275). The room decides which
  way looks right, which is why marks are per locale.
- The first three screenshots were the host's own Print Screens, 21-74 s after the mark; the view was the free
  camera's and didn't move in between as far as we know. From now on F11 takes the screenshot itself.
- **F11's own screenshot works** (2026-11-27, Goodsprings Home): the game took the Print Screen Tower sent
  (VK 0x2C, scan 0x37 extended) and wrote `ScreenShotN.png`; the JPEG landed 3 s before the measurement finished.
- Goodsprings Home's ceiling ray hit 190 above the feet, lower than the 251-256 elsewhere. Not checked whether that's
  the real ceiling or something hanging under it.
