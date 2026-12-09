# Stage protocol v3 (Tower ↔ VaultStage), draft

Same envelope as `cp2077-live` stage protocol v2, so `stage-link.ts`, the recorder and the simulator carry over.
Draft, revised 2026-11-22 for the lobby-Vault design; it will change as spikes land.

## Files (in `Data/NVSE/Plugins/VaultStage/`)
| File | Writer | Notes |
| :--- | :--- | :--- |
| `vault_cmd.jsonl` | Tower (append only) | One JSON command per line. Stage skips existing lines at game start. Tower rotates at 1 MB. |
| `vault_events.jsonl` | Stage (append only) | Recreated empty at game start. |
| `vault_catalog.json` | Stage | Pool size, rooms, locations and markers, packages, hostile groups: everything Tower may name. |

Later: same envelope over a named pipe or local WebSocket when a measured need appears.

## Envelope (unchanged from v2)
```json
{"sid":"a1b2c3d4","seq":7,"cmd":"room.prepare","args":{"room":"power","dwellers":[...]},"expires":1795000000,"expect_state":"VAULT"}
```
`seq` <= last seen for the `sid` is ignored; `expires` refuses stale commands; one `ack` per command; `hb` every 1 s;
3 s without one = stage lost (TECH_DIFF card).

## Stage states
`BOOT` -> `VAULT` -> `MISSION_LOADING` -> `MISSION_HOLD` -> `MISSION_LIVE` -> `MISSION_END` -> `VAULT`

Implemented in S-01 (VaultStage 0.1.0): `BOOT` (main menu), `LOADING` (between xNVSE `PreLoadGame` and
`PostLoadGame`), `VAULT` (a save is loaded: for now any save, until the Vault cell exists in S-07). Each change
is also sent as a `stage.state {state}` event.

## Commands
| Command | Args | Spike |
| :--- | :--- | :--- |
| `sys.ping`, `sys.hello` | `echo?` | S-01 |
| `room.prepare` | `room`, `decor_tier`, `dwellers[] {user, name, special, look}` (enable + claim + settle, off camera) | S-07 |
| `room.show` | `room`, `shot` (`iso` / `closeup{user}`) | S-07 |
| `room.release` | `room` | S-07 |
| `script.run` | `line` (console/script line; runs on the main thread; **acks ok even for an unknown command**: verify with `script.eval`); refused while `LOADING`; ack `data {us}` | S-02a |
| `script.eval` | `expr` (one expression); ack `data {us, type: number/form/string/array/invalid, num?, form_id? (hex), form_type?, str?}`; refused while `LOADING` | S-02a |
| `npc.detection` | `expr` (an expression naming an actor, e.g. `(BuildRef 0 1068810)`); ack `data {us, process (-1 none, 0 high, 1-3 lower), detected[], detecting[]}`, each record `{form_id, level (0 lost, 1 unseen, 2 noticed, 3 seen), value, pos [x,y,z] (the last position fix: where this actor believes the other is; 0,0,0 = never placed; null for NaN), time (real-time seconds at that fix, zero point unknown; null = never placed), los}`; only a high process has records; `not an actor` / exception errors; refused while `LOADING` | 0.4.0, perception |
| `mission.load` | `mission_id`, `template` (resolved ids), `squad[] {user, name, special, package, day_labor}` | S-02 |
| `mission.bell` / `mission.recall` | none | S-02 |
| `mission.beat` | `beat`, `option`, `actor` (user who acts) | S-04 |
| `world.config` | allow-listed knobs inside host ranges | as needed |

## Events
| Event | Fields |
| :--- | :--- |
| `stage.hello` | `protocol: 3`, `state`, `game: "fnv"`, `exe: "1.4.0.525"`, `vaultstage` (version), `plugins[]` (DLL names in `Data\NVSE\Plugins`) |
| `hb` | `state`, `room?`, `mission_id?`, `alive?`, `fps`, `last_seq`, `err?`; **`stalled_ms`** only on IO-thread keepalives sent while the main loop is silent (loading screen or hang; fps 0). Tower: alive; `stalled_ms >= 20000` = `stage.stalled` (S-01) |
| `stage.state` | `state` (on every change) |
| `stage.bye` | `why` (`exit`, `qqq`): a normal quit; a kill or crash leaves none |
| `npc.said` (0.5.0) | `text`, `voice` (the voice file path), `emotion` (GECK order: 0 neutral, 1 anger, 2 disgust, 3 fear, 4 sad, 5 happy, 6 surprise, 7 pained), `emotion_value`, `response` (line number in the info), `speaker` (the dialogue partner, JIP `GetMenuTargetRef 1009`, or null). From JohnnyGuitar's `OnNPCResponse` plugin message |
| `world.subtitle` (0.5.0) | `text`, `target` (form id or null, "usually the player"), `pos` [x,y,z] (where the line comes from). JohnnyGuitar `OnGeneralSubtitle` |
| `actor.dying` (0.5.0) | `form_id`. JohnnyGuitar `OnDying` |
| `actor.process` (0.5.0) | `form_id`, `old`, `new` (process level; 0 = high). JohnnyGuitar `OnProcessLevelChange` |
| `room.ready` | `room`, `ms` (prep time, must fit inside the close-up) |
| `mission.ready` / `mission.live` | `mission_id` |
| `mission.tick` (2 Hz while live) | `f[] {u user, hp, k kills, d downed}`, `objective {progress}` |
| `mission.beat_open` | `beat`, `unlocked[] {option, actor}` |
| `dweller.downed` / `dweller.died` / `dweller.recovered` | `user`, `by?` |
| `mission.end` | `mission_id`, `result` (`success` / `failed` / `wiped`), `squad[] {user, kills, dmg, obj_actions, alive}`, `mvp`, `caps`, `bobbleheads[]` |
| `ack`, `pong`, `error {code, detail}` | as v2. `ack.data` for `sys.ping`: `{echo, state}`. `error.code`: `bad_json`, `bad_envelope`. `ack.err`: `expired`, `wrong_state: ...`, `unknown_command` |

Identity: `user` is Tower's opaque id (`tw:<id>`, `yt:<channelId>`, `labor:<n>`). Names ASCII, max 24 chars.
VR, tiers, packages and death rules are applied by Tower from `mission.end`; the stage only reports.

### `mem.heap` (VaultStage 0.6.2, 2026-12-06)
- Every 5 s the main thread asks the game's default heap (heap 0) for its full stats, the call CrashLogger makes at
  crash time, inside `__try`. `{heap:0, ok:true, used, size, committed, blocks, free_blocks, largest_free, us}` when it
  answers; `{heap:0, ok:false, code, run, released, us}` when the walk faults (`run` = failures in a row, `released` =
  times the heap's lock was let go because the faulting walk held it). VaultStage.log notes the first failure, the
  recovery, the walk's address and first 64 code bytes on the first check, and a main thread stuck inside the walk
  over 3 s.
- Why: six heap crashes on 2026-12-06 were found by the allocator long after the damage; this dates the damage to
  within 5 s (engine-facts.md 16:34). crash_check prints the last good check and any failure after it.

### `scene.snapshot`, `line.follow`, `line.clear` (VaultStage 0.7.1, 2026-12-08, live-proven)
- **`scene.snapshot {detect?: true}`:** one main-thread C++ pass over `ProcessLists` high-process actors (up to 64; 95 us for 23 actors).
  Returns `{us, count, actors[]}` where each actor carries `form_id`, `form_type`, `base_id`, `cell_id`, `pos`,
  `heading`, `life_state`, `dead`, `in_combat`, `combat_target`, `killer`, `weapon_drawn`, `sit_sleep`, `package_id`,
  `sneaking`, `hp`, `hp_max` (via `ActorValueOwner` vtable slot 8), `perception`, `sneak`, `limbs[6]` (head, torso, lArm, rArm, lLeg, rLeg), `dead_seen[]`
  (`MiddleHighProcess::DeadDetectList`), and `detected[]` (`HighProcess +0x25C`). Zero script allocations.
- **`line.follow {tile, actor, head_z?, ui_w?, ui_h?, wrap_w?, tile_h?, gap?, ms?}`:** registers a HUDMainMenu child
  tile (`VSLine*`) to follow `actor` (looked up by FormID in `ProcessLists` each frame, never caching raw `Actor*` or
  `Tile*`) at 60 Hz inside `OnMainGameLoop` via `Main_GetWorldSceneGraph` (`0x0045C670`) -> `SceneGraph::camera`
  (`+0xAC`) -> `NiCamera::WorldPtToScreenPt3` (`0x00A6FDB0`) -> `Tile::SetFloatValue` (`0x00A012D0`). Auto-hides off
  screen or when expired. Ack data includes `{following, on_screen, why, x, y, sx, sy, sz}` (`why`: `ok|no_tile|hidden|no_actor|no_cam|off_screen`).
- **`line.clear {tile?, hidden?}`:** clears one or all followed tiles, or toggles temporary hiding (`hidden: true/false`)
  while `vision.ts` takes clean screenshots.

### `nav.cover`, `nav.path`, `combat.cover`, `player.choice` (VaultStage 0.8.0, 2026-12-08, live-proven)
- **`nav.cover {actor?, x?, y?, z?, radius?, max?, threat_x?, threat_y?}`:** reads live loaded `TESObjectCELL::navmeshes`
  (`+0x64`) -> `NavMesh::Vertices`/`Triangles` (`+0x28`/`+0x38`), returning current triangle flags/cover bits (`0x0FBE0000`)
  plus up to `max` (default 8, cap 24) de-clustered tactical cover spots with open-edge normals and `faces_threat` scoring
  (~150 us across 24 navmeshes).
- **`nav.path {from: [x,y,z], to: [x,y,z], max_nodes?}`:** side-effect-free C++ A\* over live loaded `NavMesh` triangles
  (with cross-mesh boundary portal stitching, zero actor movement, zero AI task threads). Returns `{us, reachable, reason,
  dist, hops, water_crossed, navmeshes, waypoints[]}` (< 1 ms).
- **`combat.cover {}`:** reads `CombatManager::pCoverMap` reservation count + every fighting actor's active
  `CombatProcedure` (`GetType` vtable slot 13) and `CombatProcedureBeInCover` state/cover_pos/fire_pos (~2 us).
- **`player.choice` event:** read-only `OnMainGameLoop` observer on `DialogMenu` (`g_tileMenuArray[8]`, `TileMenu::menu +0x3C`,
  `pSpeaker +0x80`, `strCurrTopicID +0x84`); emits `{"ev":"player.choice","speaker":"<hex>","topic":"<id>","state":<int>}`
  whenever the player selects a dialogue topic.
