import fs from 'node:fs'
import { join, isAbsolute } from 'node:path'
import { homedir } from 'node:os'
import { ensureRuntime, schemasDir } from '../core/runtime.mjs'
import { probeCodex, inferCodex, codexUsage } from './codex.mjs'
import { probeClaude, inferClaude, claudeLogin } from './claude.mjs'
import { probeAgy, inferAgy, agyQuota } from './agy.mjs'

export { codexUsage, claudeLogin, agyQuota }

export const names = { codex: 'Codex', claude: 'Claude', agy: 'Antigravity' }
export const providerIds = Object.keys(names)

const defaultWorkDir = () => ensureRuntime(join(homedir(), '.app-worlds', '_runtime')).work

export async function probeProvider(id, workDir = defaultWorkDir()) {
  if (id === 'codex') return probeCodex(workDir)
  if (id === 'claude') return probeClaude(workDir)
  if (id === 'agy') return probeAgy(workDir)
  throw Error('Unknown provider')
}

export function validateSubscription(selection) {
  if (selection !== 'auto' && !providerIds.includes(selection)) {
    throw Error('Choose Auto, Codex, Claude or Antigravity.')
  }
}

export async function providers(selection = 'auto', check, workDir = defaultWorkDir()) {
  validateSubscription(selection)
  const probe = check || (id => probeProvider(id, workDir))
  if (selection !== 'auto') {
    try {
      return [await probe(selection)]
    } catch {
      throw Error(
        `${names[selection]} is unavailable. Check its sign-in and quota or select another subscription.`
      )
    }
  }
  const checks = await Promise.allSettled(providerIds.map(id => probe(id)))
  const available = checks.flatMap(r => (r.status === 'fulfilled' ? [r.value] : []))
  if (!available.length) {
    throw Error('No verified subscription available. Check the signed-in CLIs and their quota.')
  }
  return available
}

export const checkSubscription = providers

export function assign(preference, available) {
  const i = Math.max(0, providerIds.indexOf(preference))
  for (let n = 0; n < providerIds.length; n++) {
    const found = available.find(v => v.id === providerIds[(i + n) % providerIds.length])
    if (found) return found
  }
  throw Error('No signed-in provider')
}

export function parseResult(id, raw) {
  try {
    if (id === 'codex') return JSON.parse(raw)
    if (id === 'claude') {
      const res = JSON.parse(raw)
      if (res.is_error || !res.structured_output) throw Error()
      return res.structured_output
    }
    if (id === 'agy') {
      const results = raw
        .split('\n')
        .filter(Boolean)
        .map(line => JSON.parse(line))
        .filter(e => e.event === 'result')
      const r = results[0]?.result
      if (results.length !== 1 || r.status !== 'SUCCESS' || !r.structured_output) throw Error()
      return r.structured_output
    }
    throw Error()
  } catch {
    throw Error(`${names[id] || id} returned no valid structured response`)
  }
}

export async function infer(provider, prompt, timeout = 45000, schema = 'decision.json', workDir = defaultWorkDir()) {
  const { id } = provider || {}
  const schemaFile = isAbsolute(schema) ? schema : join(schemasDir, schema)
  const schemaJson = fs.readFileSync(schemaFile, 'utf8').trim()
  let raw
  if (id === 'codex') {
    raw = await inferCodex({ prompt, schemaFile, timeout, workDir })
  } else if (id === 'claude') {
    raw = await inferClaude({ prompt, schemaJson, timeout, workDir })
  } else if (id === 'agy') {
    raw = await inferAgy({ provider, prompt, schemaJson, timeout, workDir })
  } else {
    throw Error('Missing subscription provider')
  }
  return parseResult(id, raw)
}
