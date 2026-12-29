import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import fs from 'node:fs'

process.umask(0o077)

export const coreDir = import.meta.dirname
export const schemasDir = resolve(coreDir, '../schemas')
export const delay = ms => new Promise(ok => setTimeout(ok, ms))

export const cleanEnv = () =>
  Object.fromEntries(
    ['HOME', 'PATH', 'TMPDIR', 'USER', 'LANG', 'LOGNAME', 'SHELL', 'CODEX_HOME', 'APP_WORLDS_DEVICE_BIN']
      .filter(k => process.env[k])
      .map(k => [k, process.env[k]])
  )

export function resolveDataDir(config = {}) {
  if (config.dataDir) return resolve(config.dataDir.replace(/^~(?=\/|$)/, homedir()))
  const slug = String(config.id || 'default').toLowerCase().replace(/[^a-z0-9-_]+/g, '-')
  return join(homedir(), '.app-worlds', slug)
}

export function ensureRuntime(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  const work = join(dataDir, 'empty')
  fs.mkdirSync(work, { recursive: true, mode: 0o700 })
  return { root: dataDir, work }
}

export function run(bin, args, input = '', timeout = 30000, cwd = process.cwd()) {
  return new Promise((ok, bad) => {
    const child = execFile(
      bin,
      args,
      { cwd, env: cleanEnv(), timeout, maxBuffer: 8 * 1024 * 1024 },
      (err, out, stderr) => {
        if (!err) return ok(out.trim())
        const combined = `${stderr || ''}${out || ''}`
        const reason = /usage limit|rate limit|quota|out of credits|hit your limit/i.test(combined)
          ? 'subscription limit'
          : /covered by|outside the viewport|no longer loaded|not found in current/i.test(combined)
            ? 'target unavailable'
            : err.killed
              ? 'timeout'
              : err.code === 'ENOENT'
                ? 'not installed'
                : 'command failed'
        const label = bin === 'codex' ? 'Codex' : bin.split('/').pop()
        const op = bin === 'codex' ? 'decision' : args[0] === '--session' ? args[2] : args[0]
        bad(Error(`${label} ${op} · ${reason}`))
      }
    )
    child.stdin.on('error', () => {})
    child.stdin.end(input)
  })
}
