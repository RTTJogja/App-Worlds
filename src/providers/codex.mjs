import { execFile, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { cleanEnv, run } from '../core/runtime.mjs'

export function codexUsage(workDir) {
  return new Promise((resolve, reject) => {
    const p = spawn('codex', ['app-server', '--forced-login-method', 'chatgpt'], {
      cwd: workDir,
      env: cleanEnv(),
      stdio: ['pipe', 'pipe', 'ignore']
    })
    const timer = setTimeout(() => end(), 15000)
    function end(reply) {
      clearTimeout(timer)
      p.kill()
      if (!reply) return reject(Error('Cannot verify ChatGPT subscription allowance'))
      if (reply.ordinaryUsageAllowed === false) return reject(Error('Ordinary Codex usage unavailable'))
      const windows = [reply.rateLimits?.primary, reply.rateLimits?.secondary].filter(Boolean)
      if (!windows.length || windows.some(w => !Number.isFinite(w.usedPercent) || w.usedPercent >= 100)) {
        return reject(Error('No verified Codex capacity left'))
      }
      resolve(windows.map(({ usedPercent, windowDurationMins, resetsAt }) => ({ usedPercent, windowDurationMins, resetsAt })))
    }
    const send = (method, id, params) => p.stdin.write(JSON.stringify({ method, id, params }) + '\n')
    p.stdin.on('error', () => {})
    p.once('error', () => end())
    p.once('exit', () => {
      clearTimeout(timer)
      reject(Error('Subscription status unavailable'))
    })
    createInterface({ input: p.stdout }).on('line', line => {
      let v
      try {
        v = JSON.parse(line)
      } catch {
        return
      }
      if (v.id === 1) {
        send('initialized')
        send('account/rateLimits/read', 2, {})
      }
      if (v.id === 2) end(v.result)
    })
    send('initialize', 1, { clientInfo: { name: 'app_worlds', version: '0.1.0' } })
  })
}

export async function probeCodex(workDir) {
  const signed = await new Promise(ok =>
    execFile('codex', ['login', 'status'], { cwd: workDir, env: cleanEnv(), timeout: 8000 }, (err, out, stderr) =>
      ok(!err && /Logged in using ChatGPT/i.test(out + stderr))
    )
  )
  if (!signed) throw Error('ChatGPT login required')
  return { id: 'codex', plan: 'ChatGPT', windows: await codexUsage(workDir) }
}

export async function inferCodex({ prompt, schemaFile, timeout, workDir }) {
  return run(
    'codex',
    [
      'exec',
      '--ignore-user-config',
      '--ephemeral',
      '--no-subagents',
      '--no-read-memories',
      '--web-search',
      'disabled',
      '--disable',
      'shell_tool',
      '--disable',
      'apps',
      '--sandbox',
      'read-only',
      '--skip-git-repo-check',
      '--effort',
      'low',
      '--output-schema',
      schemaFile,
      '-'
    ],
    prompt,
    timeout,
    workDir
  )
}
