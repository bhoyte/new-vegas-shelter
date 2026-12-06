# Places: Tower's own map of the Mojave

Host, 2026-12-06: "i want you to be able to teleport me to places on the map through your own understanding of it."

## Where the map comes from
- `tools/places/world-map.py <FalloutNV.esm> tower/data` reads the master file once (read only, ~20 s) and writes two
  git-ignored files (derived from the game's data):
  - `world-land.json`: the ground. Every exterior cell of WastelandNV (000DA726) is 4,096 units square; its LAND
    record holds 33 x 33 heights on a 128-unit grid (VHGT: an offset, then signed steps; x 8 = game units). 16,386 cells.
  - `world-cells.json`: per cell, water height (the world's default is -2,300; low river ground is under it), how
    many tall statics (150+ high or 200 x 200+ footprint, from each base's OBND x scale), small statics, trees, the
    NPCs (ACHR) and creatures (ACRE, leveled spawns included) placed there, load doors, navmesh records, map markers.
  - `map-markers.json` (189 markers, `map-markers.py`) names places.
- Checked against the game: the ground under Goodsprings Source, Novac, Primm, Nipton, Sloan, Nellis, Red Rock Canyon
  is within 0-550 of each marker's own z (markers stand on poles or roofs); the ground at site 1 reads 8,308.

## What Tower can do with it (places.ts, tools)
- `map_place {place | x,y | nothing = the player}`: where it is in words ("south of Goodsprings"), the ground, relief
  within 2,000 and 800, navmesh, height above water, tall statics and trees within 2,500, NPCs / creatures / load doors
  placed within 5,000, the nearest marker, and the cell's residents by editor ID.
- `map_sites {near?, x,y?, within?, limit?}`: open places to stage a fight: relief <= 450 within 2,000 and <= 150 within
  800, navmesh under 1,500 around, all of 2,500 around at least 300 above water, 3,000+ from any marker, at most 2
  placed NPCs, 6 creatures, 1 load door within 5,000; ranked by tall statics + 0.3 x trees + 3 x creatures + 4 x NPCs
  + 6 x doors + relief / 50. Four candidates per navmeshed cell.
- `player_goto {place | x,y, heading?}`: the player to a marker or a point, standing 40 above the ground, by the
  engine's own move (JIP `MoveToCell <world> x y z`: MoveTo with a position, queued; the game loads the cells, a
  loading screen for a far move) instead of `SetPos` jumps. Waits until the player is there; the spot becomes the
  camera's home (cam_overhead / cam_leap). Normal camera only.

## What it found
- Site 1 (-72,500, -5,000, south of Goodsprings): within 5,000, 8 placed NPCs, 12 placed creatures (GSBigHorner,
  Victor in its own cell), 14 load doors (the town). The Young Bighorner in the 13:09 crash lives there.
- Nothing within 30,000 of Goodsprings passes the filter: the south-west is lived in.
- Best anywhere: **site 2, -52,224, 136,192, south-east of Brooks Tumbleweed Ranch** (far north-west): relief 252 within
  2,000 (116 within 800), navmesh, 12 tall statics and 19 trees within 2,500, no NPCs, creatures or load doors placed
  within 5,000, nearest marker 9,306 away. North of it is flat out to 3,000 (the wave's run-in).
- The first search without the water check ranked the Colorado River bed first (navmeshed, empty, 600 under water).

## Not known yet
- Roaming NPCs (caravans, patrols on packages) aren't in the cell data; only who is placed there.
- Navmesh is "some in the cell", not "under this spot".
- Rocks count as tall statics whether they block a view or are good cover.

## Moving the player: what we learned (2026-12-06)
- From a save made before leaving Goodsprings, the first far move brings up the game's "leave Goodsprings" prompt
  (a last chance to edit the character). It came up mid-move; after it the player hung in the falling pose. The host
  now uses a save from after the prompt.
- Even then, after a far `MoveToCell` the player hung an inch off the ground in the falling pose, its z bobbing
  ~30 up and down every second (screenshot: `raw/camera-marks/20261206T210832-Wilderness.jpg`). `player.MoveTo player`
  (the engine places the player again where it stands) set it down at once: z steady to the hundredth.
- `player_goto` now does that 1.5 s after arriving, then waits for no menu and the feet still (3 reads within 2 units)
  near the ground before it says the move is done; otherwise it says what it saw and to look at the game.
