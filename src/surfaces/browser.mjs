import fs from 'node:fs'
import { join } from 'node:path'
import { run, delay } from '../core/runtime.mjs'

export function parseAriaControls(tree, { allowlist, denylist } = {}) {
  const actions = {}
  const facts = []
  const seenLabels = new Map()
  const regex = /^\s*- (?:button|link|tab|menuitem|DisclosureTriangle|generic) "([^"]+)" \[(?!disabled).*?ref=(e\d+)\]/gm
  for (const m of tree.matchAll(regex)) {
    const rawLabel = m[1].replaceAll('\\n', '\n').trim()
    const key = rawLabel.split('\n')[0].trim()
    if (!key || key.length > 80) continue
    if (allowlist && !allowlist.test(key)) continue
    if (denylist && denylist.test(key)) continue
    const ref = '@' + m[2]
    const count = (seenLabels.get(key) || 0) + 1
    seenLabels.set(key, count)
    const uniqueKey = count === 1 ? key : `${key} (${count})`
    actions[uniqueKey] = ref
  }
  const headingRegex = /^\s*- (?:heading|status|alert) "([^"]+)"/gm
  for (const m of tree.matchAll(headingRegex)) {
    const text = m[1].replaceAll('\\n', ' ').replace(/\s+/g, ' ').trim()
    if (text && text.length <= 120 && !/@|https?:|\d{7,}/i.test(text)) facts.push(text)
  }
  return { actions, facts: [...new Set(facts)].slice(0, 16) }
}

export function extractTextFacts(raw, { patterns = [] } = {}) {
  const text = String(raw || '').replaceAll('\\n', ' ').replace(/\s+/g, ' ')
  const facts = []
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) facts.push(match[0].trim())
  }
  return [...new Set(facts)].slice(0, 16)
}

export function findRef(tree, pattern) {
  const line = tree.split('\n').find(x => pattern.test(x) && !x.includes('disabled'))
  return line?.match(/^@e[\w-]+/)?.[0] || line?.match(/ref=(e\d+)/)?.[1]?.replace(/^e/, '@e')
}

export class BrowserDriver {
  constructor(person, { root, surfaceConfig = {}, worldId = 'world' } = {}) {
    this.p = person
    this.native = false
    this.stage = 'member'
    this.surfaceConfig = surfaceConfig
    this.url = surfaceConfig.url
    if (!this.url) throw Error(`Missing URL for web surface (${person.surface || 'Web'})`)
    this.viewport = surfaceConfig.viewport || ['390', '844']
    this.mode = surfaceConfig.mode || 'sandbox'
    this.state = join(root, `${person.id}.json`)
    this.prefix = ['--session', `aw-${worldId}-${person.id}`]
    this.recording = false
  }

  cmd(...args) {
    return run('agent-browser', [...this.prefix, ...args])
  }

  secretFill(ref, value) {
    if (!ref || !value) throw Error('Input field unavailable')
    return run(
      'agent-browser',
      [...this.prefix, 'batch', '--bail', '--json', '--omit-command'],
      JSON.stringify([['fill', ref, value]])
    )
  }

  tree() {
    return this.cmd('snapshot', '-i')
  }

  async click(ref) {
    if (!ref) throw Error('Visible control not found')
    await this.cmd('click', ref)
    await delay(750)
  }

  async navigate(choice, ref) {
    if (this.surfaceConfig.navigate) {
      return this.surfaceConfig.navigate(this, choice, ref)
    }
    return this.click(ref)
  }

  async wait(pattern, seconds = 15) {
    for (let i = 0; i < seconds; i++) {
      const s = await this.tree()
      if (pattern.test(s)) return s
      await delay(900)
    }
    throw Error(`${this.p.name} · expected screen unavailable`)
  }

  async prepare() {
    if (fs.existsSync(this.state)) await this.cmd('state', 'load', this.state)
    await this.cmd('open', this.url)
    await this.cmd('set', 'viewport', String(this.viewport[0]), String(this.viewport[1]))
    await delay(1000)
    if (this.surfaceConfig.onPrepare) {
      await this.surfaceConfig.onPrepare(this)
    }
    if (this.surfaceConfig.maskScript) {
      const ok = await this.cmd('eval', this.surfaceConfig.maskScript)
      if (ok !== 'true') throw Error(`${this.p.name} · isolation mask unavailable`)
    }
    await this.cmd('state', 'save', this.state)
  }

  async observe() {
    const currentUrl = new URL(await this.cmd('get', 'url'))
    const allowedOrigin = new URL(this.url).origin
    if (currentUrl.origin !== allowedOrigin) throw Error('Unexpected origin')
    if (this.surfaceConfig.verifyIsolation) {
      const ok = await this.cmd('eval', this.surfaceConfig.verifyIsolation)
      if (ok !== 'true') throw Error('Surface isolation lost')
    }
    const tree = await this.tree()
    const extra = this.surfaceConfig.fullSnapshot ? await this.cmd('snapshot') : ''
    if (this.surfaceConfig.parse) {
      return this.surfaceConfig.parse(this.p, tree, extra, this)
    }
    const parsed = parseAriaControls(tree, {
      allowlist: this.mode === 'guarded' ? this.surfaceConfig.allowlist : undefined,
      denylist: this.surfaceConfig.denylist
    })
    if (this.surfaceConfig.factPatterns?.length) {
      const more = extractTextFacts(extra || tree, { patterns: this.surfaceConfig.factPatterns })
      parsed.facts = [...new Set([...parsed.facts, ...more])]
    }
    return parsed
  }

  async snap(file) {
    await this.cmd('screenshot', file)
  }

  async begin(file) {
    await this.cmd('record', 'start', file, '--fps', String(this.surfaceConfig.fps || 10))
    this.recording = true
  }

  async end() {
    await this.cmd('record', 'stop')
    this.recording = false
  }
}
