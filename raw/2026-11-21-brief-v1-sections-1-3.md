# PROJECT BRIEF: VAULT-TEC LIVE (Isometric Community Vault for Fallout: New Vegas)

## 1. High-Level Vision
We are building an interactive, chat-driven 3D Vault simulation and tactical RPG streamed live on **Twitch and YouTube**, running inside **Fallout: New Vegas (Steam PC v1.4.0.525)**.

- **Core Concept:** Think *Fallout Shelter* meets *RimWorld* meets classic *Fallout 1 & 2*—rendered live in 3D inside *Fallout: New Vegas* using a custom **Isometric / Trimetric Smart Camera Director**.
- **The Cast:** 50–100+ live viewers (chatters) are spawned as persistent, custom-named Vault Dwellers with S.P.E.C.I.A.L. stats, traits, jobs, and inventories.
- **The Loop:** Chat manages the Vault's resources (Power, Food/Water, Security, Morale), expands and upgrades Vault rooms, elects Overseers, defends against crises (Raiders, Radroaches, Mutinies), and dispatches 4-chatter **Away Teams** into repurposed Mojave Wasteland locations for Supply Runs, Hostage Rescues, and Voiced Negotiations.
- **Aesthetic & Narrative:** Styled after classic 1997 *Fallout 1* isometric cutaways + *New Vegas* storytelling—complete with dynamic **ElevenLabs voiced cutscenes**, in-world **Vault Radio DJ broadcasts**, and automated **"War Never Changes" Ending Slides** starring our viewers.

---

## 2. Core Architectural Philosophy (CRITICAL)
1. **Decoupled Source of Truth:** NEVER rely on Gamebryo `.fos` save files or unloaded cells to track game state. An **External Backend Daemon** (Node.js/Go/Python + SQLite/PostgreSQL) is the absolute Source of Truth for all chatter stats, inventories, Caps, XP, Vault vitals, and off-screen simulation ticks. **`FalloutNV.exe` is strictly the 3D Visualizer, Combat Engine, and Broadcast Camera.**
2. **How We Use `fnv_decomp`:** We are referencing `https://github.com/momusdigital/fnv_decomp` (a 100% byte-matching C++ decompilation of all 70,611 functions in `FalloutNV.exe` 1.4.0.525) as our **open-book engine blueprint** (exact structs, vtables, and memory addresses in `build/units.json`). We do NOT recompile a standalone executable; we build a **32-bit (x86) xNVSE C++ DLL Plugin** that hooks engine functions directly using `fnv_decomp` definitions.
3. **Strict Thread Safety:** `FalloutNV.exe` is a 32-bit x86 Gamebryo binary that is NOT thread-safe. Our xNVSE plugin's WebSocket/IPC listener runs on a background thread and pushes JSON commands into a thread-safe queue. **All engine API calls and memory writes MUST execute strictly on the Main Game Thread** inside our per-frame update hook.

---

## 3. System Architecture & Tech Stack