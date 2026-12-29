---
name: app-worlds
description: Set up and run persistent multi-agent worlds on a real web or mobile app using App Worlds, with SOUL.md personas, private SQLite memory, synchronized video replay, and optional local world physics.
---

# App Worlds Skill

Use this skill when the user wants realistic, persistent AI agents (each with their own `SOUL.md` personality, routine, and private memory) to use a real web or mobile app and record synchronized video replays.

## Philosophy: "Like Physics"

1. **No scripted tours.** Agents act only on what their own screen shows, guided by their `SOUL.md`, circadian attention window, and personal memory.
2. **Real boundaries.** Decide upfront what runs on the real app (`sandbox` on localhost/staging, or `guarded` on a shared deployment) vs. what runs in optional local `physics.mjs` (messaging, simulated payments, approvals, scheduling).
3. **Privacy-paused auth.** Recording stops before any sign-in/OTP step and resumes only after verification succeeds. Interrupted sign-ins pause for review instead of retrying automatically.
4. **Subscription-only inference.** App Worlds uses locally signed-in subscription CLIs (`Codex`, `Claude`, `Antigravity`), never API keys.

## Onboarding a New Project

1. **Check prerequisites:**
   ```sh
   node <app-worlds>/bin/app-worlds.mjs doctor
   ```
2. **Scaffold a World Pack** inside the target project (e.g. `world/`):
   ```sh
   node <app-worlds>/bin/app-worlds.mjs init ./world
   ```
3. **Configure `world/world.config.mjs`:**
   - Set `id`, `name`, `appName`, `timezone`, `timezoneLabel`, `timezoneOffsetHours`, and `port`.
   - Define `surfaces`:
     - Use `mode: 'sandbox'` for local or disposable staging apps (auto-discovers interactive ARIA controls and headings; add `denylist` for destructive buttons).
     - Use `mode: 'guarded'` for shared deployments (supply `allowlist`, `parse`, `maskScript`, and `verifyIsolation`).
   - Define `starters` (roles, surfaces, wake/sleep/break hours, preferred provider) and `organic` role/circumstance seeds so populations can grow past the starter cast.
4. **Author `SOUL.md` files** in `world/people/<name>/SOUL.md`:
   - Start with `# <Name>` followed by 200–4500 characters covering life context, tradeoffs/blind spots, daily routine, and voice.
   - Never script choices or invent app history inside `SOUL.md`.
5. **Add `world/physics.mjs` (optional):**
   - Compose from `app-worlds/physics`: `createPhysicsEngine`, `addInboxOptions`, `addDirectMessage`, `addPaymentFlow`, `addPipelineOptions`, `slotsOverlap`, `proposeAlternatives`.
6. **Launch the viewer:**
   ```sh
   node <app-worlds>/bin/app-worlds.mjs start ./world
   ```
   Open the printed `http://127.0.0.1:<port>/` URL to choose **People**, **Minutes**, and **Subscription** (`Auto`, `Codex`, `Claude`, `Antigravity`).
7. **Verify completed runs:**
   ```sh
   node <app-worlds>/bin/app-worlds.mjs verify ./world <run-id>
   ```
