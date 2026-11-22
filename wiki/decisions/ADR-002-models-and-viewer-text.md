# ADR-002: Where models sit

- **Status:** ACCEPTED 2026-11-22 (revised the same day: choice beats gated by stats; LLM-written mission templates).
  Chatter text is never read aloud (settled).

## Decision
Models **classify** and **write content ahead of time**. Code makes **measurements**, runs **combat** and owns
**VR, tiers, the draft and death rules**.

| A model may | Code always does | Reason |
| :--- | :--- | :--- |
| `jev`: map a squad member's free text to one unlocked option of a choice beat (or none below a confidence threshold) | Which options are unlocked (stat gates), the tally, the outcome | Typed choice in, exact outcome out. |
| `jev`: flag spam/abuse, classify commands | Command parsing, rate limits, bans (host only) | Fast gate in front of chat. |
| LLM: write mission templates **offline, in batches**, from the census | Validate every template (schema, real ids, difficulty budget); host approves; Tower shuffles | Nothing generated live; no scripts, only data. |
| LLM + TTS: briefings, NPC lines, radio, results lines from structured events | What happened | Facts come from the database. |
| Producer agent: GO on gates, macro picks, tuning between missions inside host ranges | VR, the draft, hit/damage, deaths, MVP | Measurements must be exact. |

Choice-beat details: [`missions.md`](../missions.md).

### Off the critical path
Voices, generated lines, ending slides, songs: nothing in a mission or the Vault waits on them.
