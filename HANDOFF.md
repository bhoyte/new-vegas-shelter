# Handoff: new-vegas-shelter → Claude Code (2026-11-22, revised)

You are picking up **new-vegas-shelter**: a chat-driven Fallout: New Vegas livestream (Twitch + YouTube). Viewers
enlist with `!<stat>` and get a named Vault dweller. Dwellers wait in the Vault (a lobby shown one room at a time)
until Tower drafts them, by Vault Rep tier, into short templated missions where the game's own AI fights and the
squad makes stat-gated choices through free chat mapped by `jev`. It is the host's second show of this kind; the
first, `cp2077-live`, is live and working, and this one reuses its shape.

## Read first (in this order)
1. `AGENTS.md`: operating contract.
2. `wiki/index.md`, `wiki/now.md`: map and current state.
3. `wiki/vault-rep.md`, `wiki/missions.md`, `wiki/vault-rooms.md`: the host's design (2026-11-22, latest).
4. `wiki/roadmap.md`: spikes with pass conditions, Tower track and Stage track.
5. `wiki/stage-protocol.md`, `wiki/engine-facts.md`, `wiki/host-stack.md`.
(`wiki/review-2026-11-21-brief.md` and `raw/` are history: the design has moved on from the original brief.)

The wiki is a notebook, not marching orders. When the code, the game or a measurement disagrees with a page, the
discovered truth wins: say so, then update the page.

## Sister project (read-only reference, never modify)
`C:\Users\bento\Desktop\cp2077-live` (live show). Most useful:
- `tower/`: the show control plane (TypeScript, Node 24, no runtime deps): chat for Twitch EventSub + YouTube, mock
  Twitch with fake crowds and faults, OBS v5 + tech-difficulties card, overlay server, round recorder, job runner,
  supervisor (`tools/tower-supervisor.ps1`), broadcast program (`program.ts`), house fighters (= our day labor).
- `wiki/stage-protocol.md` (v2 envelope, reused as v3), `wiki/chat-queue.md` (bot limits learned live: batch,
  8 msgs / 30 s), `wiki/director.md` (camera story scoring), `wiki/broadcast-program.md`, `AGENTS.md`, `tests/check.sh`.

## Facts about this PC
- FNV: `C:\Program Files (x86)\Steam\steamapps\common\Fallout New Vegas`. Steam, exe **1.4.0.525**, clean vanilla +
  all DLC, Steam DRM `.bind` section, **not** Large-Address-Aware, no xNVSE, no GECK yet (`wiki/host-stack.md`).
- Node 24 is installed (cp2077-live uses it). Windows PowerShell 5.1 for scripts.
- Decomp reference: `https://github.com/momusdigital/fnv_decomp` (Steam 1.4.0.525). A sparse clone of `include/` +
  `build/units.json` next to this repo is enough.

## Host decisions (settled; don't reopen unless something breaks)
- Missions are the show; the Vault is a lobby with decorative jobs. No Vault simulation, no caps spending, no
  per-viewer XP. Caps only mark Vault progress; upgrades are automatic.
- VR only from missions. Tiers never mix. Day labor (AI) fills empty seats below candidates.
- Candidates (free) lose dweller + VR on death; citizens (paid) are recovered, keep VR across campaigns, reset SPECIAL
  between campaigns, collect bobbleheads; a citizen content pack (voice, personality, traits) comes later.
- No per-viewer camera command. Chatter text is never read aloud (settled; don't raise ToS worries about it).
- LLM writes mission templates offline; nothing generated live.

## Still open (ask the host when it matters)
Tier thresholds and VR awards after the T-02 simulation; reading membership on each platform; MVP formula.
Launch reality: subs need Twitch Affiliate, memberships need YouTube's Partner Program, so the first shows are
candidates only.

## Next steps (suggested order; re-plan freely)
1. `git init` this folder and commit (local only; ask before adding any remote).
2. **Tower track (no game needed):**
   - **T-01:** copy `cp2077-live/tower` to `tower/` on port 7078; strip CP2077 round/catalog/program logic; keep chat,
     OBS, ops, recorder, overlay, mock Twitch; add a `node:sqlite` database; adapt `tests/check.sh`.
   - **T-02:** `!<stat>` enlist + card, VR ledger, tiers, packages, candidate/citizen rules, presence, draft by tier +
     wait time, day labor, tier selection, results applied. Unit tests + a simulated 3-hour stream with 200 mock
     viewers; print the numbers for the host.
3. **Stage track (host's OK needed for installs):** S-00: propose exact downloads from official pages (4GB patcher,
   xNVSE, JIP LN, JohnnyGuitar, ShowOff, lStewieAl's Tweaks, NVTF, crash logger, GECK + Extender), install, pin
   versions, make the broadcast save. Then S-01 (`VaultStage` x86 plugin, CMake, MSVC v143 Win32, xNVSE plugin
   SDK, file bridge + heartbeat), then S-02 (squad fight at one vanilla location).
4. Keep `wiki/now.md` current at the end of every session.

## How the host likes to work
Plain, direct language. Build bottom-up from what works; measure (3-6 trials per arm); record rejected ideas with
reasons. Give unvarnished assessments when asked. Never wait on the host mid-task: deliver, say what to do, stop.
Ask before downloads, installs, or anything that touches `cp2077-live` or the game install.
