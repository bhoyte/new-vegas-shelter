# AGENTS.md — Operating Contract (`new-vegas-shelter`)

1. **Wiki rule (same as `cp2077-live`):** `raw/` is append-only source material. `wiki/` is compiled working memory.
   Before any task read `wiki/index.md` and `wiki/now.md`. After meaningful work, update `wiki/now.md` and the pages you
   touched before stopping. The wiki is a notebook, not marching orders: every rule carries its reason, and discovered truths (code, game,
   measurements) win over any page. When they do, say so and update the page.
2. **Iterate from what works:** prove one engine primitive per spike (`wiki/roadmap.md`), measure before and after
   (3-6 trials per arm), record rejected levers so nobody retries them.
3. **Engine ladder (`ADR-004`):** ESP data, then script commands (vanilla, xNVSE, JIP LN, JohnnyGuitar, ShowOff), then
   our plugin, then a raw hook only with a decomp citation, a probe and a reason. Facts go in `wiki/engine-facts.md`.
4. **C++ / FalloutNV.exe 1.4.0.525:**
   - 32-bit x86 MSVC; respect `__thiscall` / `__cdecl` / `__fastcall` on every hook.
   - Cite the `momusdigital/fnv_decomp` header or `build/units.json` address in a comment before using any offset.
     Decomp names can be wrong; a probe in the running game is the proof.
   - Game objects only on the main thread (xNVSE `MainGameLoop` drain). IO threads never touch them.
5. **State:** Tower's database is the source of truth. The game boots the broadcast save and is never saved during a
   show (`ADR-003`).
6. **Models (`ADR-002`):** code measures, runs combat and owns caps, kill credit and siege outcomes (`ADR-005`), because those numbers must be exact. Models
   classify (`jev`) and write and voice content. Nothing about models is settled (host, 2026-11-27): live generation,
   generated voices and text made from chatter's comments are all on the table when they give viewers a reason to
   come back. Immersion and ownership matter most.
7. **Latency:** keep everything playable in an isometric view and robust to 2-8 s of stream delay. No input window
   under 30 s; use standing orders and queued intents.
8. **Jobs on the host PC:** `.agent/queue/NNN-name.ps1`, output in `.agent/out/`. Parse-check every `.ps1` before
   sending. Never wait on the host: deliver, say what to do, stop.
9. Speak in plain, direct language. Follow `wiki/glossary.md`.
