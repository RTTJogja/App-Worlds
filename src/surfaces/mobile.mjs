import fs from 'node:fs'
import { join, dirname } from 'node:path'
import { run, delay } from '../core/runtime.mjs'

export function resolveDeviceBin({ root, surfaceConfig = {} } = {}) {
  if (surfaceConfig.deviceBin && fs.existsSync(surfaceConfig.deviceBin)) return surfaceConfig.deviceBin
  if (process.env.APP_WORLDS_DEVICE_BIN && fs.existsSync(process.env.APP_WORLDS_DEVICE_BIN)) {
    return process.env.APP_WORLDS_DEVICE_BIN
  }
  const saved = root ? join(root, 'device-bin') : ''
  if (saved && fs.existsSync(saved)) {
    const candidate = fs.readFileSync(saved, 'utf8').trim()
    if (candidate && fs.existsSync(candidate)) return candidate
  }
  return 'agent-device'
}

export function parseMobileControls(tree, { appPackage, allowlist, denylist } = {}) {
  if (appPackage && !tree.includes('App: ' + appPackage)) throw Error('Mobile device left target app')
  const actions = {}
  const facts = []
  const regex = /^(@e[\w-]+) \[(?:button|group|image)\] "([^"]+)"/gm
  for (const m of tree.matchAll(regex)) {
    const label = m[2].replaceAll('\\n', '\n').trim()
    const key = label.split('\n')[0].trim()
    if (!key || key.length > 80) continue
    if (allowlist && !allowlist.test(key)) continue
    if (denylist && denylist.test(key)) continue
    actions[key] = m[1]
  }
  return { actions, facts }
}

export class MobileDriver {
  constructor(person, { root, surfaceConfig = {} } = {}) {
    this.p = person
    this.native = true
    this.stage = 'member'
    this.surfaceConfig = surfaceConfig
    this.appPackage = surfaceConfig.appPackage
    this.bin = resolveDeviceBin({ root, surfaceConfig })
    this.recording = false
  }

  cmd(...args) {
    return run(this.bin, args)
  }

  secretFill(ref, value) {
    if (!ref || !value) throw Error('Input field unavailable')
    return run(this.bin, ['fill', ref, '--text-stdin'], value)
  }

  tree() {
    return this.cmd('snapshot', '-i', '--force-full')
  }

  async click(ref) {
    if (!ref) throw Error('Visible control not found')
    await this.cmd('press', ref)
    await delay(750)
  }

  async navigate(choice, ref) {
    if (this.surfaceConfig.navigate) return this.surfaceConfig.navigate(this, choice, ref)
    return this.click(ref)
  }

  async wait(pattern, seconds = 15) {
    for (let i = 0; i < seconds; i++) {
      const s = await this.tree()
      if (pattern.test(s)) return s
      await delay(900)
    }
    throw Error(`${this.p.name} · expected mobile screen unavailable`)
  }

  async prepare() {
    if (this.appPackage) await this.cmd('open', this.appPackage, '--relaunch')
    if (this.surfaceConfig.onPrepare) await this.surfaceConfig.onPrepare(this)
  }

  async observe() {
    const tree = await this.tree()
    if (this.surfaceConfig.parse) return this.surfaceConfig.parse(this.p, tree, '', this)
    return parseMobileControls(tree, {
      appPackage: this.appPackage,
      allowlist: this.surfaceConfig.mode === 'guarded' ? this.surfaceConfig.allowlist : undefined,
      denylist: this.surfaceConfig.denylist
    })
  }

  async snap(file) {
    await this.cmd('screenshot', file)
  }

  async begin(file) {
    this.dir = dirname(file)
    await this.cmd('record', 'start', '--scope', 'app', file, '--hide-touches')
    this.recording = true
  }

  async end() {
    await run(this.bin, ['record', 'stop'], '', 65000, this.dir)
    this.recording = false
  }
}
