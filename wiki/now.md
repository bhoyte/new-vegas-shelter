# Now (`new-vegas-shelter`)

## 2026-11-22 (evening): git, T-01 passed, T-02 built and simulated
- Git repo, local only (no remote). Two commits so far plus this session's wiki/sim commit.
- **T-01 passed** ([`spikes/T-01-tower-copy.md`](spikes/T-01-tower-copy.md)): Tower in `tower/` on port 7078, copied
  from cp2077-live and stripped of CP2077 rounds/catalog/program/camera/bench. Chat (Twitch EventSub, YouTube, mock
  Twitch), OBS card, job runner, supervisor, stage link (v3 files; missing plugin folder = "not installed", nothing
  written to the game). `node:sqlite` confirmed on Node 24.22.2. `bash tests/check.sh` passes; **typecheck skipped**
  until the host OKs `npm install` (TypeScript + @types/node, dev only) in `tower/`.
- Fixed a YouTube sign-in race in our copy; **the same bug makes cp2077-live's own YouTube test fail today**
  (not touched there; 4-line fix in `tower/src/youtube.ts`, `finishing`).
- **T-02 built** ([`spikes/T-02-vault-sim.md`](spikes/T-02-vault-sim.md)): `vault.ts` (SQLite), `desk.ts`, `sim.ts`,
  14 unit tests. Simulation at 200 viewers: tiers never mixed, VR exact, only present viewers drafted, bot under its
  cap: all pass. "Every present viewer drafted" fails (50%) and can't pass as written.

## Host decisions 2026-11-22
- **Fresh-first (4 h) and max-skip (5) are now the defaults** (`RULES` in `tower/src/vault.ts`; vault-rep.md
  section 4 updated). Reruns: 78% of enlisted viewers drafted at 200 viewers (was 50%), 98% at 50.
- **Tier step stays 250.** At 200+ viewers candidates will mostly top out around T3 in a campaign; at 50 viewers
  they reach T5. Revisit with real audience numbers.
- Found right after: across streams, returning regulars (last played days ago) go ahead of today's newcomers.
  **Measured the fix ("session wait") and the host turned it on (2 h gap):** at 200 viewers, streams 2+, newcomers drafted 44% -> 78%, returning
  72% -> 68%, present 60+ min without a seat 4.1 -> 0.2 per stream; no effect at 50 viewers
  ([`spikes/T-02`](spikes/T-02-vault-sim.md), finding 7).

- **T-02 pass condition is now "nobody present and waiting 30+ min is left without a seat".** Passes for one stream
  at 50 and 100 viewers; misses at 200 (longest 34 min) and in 12-stream campaigns at both 50 and 200 viewers.
  Traced: the opening rush (returning viewers all want a seat in the first minutes) and lurkers in small tiers.
  Not bugs. More seats halve the campaign misses; a tier running with 1 viewer makes them worse (rejected).

- **T-02 closed (passed at launch scale)** by the host: one stream at <=100 viewers meets every condition. The
  30-min number at 200 viewers / in campaigns is tracked, with the opening-rush levers untested
  ([`spikes/T-02`](spikes/T-02-vault-sim.md)).

## Waiting on the host
1. Lapsed membership at rollover: coded as "treated as a candidate (retired)". Confirm.
2. OK for `npm install` in `tower/` (typecheck).

## Next physical step
Stage 0 Tower work is done (T-01, T-02). Next, either S-00 (propose exact downloads from official pages for the host's
OK: 4GB patcher, xNVSE, JIP LN, JohnnyGuitar, ShowOff, lStewieAl's Tweaks, NVTF, crash logger, GECK + Extender) or
Tower-side prep for S-02 (`mission.load` / `mission.end` wiring and a stage simulator like cp2077's). Game-side work
waits for the host's OK.

## Open (ask when it matters)
Exact VR awards; how membership is read on each platform; MVP formula (coded: damage + 100 x objective actions,
survivors only, ties by kills then VR).

## Earlier
- 2026-11-22 afternoon: design simplified: missions are the show, the Vault is the lobby (see vault-rep, missions,
  vault-rooms).
- 2026-11-22 morning: ADRs accepted; FNV install checked (Steam 1.4.0.525, clean, not LAA, no xNVSE/GECK).
- 2026-11-21: repo bootstrapped from the brief review; decomp checks in [`engine-facts.md`](engine-facts.md).
