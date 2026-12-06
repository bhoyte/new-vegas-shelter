# S-03: subtitles above NPCs' heads (spike, 2026-12-05)

The host's ask: when a member speaks, show the line above the NPC's head in the game.

## What works (confirmed by screenshots in `subtitles/`)
- **A text tile can be added to the HUD at run time** with JIP's `InjectUIComponent "HUDMainMenu" "<text name=%qVSBubble%q>...</text>"`
  (`%q` is a quote in a formatted string). Memory only, no files. HUDMainMenu is always loaded, so it survives menus.
  It draws in the HUD font and colour (our red/green/blue traits were ignored), centred on `x` with `justify` 2, and
  wraps at `wrapwidth`. `01-tile-hud.jpg`.
- **UI units**: the screen is 960 tall and 1706.67 wide at 16:9 (`screen()` width/2 read back as 853.333, height/3 as 320).
  A 2-line wrapped tile at font 1 is 67 tall; 3 lines 98.
- **Moving and retexting it**: `SetUIFloat "HUDMainMenu/VSBubble/x|y"`, `SetUIString ".../string"`, `.../visible`.
- **Hiding the vanilla HUD but not ours**: JohnnyGuitar `SetHUDVisibilityOverride 0` hides HP, AP, compass and
  crosshair, and our tile stays. The normal value is **131071** (all 17 element bits on); set it back to that.
  `tm` hides every menu, ours included, so the overhead camera's `tm` would have to become the override.
  `02-vanilla-hud-hidden.jpg`.
- **Placing it over a head**: Tower's `project()` (the vision code) from the measured camera pose and the actor's
  position + 140 up, times the UI size, minus the tile's height, lands right above the trooper. `03-over-trooper.jpg`.

## What doesn't
- **Following from Tower is too slow**: one placement (3 GetPos reads + 2 SetUIFloat) took ~570 ms, about 1.7 updates a
  second. Fine for a standing NPC, visibly behind a walking one. A per-frame follow has to run in the game.

## Slips during the spike (ours, fixed)
- Restored the HUD override to 0 instead of its real value (131071) after spike 1; fixed with a job.
- A failed run left the overhead camera's `tm` toggled the other way, so menus were hidden in normal view; one `tm`
  fixed it. The overhead/leap pair tracks `tm` by a flag, so a run that dies between them leaves it inverted.

## Crash
- 17:45, third run, on an AI linear task thread blending a walk animation, our just-released trooper on the stack.
  Recorded in `engine-facts.md`; cause not known.

## Built (2026-12-05 evening): members speak, the line shows above the head (placed once, no following)
- `speech.ts`: cues from the member's perception log (a face seen for the first time, the first shot of a burst heard,
  a death seen) and `npc_address` (someone speaks to it). Cues within 2 s are answered together, 20 s per member
  between lines, the most important cue leads (death > addressed > shot > new face), a cue goes stale after 12 s (a
  death 24 s). One model call per line: the packet plus "Just now: ...", and the member's own recent lines.
  Every cue and decision goes to `data/speech.jsonl`; `npc_speech` shows them and changes the settings.
- `line.ts`: one HUD tile per speaker, placed above the head from the measured camera, up 5 s. Off screen: logged,
  not shown. Lines are hidden while vision takes a frame. `npc_line` shows a line by hand.
- The overhead camera hides the vanilla HUD with the override (0, then back to the value it read) instead of `tm`.
- Run 1 (`B-01-runs/2026-12-05-member-speaks-free.log`, Doc Mitchell's porch): new faces, a shot pair and a death
  each fired a line ("Powder Ganger and an NCR trooper are fighting nearby!", "Gunfire's still coming from the
  northwest!", "The Powder Ganger's down!"); a third shot went stale in the cooldown; the death waited the cooldown out
  (12 s). All three were off screen: the settler ran from the fight out of the frame.
- Run 2 (`...-held.log`): member held in place. Display check right above its head, clamped at the frame's left edge
  (`05-line-at-left-edge.jpg`); answered the stranger "I'm alright. Just keeping to myself." above its head
  (`04-member-answers.jpg`). Held (SetRestrained), the member logged **no sightings** of the fight 300-700 away (it
  heard a shot): observed once, not yet checked whether restraint stops an NPC's detection.
- Fixed after: a missing tile reads -999 (not 0), so the first build never injected one and placed lines off the
  bottom; typographic apostrophes showed as "Iâm" (folded to ASCII now).
