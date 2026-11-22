# Brief v1, section 3 (transcribed 2026-11-21 from the host's screenshot `2026-11-21-brief-v1-section-3.png`)

## 3. System Architecture & Tech Stack

```
[Twitch EventSub WS / Helix API] ──┐
[YouTube Live Chat API] ───────────┼──► [External Simulation Backend + DB]
│ - Source of Truth (1Hz Vault Sim Tick)
│ - Economy, Queue, Predictions, VIPs
│ - AI Orchestrator (Jev + LLM + ElevenLabs)
│ - DMCA-Safe Vault Radio Engine
│
(Local WebSocket / Named Pipe IPC)
│
▼
[xNVSE C++ Plugin (32-bit x86 DLL)]
(Guided by momusdigital/fnv_decomp)
- CameraDirector (Isometric + Swoop + VATS)
- ActorManager (HighProcess Override, TESPackage)
- CombatDirector (Chat V.A.T.S., TESCombatStyle)
- StageManager (Cell Sweeper, EnableParents, NavMesh)
- Audio/Visual Hooks (BSFaceGen Lip-Sync, DX Frame Capture)
│
▼
[Broadcast Overlay (OBS / WebGL / Browser Source)]
- Classic Fallout 1/2 Bottom HUD Bar
- Green CRT Event Log + 2D Pip-Boy Live Vault Map
- Talking Head Portrait Box & Diegetic CRT Cutscene Player
```
