import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createStorage } from '../src/core/storage.mjs'
import { loadProfile, buildContext, buildPrompt, validateDecision } from '../src/core/people.mjs'
import { createPopulation } from '../src/core/population.mjs'
import { coverage, report } from '../src/core/report.mjs'
import { captions } from '../src/core/captions.mjs'
import { createRunner } from '../src/core/runner.mjs'
import { providers, assign, parseResult, claudeLogin, agyQuota, validateSubscription } from '../src/providers/index.mjs'

const MB = 1e6
const GB = 1e9

test('storage budgets per-surface rates, reserve, and low-disk stops', () => {
  const starters = [
    { id: 'u1', name: 'A', role: 'User', surface: 'Web' },
    { id: 'u2', name: 'B', role: 'User', surface: 'Android' },
    { id: 'u3', name: 'C', role: 'Staff', surface: 'Dashboard' }
  ]
  const { storagePlan, checkCaptureSpace } = createStorage({ dataDir: os.tmpdir(), starters })
  assert.equal(storagePlan(1, 10, 100 * GB).estimated, 30 * MB)
  assert.equal(storagePlan(2, 10, 100 * GB).estimated - storagePlan(1, 10, 100 * GB).estimated, 130 * MB)
  assert.equal(storagePlan(3, 10, 100 * GB).estimated - storagePlan(2, 10, 100 * GB).estimated, 30 * MB)

  const plan = storagePlan(20, 180, 16 * GB)
  assert.equal(plan.required, 10.2 * GB)
  assert.equal(plan.fits, true)
  assert.equal(plan.maxMinutes, 180)

  const low = storagePlan(6, 180, storagePlan(6, 180, 10 * GB).required - 1)
  assert.equal(low.fits, false)
  assert.equal(low.maxMinutes, 179)
  assert.match(low.message, /Insufficient disk space/)

  for (const bad of [[0, 2], [1, 0], [1, 181], [1.1, 1], [NaN, 2], [Infinity, 2]]) {
    assert.throws(() => storagePlan(...bad, 100 * GB))
  }
  assert.throws(() => checkCaptureSpace(500 * MB - 1), /preserve/)
  checkCaptureSpace(500 * MB)
})

test('subscription routing is subscription-only and fails closed on manual selection', async () => {
  assert(!claudeLogin({ loggedIn: true, authMethod: 'api_key', apiProvider: 'firstParty', subscriptionType: 'max' }))
  assert(claudeLogin({ loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', subscriptionType: 'max' }))

  const quota = value => ({
    status: 'SUCCESS',
    command: { data: { groups: [{ name: 'Gemini Models', buckets: [{ window: 'weekly', remaining_fraction: value }] }] } }
  })
  assert.throws(() => agyQuota(quota(0)))
  assert.equal(agyQuota(quota(0.4))[0].usedPercent, 60)

  const check = async id => {
    if (id === 'agy') throw Error('quota exceeded')
    return { id }
  }
  await assert.rejects(providers('agy', check), /Antigravity is unavailable/)
  assert.deepEqual(await providers('auto', check), [{ id: 'codex' }, { id: 'claude' }])
  assert.equal(assign('agy', [{ id: 'claude' }, { id: 'codex' }]).id, 'codex')
  assert.throws(() => assign('codex', []))
  for (const bad of ['', 'openai', '__proto__', 'constructor']) {
    assert.throws(() => validateSubscription(bad), /Choose Auto/)
  }
})

test('decision parser and validator enforce visible controls, timing floors, and private recall', () => {
  const decision = {
    intent: 'Check my inbox',
    motive: 'I need a short break.',
    choice: 'Wait',
    seconds: 8,
    recall: 'someone-elses-id',
    followUp: '',
    message: ''
  }
  const obs = { actions: { Browse: '@e1' } }
  for (const [id, raw] of [
    ['codex', JSON.stringify(decision)],
    ['claude', JSON.stringify({ structured_output: decision, is_error: false })],
    ['agy', JSON.stringify({ event: 'result', result: { status: 'SUCCESS', structured_output: decision } })]
  ]) {
    const d = validateDecision(parseResult(id, raw), obs, [], { attention: 'off duty', recentChecks: 1 })
    assert.equal(d.recall, null)
    assert.equal(d.seconds, 600)
    assert.throws(() => validateDecision({ ...d, choice: 'Delete' }, obs, [], {}))
  }
  assert.throws(() => parseResult('agy', '{"event":"step_update"}'))
  assert.throws(() => parseResult('claude', '{"is_error":true}'))
})

test('SOUL.md profiles, circadian clock, organic population, and isolated SQLite memory', async t => {
  const tmp = fs.mkdtempSync(join(os.tmpdir(), 'app-worlds-core-'))
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }))

  const startersDir = join(tmp, 'pack')
  fs.mkdirSync(join(startersDir, 'people', 'claire'), { recursive: true })
  fs.writeFileSync(
    join(startersDir, 'people', 'claire', 'SOUL.md'),
    '# Claire\nI run a small ceramics shop and compare studio options carefully before committing to a booking.\n\n## What I notice\nClear pricing and cancellation policies matter most to me. When terms feel hidden, I pause instead of rushing.\n\n## How I sound\nDirect and warm.'
  )

  const starters = [
    { id: 'b1', name: 'Claire', role: 'Buyer', surface: 'Web', preference: 'codex', rise: 7, bed: 22, breaks: [9, 13, 19] }
  ]
  const soul = loadProfile(starters[0], { startersDir })
  assert.equal(soul.version.length, 12)

  const now = Date.parse('2026-12-27T23:10:00Z')
  assert.equal(buildContext(starters[0], [], now, { timezoneOffsetHours: 0, timezoneLabel: 'UTC' }).attention, 'off duty')
  const prompt = buildPrompt(
    starters[0],
    { actions: { Browse: '@e1' }, facts: ['Signed out'] },
    [{ id: 'r1/1', when: new Date(now).toISOString(), followUp: 'Check cancellation terms' }],
    { appName: 'Demo Market', startersDir, now }
  )
  assert(prompt.includes('Check cancellation terms') && prompt.includes(soul.text))
  assert(!prompt.includes('@e1'))

  const pop = createPopulation({
    dataDir: join(tmp, 'data'),
    starters,
    organic: { roles: ['Buyer', 'Provider'], surface: 'Web' },
    appName: 'Demo Market'
  })
  const many = pop.populationFor(12)
  assert.equal(new Set(many.map(p => p.id)).size, 12)
  assert.deepEqual(pop.populationFor(12), many)

  let generated = 0
  const soulPath = await pop.personalize(many[1], {}, async () => {
    generated++
    return {
      life: 'I organize community workshops and look for reliable rooms to host small groups.',
      tradeoffs: 'I value clear schedules over rock-bottom prices and avoid vague cancellation rules.',
      routine: 'I check messages in the morning and late afternoon when wrapping up studio prep.',
      voice: 'Could you confirm whether the room opens ten minutes early?'
    }
  })
  assert.equal(generated, 1)
  assert.equal(await pop.personalize(many[1], {}, async () => { generated++ }), soulPath)
  assert.equal(generated, 1)
  const loaded = loadProfile(many[1], { filePath: soulPath })
  assert(loaded.text.startsWith('# ' + many[1].name + '\n'))

  const runner = createRunner({
    id: 'test-world',
    name: 'Test World',
    dataDir: join(tmp, 'runner-data'),
    starters,
    startersDir,
    organic: { roles: ['Buyer'], surface: 'Web' },
    isPrivateChoice: () => false
  })
  t.after(() => runner.close())

  // Single-writer lock prevents concurrent runs
  const other = new DatabaseSync(join(runner.root, 'owner.sqlite'))
  other.exec('BEGIN IMMEDIATE')
  await assert.rejects(runner.start(1, 1), /locked/)
  other.close()

  // Recovery marks interrupted runs without replaying pending actions
  const brokenDir = join(runner.runs, '2026-12-27T10-00-00-000Z')
  fs.mkdirSync(brokenDir)
  fs.writeFileSync(join(brokenDir, 'manifest.json'), JSON.stringify({ state: 'Running', start: 100, end: 500, people: [{ name: 'Claire', tracks: [] }] }))
  fs.writeFileSync(join(brokenDir, 'events.jsonl'), '')
  fs.writeFileSync(join(brokenDir, 'relationships.jsonl'), '')
  runner.recover()
  assert.equal(runner.read(join(brokenDir, 'manifest.json')).state, 'Interrupted')

  await report(brokenDir, { worldName: 'Test World' })
  assert.match(fs.readFileSync(join(brokenDir, 'analysis.md'), 'utf8'), /uncovered tail/)
})

test('coverage and WebVTT captions compute exact verified intervals', () => {
  const tracks = [
    { start: 0, duration: 400, verified: true },
    { start: 300, duration: 250, verified: true },
    { start: 550, duration: 300, verified: false },
    { start: 800, duration: 800, verified: true }
  ]
  assert.equal(coverage(tracks, 100, 1100), 75)
  assert.equal(coverage([], 0, 0), 0)

  const vtt = captions(
    { people: [{ id: 'a', name: 'Claire' }, { id: 'b', name: 'Nadia' }], minutes: 1, start: 0, finished: 60000 },
    [
      { kind: 'decision', motive: 'Hidden', elapsed_ms: 100 },
      {
        actor: 'a',
        elapsed_ms: 59400,
        exchange: { actor: 'a', scope: 'B1', choice: 'Desk · Request booking · write', peer: 'b', message: { text: 'Is tomorrow open?' } }
      }
    ]
  )
  assert.match(vtt, /00:00:59\.400 --> 00:01:00\.000/)
  assert.match(vtt, /Claire → Nadia/)
  assert.match(vtt, /Is tomorrow open/)
  assert(!vtt.includes('Hidden'))
})
