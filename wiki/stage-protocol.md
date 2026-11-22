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

## Commands
| Command | Args | Spike |
| :--- | :--- | :--- |
| `sys.ping`, `sys.hello` | `echo?` | S-01 |
| `room.prepare` | `room`, `decor_tier`, `dwellers[] {user, name, special, look}` (enable + claim + settle, off camera) | S-07 |
| `room.show` | `room`, `shot` (`iso` / `closeup{user}`) | S-07 |
| `room.release` | `room` | S-07 |
| `mission.load` | `mission_id`, `template` (resolved ids), `squad[] {user, name, special, package, day_labor}` | S-02 |
| `mission.bell` / `mission.recall` | none | S-02 |
| `mission.beat` | `beat`, `option`, `actor` (user who acts) | S-04 |
| `world.config` | allow-listed knobs inside host ranges | as needed |

## Events
| Event | Fields |
| :--- | :--- |
| `stage.hello` | `protocol: 3`, `state`, `game: "fnv"`, `exe: "1.4.0.525"`, `plugins[]` |
| `hb` | `state`, `room?`, `mission_id?`, `alive?`, `fps`, `last_seq`, `err?` |
| `room.ready` | `room`, `ms` (prep time, must fit inside the close-up) |
| `mission.ready` / `mission.live` | `mission_id` |
| `mission.tick` (2 Hz while live) | `f[] {u user, hp, k kills, d downed}`, `objective {progress}` |
| `mission.beat_open` | `beat`, `unlocked[] {option, actor}` |
| `dweller.downed` / `dweller.died` / `dweller.recovered` | `user`, `by?` |
| `mission.end` | `mission_id`, `result` (`success` / `failed` / `wiped`), `squad[] {user, kills, dmg, obj_actions, alive}`, `mvp`, `caps`, `bobbleheads[]` |
| `ack`, `pong`, `error {code, detail}` | as v2 |

Identity: `user` is Tower's opaque id (`tw:<id>`, `yt:<channelId>`, `labor:<n>`). Names ASCII, max 24 chars.
VR, tiers, packages and death rules are applied by Tower from `mission.end`; the stage only reports.
