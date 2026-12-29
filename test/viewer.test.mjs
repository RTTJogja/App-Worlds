import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { startViewer } from '../src/viewer/server.mjs'

test('viewer serves config, storage guard, runs list, and rejects cross-origin/invalid starts', async t => {
  const tmp = fs.mkdtempSync(join(os.tmpdir(), 'app-worlds-viewer-'))
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }))

  const config = {
    id: 'viewer-test',
    name: 'Viewer Test World',
    subtitle: 'Local test world',
    timezone: 'UTC',
    timezoneLabel: 'UTC',
    dataDir: tmp,
    starters: [{ id: 'u1', name: 'Claire', role: 'Buyer', surface: 'Web' }],
    organic: { roles: ['Buyer'], surface: 'Web' },
    isPrivateChoice: () => false
  }

  const { server, runner, url } = await startViewer(config, { port: 0 })
  t.after(() => {
    server.close()
    runner.close()
  })

  const html = await (await fetch(url)).text()
  assert(html.includes('id="storage"') && html.includes('id="subscription"'))

  const cfg = await (await fetch(url + '/config')).json()
  assert.equal(cfg.name, 'Viewer Test World')

  const runs = await (await fetch(url + '/runs')).json()
  assert.deepEqual(runs.runs, [])

  const storage = await (await fetch(url + '/storage?population=3&minutes=10')).json()
  assert.equal(storage.fits, true)

  // Reject missing custom header
  const forbidden = await fetch(url + '/start?population=1&minutes=5', {
    method: 'POST',
    headers: { Origin: url }
  })
  assert.equal(forbidden.status, 403)

  // Reject invalid subscription before spawning anything
  const badSub = await fetch(url + '/start?population=1&minutes=5&subscription=invalid', {
    method: 'POST',
    headers: { Origin: url, 'X-Worlds': 'start' }
  })
  assert.equal(badSub.status, 422)
})
