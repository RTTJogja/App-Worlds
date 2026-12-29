#!/usr/bin/env node
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { join, resolve } from 'node:path'
import { loadWorldConfig } from '../src/core/config.mjs'
import { createRunner } from '../src/core/runner.mjs'
import { report } from '../src/core/report.mjs'
import { verifyRun } from '../src/core/verify.mjs'
import { cleanEnv, ensureRuntime, run } from '../src/core/runtime.mjs'
import { checkSubscription, probeProvider, providerIds, names } from '../src/providers/index.mjs'
import { startViewer } from '../src/viewer/server.mjs'

function usage() {
  console.log(`App Worlds — persistent multi-agent worlds on real apps

Usage:
  app-worlds doctor
  app-worlds init [dir]
  app-worlds start <world-dir> [--port 4174] [--device-bin <path>] [--foreground]
  app-worlds run <world-dir> <people> <minutes> [auto|codex|claude|agy]
  app-worlds report <world-dir> <run-id>
  app-worlds verify <world-dir> <run-id>
`)
}

function parseFlags(args) {
  const positional = []
  const flags = {}
  for (let i = 0; i < args.length; i++) {
    const a = args[i]
    if (a === '--foreground') flags.foreground = true
    else if (a === '--port' && args[i + 1]) flags.port = Number(args[++i])
    else if (a === '--device-bin' && args[i + 1]) flags.deviceBin = args[++i]
    else if (!a.startsWith('--')) positional.push(a)
  }
  return { positional, flags }
}

async function cmdDoctor() {
  console.log(`Node: ${process.version}`)
  for (const [label, bin, args] of [
    ['ffmpeg', 'ffmpeg', ['-version']],
    ['ffprobe', 'ffprobe', ['-version']],
    ['agent-browser', 'agent-browser', ['--version']]
  ]) {
    try {
      const out = await run(bin, args, '', 8000)
      console.log(`[ok]   ${label}: ${out.split('\n')[0]}`)
    } catch {
      console.log(`[miss] ${label}: not found on PATH`)
    }
  }
  const { work } = ensureRuntime(join(process.env.HOME || '/tmp', '.app-worlds', '_runtime'))
  for (const id of providerIds) {
    try {
      const res = await probeProvider(id, work)
      console.log(`[ok]   ${names[id]}: ${res.plan}${res.model ? ' (' + res.model + ')' : ''}`)
    } catch (err) {
      console.log(`[off]  ${names[id]}: ${err.message}`)
    }
  }
}

function cmdInit(targetDir = './world') {
  const dir = resolve(targetDir)
  const peopleDir = join(dir, 'people')
  fs.mkdirSync(join(peopleDir, 'alex'), { recursive: true })
  fs.mkdirSync(join(peopleDir, 'sam'), { recursive: true })
  fs.mkdirSync(join(peopleDir, 'jordan'), { recursive: true })

  const writeIfMissing = (file, content) => {
    if (!fs.existsSync(file)) fs.writeFileSync(file, content)
  }

  writeIfMissing(
    join(dir, 'world.config.mjs'),
    `export default {
  id: 'my-app',
  name: 'My App World',
  appName: 'My App',
  subtitle: 'Real app sessions · persistent SOUL.md identities · private memory',
  timezone: 'UTC',
  timezoneLabel: 'UTC',
  timezoneOffsetHours: 0,
  port: 4174,
  scope: 'Sandbox exploration',
  surfaces: {
    Web: {
      driver: 'browser',
      mode: 'sandbox',
      url: 'http://127.0.0.1:3000/',
      viewport: [390, 844],
      denylist: /delete account|sign out/i
    }
  },
  starters: [
    { id: 'u1', name: 'Alex', role: 'Customer', surface: 'Web', preference: 'codex', rise: 7, bed: 22, breaks: [8, 12, 19] },
    { id: 'u2', name: 'Sam', role: 'Provider', surface: 'Web', preference: 'claude', rise: 6, bed: 21, breaks: [7, 13, 18] },
    { id: 'u3', name: 'Jordan', role: 'Support', surface: 'Web', preference: 'agy', rise: 8, bed: 21, breaks: [9, 12, 17] }
  ],
  organic: {
    roles: ['Customer', 'Provider'],
    surface: 'Web'
  }
}
`
  )

  writeIfMissing(
    join(peopleDir, 'alex', 'SOUL.md'),
    `# Alex
I am a busy customer comparing services on my phone between errands. I care most about clear pricing and knowing when things will actually happen before I commit.

## What I notice
I scan for total cost and cancellation rules first. When a screen feels vague or hides details behind extra clicks, I pause and reconsider instead of blindly continuing.

## A day outside the app
I check my phone over morning coffee, around lunch, and after dinner. If nothing has changed since my last check, I put the phone down and go back to work.

## How I sound
Brief, polite, and practical. "Could you confirm the final timing before I book?"
`
  )

  writeIfMissing(
    join(peopleDir, 'sam', 'SOUL.md'),
    `# Sam
I am an independent service provider looking for steady, predictable work that fits around my existing schedule.

## What I notice
I check requirements, timing, and expectations carefully before accepting anything. Ambiguous requests make me ask clarifying questions rather than guess.

## A day outside the app
I check updates early in the morning and between afternoon commitments. Evenings are for family, so I stop checking once I am off duty.

## How I sound
Calm, straightforward, and dependable. "I can take that slot if access details are ready ahead of time."
`
  )

  writeIfMissing(
    join(peopleDir, 'jordan', 'SOUL.md'),
    `# Jordan
I coordinate operations and support so customers and providers have clear expectations before anything is confirmed.

## What I notice
I verify details before making promises, watch for scheduling conflicts, and check whether both sides have actually read the latest update.

## A day outside the app
I review incoming items during office hours, follow up on stalled cases in the afternoon, and wrap up neatly before signing off.

## How I sound
Measured, helpful, and transparent. "Let me confirm availability on both sides before locking this in."
`
  )

  console.log(`Initialized World Pack in ${dir}`)
  console.log(`Edit ${join(dir, 'world.config.mjs')} with your app URL, then run:`)
  console.log(`  app-worlds start ${dir}`)
}

async function cmdStart(worldDir, flags) {
  if (!worldDir) throw Error('Provide a world directory or world.config.mjs path')
  const config = await loadWorldConfig(worldDir)
  if (flags.port) config.port = flags.port
  const { root, work } = ensureRuntime(config.dataDir)
  if (flags.deviceBin) {
    if (!fs.existsSync(flags.deviceBin)) throw Error('Device binary not found: ' + flags.deviceBin)
    fs.writeFileSync(join(root, 'device-bin'), flags.deviceBin, { mode: 0o600 })
  }
  await checkSubscription('auto', undefined, work)

  if (flags.foreground) {
    await startViewer(config)
    return
  }

  const url = `http://127.0.0.1:${config.port}/`
  const running = async () => {
    try {
      const res = await fetch(url + 'runs', { signal: AbortSignal.timeout(1500) })
      return Array.isArray((await res.json()).runs)
    } catch {
      return false
    }
  }
  if (!(await running())) {
    const logFd = fs.openSync(join(root, 'viewer.log'), 'a', 0o600)
    const args = [
      resolve(import.meta.dirname, 'app-worlds.mjs'),
      'start',
      resolve(worldDir),
      '--foreground',
      '--port',
      String(config.port)
    ]
    const child = spawn(process.execPath, args, {
      cwd: config.dir,
      stdio: ['ignore', logFd, logFd],
      detached: true,
      env: cleanEnv()
    })
    fs.closeSync(logFd)
    child.unref()
    await new Promise(ok => setTimeout(ok, 900))
    if (!(await running())) throw Error(`Viewer did not start. Inspect ${join(root, 'viewer.log')}`)
  }
  console.log(`${config.name} · ${url}`)
}

async function cmdRun(worldDir, peopleStr, minutesStr, subscription = 'auto') {
  if (!worldDir) throw Error('Provide a world directory')
  const config = await loadWorldConfig(worldDir)
  const runner = createRunner(config)
  try {
    const m = await runner.start(Number(peopleStr), Number(minutesStr), subscription)
    console.log(m.state, m.error || '', m.id)
  } finally {
    runner.close()
  }
}

async function cmdReport(worldDir, runId) {
  if (!worldDir || !runId) throw Error('Usage: app-worlds report <world-dir> <run-id>')
  const config = await loadWorldConfig(worldDir)
  await report(join(config.dataDir, 'runs', runId), { worldName: config.name })
  console.log('Report updated:', join(config.dataDir, 'runs', runId, 'analysis.md'))
}

async function cmdVerify(worldDir, runId) {
  if (!worldDir || !runId) throw Error('Usage: app-worlds verify <world-dir> <run-id>')
  const config = await loadWorldConfig(worldDir)
  const stats = verifyRun(config.dataDir, runId)
  console.log(JSON.stringify(stats, null, 2))
}

const [cmd, ...rest] = process.argv.slice(2)
const { positional, flags } = parseFlags(rest)

try {
  if (!cmd || cmd === '--help' || cmd === '-h') usage()
  else if (cmd === 'doctor') await cmdDoctor()
  else if (cmd === 'init') cmdInit(positional[0])
  else if (cmd === 'start') await cmdStart(positional[0], flags)
  else if (cmd === 'run') await cmdRun(positional[0], positional[1], positional[2], positional[3])
  else if (cmd === 'report') await cmdReport(positional[0], positional[1])
  else if (cmd === 'verify') await cmdVerify(positional[0], positional[1])
  else {
    usage()
    process.exitCode = 1
  }
} catch (err) {
  console.error(err.message)
  process.exitCode = 1
}
