# Handoff: new-vegas-shelter → Claude Code (first written 2026-11-22; brought up to date 2026-12-01)

You are picking up **new-vegas-shelter**: a chat-driven Fallout: New Vegas livestream (Twitch + YouTube). The
current show idea ([`wiki/decisions/ADR-005-siege-format.md`](wiki/decisions/ADR-005-siege-format.md), 2026-12-01) is
a **siege**: NPCs defend a familiar New Vegas place, and chat attacks them in waves paid for with caps earned by
chatting, or sends them help. Paying members get a named protagonist among the defenders. The game's own AI fights.
ADR-005 is a structured brainstorm, not a rulebook or the roadmap (host, 2026-12-01).
The older Vault design (dwellers, Vault Rep, missions) is superseded; this file's notes from 2026-11-27 describe it. It is the host's second show of this kind; the
first, `cp2077-live`, is live and working, and this one reuses its shape.

## Read first (in this order)
1. `AGENTS.md`: operating contract.
2. `wiki/index.md`, `wiki/now.md`: map and current state (now.md is the most up to date).
3. `wiki/spikes/B-01-perception-bench.md` and `wiki/perception.md`: the current work, one NPC through a battery of
   perception experiments.
4. `wiki/sieges.md`, `wiki/audience.md`: the host's show design (2026-12-01). The Vault pages are superseded stubs.
5. `wiki/roadmap.md`, `wiki/stage-protocol.md`, `wiki/engine-facts.md`, `wiki/host-stack.md`.
(`wiki/review-2026-11-21-brief.md` and the brief in `raw/` are history: the design has moved on.)

The wiki is a notebook, not marching orders. When the code, the game or a measurement disagrees with a page, the
discovered truth wins: say so, then update the page.

## Where things stand (2026-12-01)
- **Done:** T-01 (Tower copied to `tower/`, port 7078), T-02 (Vault model + crowd simulation), S-00 (game stack
  installed and pinned, `wiki/host-stack.md`), S-01 (`VaultStage` xNVSE plugin: file bridge, heartbeat, handshake).
  S-02 got as far as script commands from Tower and one 8 v 8 fight (`wiki/spikes/S-02-squad-fight.md`).
  VaultStage 0.4.0 reads NPC detection records; 0.5.0 captures what NPCs say (`wiki/perception.md`).
- **Direction (host, 2026-12-01):** no broadcasting for now. One NPC through a battery of perception work, building
  capabilities as needed, the way cp2077-live went from a 1v1 duel to autonomous content. All tools are on the table
  (OpenRouter, Hugging Face). No companion site or channel features yet.
- **Working now: the perception bench (B-01).** Tower's page has a Scene panel (spawn, place, roster, per-actor
  buttons, clear) and recipe buttons; recipes in `tower/bench/`, runs in `tower/data/bench/`. P0 `selftest` is green
  in game; battery 1 gave the sight ladder and the memory decay, while light, view cone and sneak need a flat open
  spot (results in `wiki/perception.md`). `npc_packet` / `npc_mind` send one NPC's view to an OpenRouter model (the
  host puts the key in `tower/data/openrouter.json`).
- **Camera:** F10 toggles iso overhead / first person, F11 marks a view (`wiki/camera.md`). The bench adds shots
  relative to NPCs, including the NPC's-eye `pov`.
- **Gotcha:** VaultStage's `script.eval` runs what it compiles. Never "check" a command by evaluating it; that ran
  Kill / MarkForDelete on the player once and broke the game (`wiki/engine-facts.md`).
- **Repo:** public on GitHub (`bhoyte/new-vegas-shelter`, branch `main`, MIT licence). Commits use the GitHub
  noreply address (the repo's `user.email`). `tower/data/` holds chat tokens, the OBS password and the OpenRouter key
  and is never committed. Push only when the host asks.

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
end of every session. A one-off incident (like the S-02 crash) is not a reason to leave out a feature the host asked
for; reproduce it if it comes back.

**Git habit:** commit at each milestone that works (a feature passing `bash tests/check.sh`, a run written up), in
small commits that each do one thing, with the wiki update in the same commit as the code it describes. Check the
staged diff for secrets and runtime data before every commit. Commit on `main` (solo repo); push only when asked.
