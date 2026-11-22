# Review of the brief (2026-11-21)

Source: [`raw/2026-11-21-brief-v1.md`](../raw/2026-11-21-brief-v1.md) (the copy starts at section 4; sections 1-3 were
not in the paste). Read with `cp2077-live` as the reference for what has already been proven to work on stream.

## Verdict in one paragraph

The vision is strong and fits the genre you just proved: viewers own a named unit, the game's own AI does the
acting, an automatic camera tells the story. The brief, though, is a feature list for about four shows (colony sim,
squad tactics, VATS, generative media, radio, membership economy) and skips the three things `cp2077-live` learned the
hard way: **one core loop first, built bottom-up from engine primitives; a control plane (Tower) that owns the show; and
designs that never ask chat to beat a clock.** It also builds on a few engine claims the decomp does not support
([`engine-facts.md`](engine-facts.md)). The fixes below keep every idea and change the order and the method.

## What to keep as written

- Isometric telephoto as the default camera, orthographic as an experiment.
- Single-cell Vault, no internal loading screens.
- Priority queue for the camera (crisis > spotlight > patrol): it is the CP2077 director's story scoring in another shape.
- Strict main-thread / IO-thread separation (brief section 8, rule 3).
- `jev` as a fast gate in front of everything that reads chat. It is real: TypeSafe AI released it on 15 Sep 2026; it
  returns typed values with probabilities, no prose.
- Never run lethal Vault raids unattended (section 6). Same instinct as CP2077's "host decides".
- Muting vanilla radio. Bethesda's licensed songs would get the VOD muted.

## The ten changes, most important first

### 1. Reuse Tower; don't write a new backend
`cp2077-live/tower` (~6,400 lines, no runtime dependencies) already does what the brief's "External Backend" needs:
Twitch EventSub chat **and YouTube simulcast chat** in one line, bot rate limits learned live (8 msgs / 30 s), mock
Twitch with a fake crowd and fault injection, OBS v5 with the auto technical-difficulties card, overlay server, round
recorder and stats, job runner with supervisor, bench, `/api/brief` for agents. Copy it into this repo (don't share it
yet: the CP2077 show is live and must not break), swap the stage adapter and the chat verbs. Saves months.
See [ADR-003](decisions/ADR-003-control-plane-and-state.md).

### 2. Tower's database is the source of truth; the game save never is
The brief has the backend "sync to the game when the camera returns". Make it simpler and sturdier: dwellers, SPECIAL,
XP, caps, jobs, resources and seasons live in SQLite (Node's built-in `node:sqlite`, no install). Every show boots
the same clean **broadcast save** and Tower **rehydrates** the Vault from the database. Crash recovery becomes
"reload the save, rehydrate" (the TECH_DIFF card already covers the gap). No save bloat, ever. Season resets are a SQL
statement. "Off-screen sync" stops being a special case: the Vault is always drawn from the database.

### 3. One core loop first
CP2077's loop: *I typed, my named fighter spawned, everyone saw what it did.* Here:
- **Ambient layer (can run for hours):** `!enlist` -> your named dweller walks into the Vault and works a job; `!job`
  moves them; the camera patrols and spotlights. Nothing dies.
- **Event layer (hosted):** an Away Team mission, the analogue of the royale/raid. Squad drafted from the line, an
  autonomous fight at a repurposed Mojave location, a result.

Ship the ambient layer first, then autonomous Away Team fights, then the extra verbs. See
[ADR-001](decisions/ADR-001-show-format-and-core-loop.md).

### 4. Latency: pre-commitment, not reaction windows
The 12-second breach window is the riskiest design in the brief. Viewers see the stream 2-8 s late, then type, then
Tower reads it: a 12 s window leaves some viewers 2 s and makes the beat feel random. Twitch's bot limits mean you
can't confirm each order in chat either. Instead:
- **Standing orders** set any time before the mission: stance, target priority, called-shot preference, grenade
  use, revive policy. Shown on the overlay squad card.
- **Intents, not timed commands.** `!vats head` queues an intent; the stage spends the viewer's AP on it at the next
  legal moment and the overlay shows the result with their name. No clock to beat.
- The breach slow-mo stays as a **camera beat** (numbers stamped, squad card, slow push-in), not an input window.
- Bleedout with `!revive` (30 s) is fine: it is longer than the worst delay.

### 5. Engine ladder: data first, hooks last
Prefer, in order: (1) ESP/GECK data (packages, combat styles, GMSTs, initially-disabled refs, enable parents);
(2) vanilla and existing NVSE plugin script commands (xNVSE, JIP LN, JohnnyGuitar, ShowOff); (3) our xNVSE plugin
calling those; (4) a raw hook at a decomp address, only with a probe and a written reason. Concretely:
- **20-NPC cap:** it is the GMST `iAINumberActorsComplexScene` (default 20); override it in the ESP and measure. 50 is
  the array size. No `ProcessLists::Update` hook.
- **`!job`:** pre-built packages per job station in the ESP, switched with `AddScriptPackage` / `EvaluatePackage`.
  Building `TESPackage` objects in RAM is the "Frankenstein" path CP2077 retired.
- **Stances:** pre-built `TESCombatStyle` records; find the cleanest switch in S-07.
- **Wing gating:** locked doors / enable-parented barriers, not a navmesh flag (there isn't one).
- **Repurposed locations:** disable vanilla actors and triggers in the ESP or a dedicated copy of the cell, because
  quest scripts re-enable things at runtime. The runtime sweeper is the fallback.

### 6. Build the Vault for the camera
Your own cell doesn't need runtime roof culling: put ceilings and upper floors on their own enable parent and turn
that layer off for iso. Runtime `APP_CULLED` culling is only for vanilla interiors. Keep the invisible player at the
**focal point** and offset only the render camera: the 3D audio listener and the high-process bubble then sit on the
action, not 3,500 units away (CP2077 note: "keep an ear on whether audio follows V"). Test portal culling with the
camera outside the rooms before laying out the Vault around RoomMarkers.

### 7. Dwellers from a pool, names drawn by us
Pre-place ~64 dwellers in the ESP, each with its **own NPC base form**, disabled until claimed. Changing names at
runtime acts on the base form, so shared bases would rename each other; runtime `PlaceAtMe` actors also add to the save.
At iso distance the game's own name text is unreadable anyway: nameplates are ours (overlay or an in-game D3D9 layer,
decided in S-04). ASCII-safe names like CP2077. Appearance: pick from the pool's prebuilt faces; `!reroll` later.

### 8. AI and media: gate, template, defer
- `jev` output is typed, so chat can't make it *write* anything, but chat can still **sway a score** ("this message
  is extremely eloquent"). Negotiation outcomes come from stats and dice in code; `jev` adds a small, capped,
  logged modifier. Same rule as CP2077's ADR-002: viewer text never reaches a model's instructions.
- **Reading viewer text aloud is the biggest Terms-of-Service risk in the brief.** v1: members pick from templated
  barks spoken by a curated voice library. LLM-rewritten `!say` comes later, behind moderation, a host-visible delay
  and a kill switch. No voice cloning in v1.
- Defer lip-sync (invisible at iso range; a Fallout 1 talking-head portrait reads better), engine-grounded cutscenes
  and Img2Video ending slides. Off the critical path, as CP2077's ADR-003 learned.

### 9. Radio: one legal fix
- **1940s/50s commercial recordings are not public domain in the US.** Recordings from 1925 entered the public domain
  on 1 Jan 2026, so "pre-1926" is right; "1940s/50s" is not.
- US federal government recordings (CONELRAD and civil-defence PSAs) are public domain.
- Even public-domain recordings can draw false Content ID claims on YouTube VODs: keep a clip-level rights log.
- Suno/Udio songs: use only under a plan whose terms allow commercial streaming; keep the generation receipts.

### 10. Economy: persist everyone, sell identity
CP2077's host rules: free for everyone, first come first served, no sub priority, full builds day one, paid perks
cosmetic or priority-only. The brief's "members persist, free players wipe" splits the audience by progress. Proposed:
everyone's dweller persists (it costs nothing in SQLite); Cryo-Sickness season reset applies to all; members get
identity (voice passport from the curated library, quarters decor, nameplate colour, a cosmetic heirloom) and one
reserved Away Team slot (the 2+2 rule becomes "1 citizen slot reserved"). Predictions and channel points need
Affiliate; plan for life without them. Host decides.

## Workflow: bring the CP2077 operating system
- `AGENTS.md`, the wiki (this folder), ADRs with reasons, spikes with "proven when", `raw/` append-only.
- `.agent/queue` jobs with hashes baked in, logs in `.agent/out`, parse-check every `.ps1`.
- A **stage simulator** in Tower so most work happens with the game closed.
- Measure with 3-6 trials per arm; record rejected levers so nobody retries them.
- Soak before every show: N rounds on autopilot, 0 stalls (CP2077 job 281 is the template).
- New for C++: an MSVC x86 CMake build, a `check` script (build + unit tests on the protocol code), and a crash-log
  job that pulls the latest crash logs off the PC.

## Phased roadmap, revised
See [`roadmap.md`](roadmap.md): spikes S-00 to S-13, each with a pass condition, replacing the brief's 5 phases.

## Addendum: sections 1-3 arrived (2026-11-21, later the same evening)

Saved as [`raw/2026-11-21-brief-v1-sections-1-3.md`](../raw/2026-11-21-brief-v1-sections-1-3.md). Section 3 ("System
Architecture & Tech Stack") is cut off after its heading; the rest of it is still missing.

What they change in this review:

- **Change 2 is already the brief's own rule.** Section 2.1 makes an external backend the source of truth and the
  game "strictly the 3D Visualizer, Combat Engine, and Broadcast Camera". Agreed. What this review adds on top:
  the backend is Tower (not a new daemon), the game is **never saved** during a show, and every show boots one clean
  broadcast save and rehydrates.
- **Section 2.2 ("hooks engine functions directly using `fnv_decomp` definitions") meets ADR-004.** Use the decomp as
  the blueprint, yes; but a hook is the last rung, after ESP data and existing script commands. The 20-actor setting
  is the first example: the decomp itself shows it's a GMST, not something to hook.
- **Section 2.3 thread rule:** matches ADR-003 exactly (IO thread -> queue -> drain in the per-frame callback; xNVSE's
  `MainGameLoop` message is that callback).
- **New: the cast is 50-100+, but the engine's actor cache is 50 slots.** Don't try to put everyone in the cell at
  once. The database holds every dweller; the Vault shows the **on-shift** crew (N from spike S-03, likely 20-40),
  and the rest are "in quarters" off camera. Shifts rotate on a timer, and `!checkme` or a job change pulls a dweller
  on shift. This also keeps fps up and makes the pool of ~64 pre-placed NPCs enough.
- **New: Overseer elections** are a natural fit for latency: a vote that runs for minutes. Run it in Tower (one vote
  per viewer, results from code), show it on the overlay, and give the Overseer a few powers with cooldowns (set
  rations, call a shift change, pick the next mission from a shortlist). Add as a spike after S-11.
- **New: crises (raiders, radroaches, mutinies)** need a lethal-or-not decision per crisis. Proposal: radroaches and
  maintenance crises are non-lethal and allowed unattended; raider sieges and mutinies are hosted-only, as the brief's
  own schedule-safety rule says. Morale drives mutiny odds in Tower's economy tick (S-11), never a model.
- **Voiced Negotiations:** stays under ADR-002: the outcome comes from stats and dice in code, `jev` adds a capped
  modifier, and the NPC's voiced reply is generated from the outcome, not from the viewer's text.

## Addendum 2: section 3 arrived (architecture diagram)

Transcribed to [`raw/2026-11-21-brief-v1-section-3.md`](../raw/2026-11-21-brief-v1-section-3.md) (screenshot beside it).
The shape matches ADR-003; notes per box:

- **External Simulation Backend + DB = Tower.** Chat (both platforms), queue and VIPs are already built there. Run the
  **AI orchestrator and the radio engine as separate processes** that Tower starts, watches and restarts (like
  CP2077's supervisor), so a TTS or radio crash never stops the Vault loop. Predictions need Affiliate.
- **1 Hz Vault sim tick:** fine in Tower; the stage only hears about changes (job, layer on/off, defenses).
- **Local WebSocket / Named Pipe IPC:** agreed as the target. S-01 starts on files because Tower already speaks them;
  same envelope, so the swap is one transport class on each side.
- **xNVSE plugin modules:** keep the five names; their insides follow ADR-004:
  - `ActorManager`: "HighProcess Override" becomes the GMST plus on-shift crews; `TESPackage` means prebuilt packages.
  - `StageManager`: "NavMesh" becomes doors/barriers (no disabled-triangle flag exists).
  - `CombatDirector`: stances are prebuilt combat styles; V.A.T.S. resolves through limb actor values.
  - `Audio/Visual Hooks`: lip-sync deferred. **Drop in-process DX frame capture:** OBS already captures the program
    feed. Tower's `obs.ts` can ask OBS for the Replay Buffer and source screenshots (obs-websocket
    `SaveReplayBuffer`, `SaveSourceScreenshot`) at quest beats. No D3D9 hook, no frame-time cost in the game.
- **Broadcast overlay:** Tower's overlay server, restyled (Fallout 1/2 HUD bar, green CRT log, talking-head box). The
  **2D Pip-Boy Vault map** needs dweller positions: added `vault.tick` (2 Hz, positions in map coordinates) to the
  protocol draft, the same pattern as CP2077's `roster.tick`. Nameplates over the 3D view need per-frame projection,
  so those stay a decision for S-04 (overlay with projected coordinates vs an in-game layer).
