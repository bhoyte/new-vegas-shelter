# Handoff: new-vegas-shelter → Claude Code (first written 2026-11-22; brought up to date 2026-11-27)

You are picking up **new-vegas-shelter**: a chat-driven Fallout: New Vegas livestream (Twitch + YouTube). Since
2026-12-01 ([`wiki/decisions/ADR-005-siege-format.md`](wiki/decisions/ADR-005-siege-format.md)) the show is a
**siege**: NPCs defend a familiar New Vegas place, and chat attacks them in waves paid for with caps earned by
chatting, or sends them help. Paying members get a named protagonist among the defenders. The game's own AI fights.
The older Vault design (dwellers, Vault Rep, missions) is superseded; this file's notes from 2026-11-27 describe it. It is the host's second show of this kind; the
first, `cp2077-live`, is live and working, and this one reuses its shape.

## Read first (in this order)
1. `AGENTS.md`: operating contract.
2. `wiki/index.md`, `wiki/now.md`: map and current state (now.md is the most up to date).
3. `wiki/camera.md`: the current work, iso views per locale.
4. `wiki/sieges.md`, `wiki/audience.md`: the host's show design (2026-12-01). The Vault pages are superseded stubs.
5. `wiki/roadmap.md`, `wiki/stage-protocol.md`, `wiki/engine-facts.md`, `wiki/host-stack.md`.
(`wiki/review-2026-11-21-brief.md` and the brief in `raw/` are history: the design has moved on.)

The wiki is a notebook, not marching orders. When the code, the game or a measurement disagrees with a page, the
discovered truth wins: say so, then update the page.

## Where things stand (2026-11-27)
- **Done:** T-01 (Tower copied to `tower/`, port 7078), T-02 (Vault model + crowd simulation), S-00 (game stack
  installed and pinned, `wiki/host-stack.md`), S-01 (`VaultStage` xNVSE plugin: file bridge, heartbeat, handshake).
  S-02 got as far as script commands from Tower and one 8 v 8 fight (`wiki/spikes/S-02-squad-fight.md`).
- **Direction since 2026-11-27 (host):** a test bench like cp2077-live's. One capability at a time, tried in the
  running game; broadcast features wait. Spawning is set aside for now.
- **Working now:** the camera. F10 toggles iso overhead / first person (inside: over the roof, the ceiling ray sets
  the height). F11 marks a view the host set by hand: numbers + a screenshot into `raw/camera-marks/`. Views that
  work: `wiki/camera.md`.
- **Repo:** public on GitHub (`bhoyte/new-vegas-shelter`, branch `main`, MIT licence). Commits use the GitHub
  noreply address (the repo's `user.email`). `tower/data/` holds chat tokens and the OBS password and is never
  committed.

## Sister project (read-only reference, never modify)
`%USERPROFILE%\Desktop\cp2077-live`, next to this folder (live show). Most useful:
- `tower/`: the show control plane (TypeScript, Node 24, no runtime deps): chat for Twitch EventSub + YouTube, mock
  Twitch with fake crowds and faults, OBS v5 + tech-difficulties card, overlay server, round recorder, job runner,
  supervisor (`tools/tower-supervisor.ps1`), broadcast program (`program.ts`), house fighters (= our day labor).
- `wiki/stage-protocol.md` (v2 envelope, reused as v3), `wiki/chat-queue.md` (bot limits learned live: batch,
  8 msgs / 30 s), `wiki/director.md` (camera story scoring), `wiki/broadcast-program.md`, `AGENTS.md`, `tests/check.sh`.

## Facts about this PC
- FNV: `C:\Program Files (x86)\Steam\steamapps\common\Fallout New Vegas`, Steam exe **1.4.0.525**, all DLC,
  4GB-patched, xNVSE 6.4.9 + JIP LN, JohnnyGuitar, ShowOff, lStewieAl's Tweaks, NVTF, Yvile's Crash Logger,
  VaultStage; GECK + Extender. Versions and hashes in `wiki/host-stack.md`. The game's user folder is under OneDrive.
- Node 24.22.2, VS 2022 Build Tools (MSVC x86), CMake. Windows PowerShell 5.1 for scripts. Reference sources
  (xNVSE, `fnv_decomp`) are cloned into `ref/` (ignored by git).
- The game freezes or stops drawing when it isn't the front window, and the host can't read chat while in the game:
  say what to do before they switch, then wait for them to come back.

## Host choices so far (none settled; anything can be revisited)
**2026-12-01:** the Vault bullets below are superseded by ADR-005. The test and the camera rule still hold.
The test for every idea (host, 2026-11-27): does it answer a viewer's "cool, but why should I come back next week?"
Immersion and ownership matter most; if an idea is worth the work it's on the table, whatever an older page says.
- Missions are the show; the Vault is a lobby with decorative jobs. No Vault simulation, no caps spending, no
  per-viewer XP. Caps only mark Vault progress; upgrades are automatic.
- VR only from missions. Tiers never mix. Day labor (AI) fills empty seats below candidates.
- Candidates (free) lose dweller + VR on death; citizens (paid) are recovered, keep VR across campaigns, reset SPECIAL
  between campaigns, collect bobbleheads; a citizen content pack (voice, personality, traits) comes later.
- No per-viewer camera command.
- 2026-11-22 start: LLM writes mission templates offline and chatter text only picks options. Reopened 2026-11-27:
  live generation, voiced lines (Vault Radio, NPCs), and censored lore-accurate text from chatter's comments are
  all on the table (`wiki/decisions/ADR-002-models-and-viewer-text.md`).
- Draft settings from T-02: fresh-first 4 h, max-skip 5, session wait 2 h, tier step 250.

## Still open (ask the host when it matters)
VR awards; reading membership on each platform; MVP formula; how missions flow (and with it how NPCs get placed and
reset). Launch reality: subs need Twitch Affiliate, memberships need YouTube's Partner Program, so the first shows are
candidates only.

## How the host likes to work
Plain, direct language. Build bottom-up from what works, the smallest step that shows something on screen, one
feature at a time. Don't let crash avoidance drive the design, and don't write rules into the wiki: record what
happened as observations. Measure when it matters (3-6 trials per arm); record rejected ideas with reasons. Give
unvarnished assessments when asked. Never wait on the host mid-task: deliver, say what to do, stop. Ask before
downloads, installs, or anything that touches `cp2077-live` or the game install. Keep `wiki/now.md` current at the
end of every session.
