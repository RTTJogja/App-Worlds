# App Worlds

**Persistent, living multi-agent worlds that use your real web and mobile apps—like physics.**

Instead of scripted end-to-end tests or synthetic chat logs, **App Worlds** drops a population of fictional people—each with their own `SOUL.md` personality, daily routine, private SQLite memory, and real browser or mobile session—onto your actual application. They explore at their own pace, remember what happened in earlier runs, interact through your app or a shared local physics engine, and record synchronized multi-track video you can scrub and audit side by side.

- **Zero npm dependencies** — pure Node ESM + built-in `node:sqlite`.
- **Subscription-only AI routing** — uses your existing signed-in **Codex (ChatGPT)**, **Claude**, and **Antigravity (Gemini)** CLIs with an `Auto` mix or single-provider selector. No API keys.
- **`SOUL.md` personalization** — each person notices different things, weighs different tradeoffs, waits when off duty, and grows organically as you scale population size.
- **Synchronized video replay & forensic audit** — live stills, verified MP4 recordings (`ffmpeg`/`ffprobe`), storage budgeting, memory citation jump-links, WebVTT simulation captions, and downloadable JSONL/Markdown reports.
- **Sandbox & Guarded modes** — point at a local/staging app in 5 minutes with auto-discovered controls (`sandbox`), or lock down a shared deployment with strict allowlists, DOM masks, and privacy-paused sign-in (`guarded`).
- **Composable World Physics** — optional SQLite-backed primitives for direct messaging, simulated payments/receipts, scheduling conflicts, and multi-step onboarding/review pipelines.

---

## Requirements

- **Node.js 22.5+** (tested on Node 24 / 26 with built-in `node:sqlite`)
- **At least one signed-in subscription CLI**: `codex`, `claude`, or `agy`
- **Browser automation**: `agent-browser` (for web surfaces)
- **Video verification**: `ffmpeg` and `ffprobe`
- *(Optional)* **Mobile automation**: `agent-device` (for Android/iOS surfaces)

Check your environment anytime:

```sh
node bin/app-worlds.mjs doctor
```

---

## 60-Second Quickstart (Local Demo)

App Worlds ships with a zero-dependency local demo app ([examples/demo-market](examples/demo-market/)) featuring buyers, providers, and operations staff.

1. Start the local demo app in one terminal:
   ```sh
   node examples/demo-market/app.mjs
   ```
2. Start the App Worlds viewer for the demo world in another terminal:
   ```sh
   node bin/app-worlds.mjs start examples/demo-market --foreground
   ```
3. Open `http://127.0.0.1:4175/`, choose **People**, **Minutes**, and **Subscription**, and click **Start run**.

---

## Create a World for Your Own Project

Scaffold a new World Pack inside any repository:

```sh
node bin/app-worlds.mjs init ./world
```

This creates `world/world.config.mjs` and three starter `SOUL.md` personas:

```text
world/
├── world.config.mjs       # URLs, surfaces, timezone, starter cast, organic growth rules
├── physics.mjs            # optional local world rules (inbox, ledger, schedule, pipeline)
└── people/
    ├── alex/SOUL.md
    ├── sam/SOUL.md
    └── jordan/SOUL.md
```

Start the viewer against your World Pack:

```sh
node bin/app-worlds.mjs start ./world
```

Each world keeps its own isolated state in `~/.app-worlds/<world-id>/` (`people.sqlite`, `runs/`, saved browser sessions, and `viewer.log`).

---

## Core Concepts

### 1. `SOUL.md` Identities & Organic Population
Each resident has an editable `SOUL.md` file describing their outside obligations, tradeoffs, daily rhythm, and voice. When you increase the **People** count beyond your starter cast, App Worlds generates persistent new residents with unique identities and `SOUL.md` profiles—and preserves dormant people and their memories if you later lower the count.

### 2. Private Memory & Contact Recall
Every observation is stored in SQLite keyed strictly to that person's identity. Before each decision, a person recalls their recent observations, relevant older memories, and their last contact with a peer—never another person's private history. Citations are logged and verifiable with `app-worlds verify`.

### 3. Two-Tier Surface Drivers
- **`mode: 'sandbox'`** (`src/surfaces/browser.mjs`) — auto-discovers visible interactive controls and headings from the accessibility tree, filtering out any `denylist` patterns. Best for `localhost` and staging environments.
- **`mode: 'guarded'`** — delegates control allowlists, fact redaction, DOM isolation masks, and privacy-paused sign-in to custom hooks in your World Pack. Best when browsing a shared deployment safely.

### 4. Composable World Physics (`src/physics/`)
When testing real-world workflows that happen partly outside the app (like WhatsApp messages, manual payment verification, multi-step hiring trials, or shift handovers), compose a local `physics.mjs` from the built-in transactional primitives:
- `createPhysicsEngine` — atomic SQLite state transitions with stale-view protection
- `addInboxOptions` / `addDirectMessage` — peer-to-peer messages with explicit read receipts
- `addPaymentFlow` / `refundIfPaid` — simulated receipts, verification, returns, and refunds
- `slotsOverlap` / `proposeAlternatives` / `hasConflict` — conflict-free scheduling and rescheduling
- `addPipelineOptions` — apply → invite → multi-step exercises → pass / revise / accept / reject

### 5. Security & Privacy Model
- The viewer binds exclusively to `127.0.0.1` with strict `Host`, `Origin`, `Sec-Fetch-Site`, and CSP headers.
- Subprocesses run with a minimal sanitized environment.
- Private authentication stops video recording before any credential or OTP entry, verifies the resulting account off camera, and pauses interrupted sign-ins for review rather than retrying.

---

## Bundled Agent Skill

This repository includes an agent skill at [`skills/app-worlds/SKILL.md`](skills/app-worlds/SKILL.md) so AI coding agents can inspect any repository, write realistic `SOUL.md` profiles, wire up `world.config.mjs`, and launch App Worlds automatically.

---

## Development & Verification

```sh
npm test
npm run privacy-check
```

## License

[MIT](LICENSE)
