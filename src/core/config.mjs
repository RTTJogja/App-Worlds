import fs from 'node:fs'
import { resolve, join, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { resolveDataDir } from './runtime.mjs'

export async function loadWorldConfig(targetPath) {
  const full = resolve(targetPath)
  const stat = fs.statSync(full)
  const dir = stat.isDirectory() ? full : dirname(full)
  const candidates = stat.isDirectory()
    ? ['world.config.mjs', 'world.config.js', 'world.json'].map(f => join(dir, f))
    : [full]
  const file = candidates.find(f => fs.existsSync(f))
  if (!file) throw Error(`No world.config.mjs or world.json found in ${dir}`)

  let raw
  if (file.endsWith('.json')) {
    raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  } else {
    const mod = await import(pathToFileURL(file).href)
    raw = typeof mod.default === 'function' ? await mod.default({ dir }) : (mod.default || mod)
  }

  const config = {
    id: raw.id || 'default',
    name: raw.name || 'App Worlds',
    subtitle: raw.subtitle || 'Real app sessions · persistent SOUL.md identities · private memory',
    appName: raw.appName || raw.name || 'this app',
    dir,
    configFile: file,
    dataDir: resolveDataDir(raw),
    port: raw.port ?? 4174,
    timezone: raw.timezone || 'UTC',
    timezoneLabel: raw.timezoneLabel || raw.timezone || 'UTC',
    timezoneOffsetHours: raw.timezoneOffsetHours ?? 0,
    scope: raw.scope || 'Sandbox exploration',
    startersDir: raw.startersDir ? resolve(dir, raw.startersDir) : dir,
    starters: raw.starters || [],
    organic: raw.organic || {},
    surfaces: raw.surfaces || {},
    storage: raw.storage || {},
    physics: raw.physics || null,
    createDriver: raw.createDriver || null,
    transformRoster: raw.transformRoster || null,
    stageOf: raw.stageOf || null,
    isPrivateChoice: raw.isPrivateChoice || (() => false),
    samePhysicsChoice: raw.samePhysicsChoice || null,
    onObservation: raw.onObservation || null,
    onBlocked: raw.onBlocked || null,
    promptFor: raw.promptFor || null,
    worldRules: raw.worldRules || '',
    roleGuidance: raw.roleGuidance || null,
    guestGuidance: raw.guestGuidance || null,
    circumstanceFor: raw.circumstanceFor || null,
    memberNotice: raw.memberNotice,
    physicsGuidance: raw.physicsGuidance || '',
    deviceCheck: raw.deviceCheck || null,
    caseLabel: raw.caseLabel || null
  }

  if (typeof config.physics === 'string') {
    const pMod = await import(pathToFileURL(resolve(dir, config.physics)).href)
    config.physics = pMod.default || pMod.createPhysics || pMod
  }

  return config
}
