import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import createDemoPhysics from '../examples/demo-market/physics.mjs'
import { slotsOverlap, proposeAlternatives, hasConflict } from '../src/physics/schedule.mjs'

test('demo-market physics composes pipeline, ledger, inbox, and atomic stale-view checks', t => {
  const db = new DatabaseSync(':memory:')
  t.after(() => db.close())

  const physics = createDemoPhysics(db)
  const ops = { id: 'ops', name: 'Nadia', role: 'Ops' }
  const buyer = { id: 'buyer1', name: 'Claire', role: 'Buyer' }
  const provider = { id: 'provider1', name: 'Diego', role: 'Provider' }
  physics.register([ops, buyer, provider])

  let seq = 0
  const see = p => physics.view(p)
  const can = (p, fragment) => see(p).keys.some(k => k.includes(fragment))
  const act = (p, fragment, note = 'Checked all details and ready to proceed.') => {
    const view = see(p)
    const choice = view.keys.find(k => k.includes(fragment))
    assert(choice, `${p.name} expected "${fragment}" in ${view.keys.join(', ')}`)
    const res = physics.commit(p, choice, note, `t/${++seq}`, view)
    assert(res)
    return res
  }
  const readAll = p => {
    while (can(p, '· Read ')) act(p, '· Read ')
  }

  // Provider applies, completes 2 exercises, gets accepted, goes available
  const staleOpsView = see(ops)
  act(provider, 'Apply to become a provider', 'I have studio lighting experience.')
  assert(!JSON.stringify(see(buyer)).includes('lighting experience'))
  assert.equal(physics.commit(ops, see(ops).keys[0], '', 'dup', staleOpsView), null)

  readAll(ops)
  act(ops, 'Invite to exercises')
  readAll(provider)
  act(provider, 'Begin exercises')
  for (let i = 0; i < 2; i++) {
    act(provider, 'Submit response', 'I inspect gear and communicate early.')
    readAll(ops)
    act(ops, 'Pass this step')
    readAll(provider)
  }
  act(ops, 'Accept applicant')
  readAll(provider)
  act(provider, 'Mark available')

  // Buyer requests booking, pays simulated receipt, ops verifies & assigns
  act(buyer, 'Request Daylight Studio')
  readAll(ops)
  assert(!can(ops, 'Assign Diego'))
  act(buyer, 'Send simulated payment receipt')
  readAll(ops)
  act(ops, 'Verify simulated payment')
  readAll(buyer)
  act(ops, 'Assign Diego')
  readAll(provider)

  // Provider submits handover and buyer accepts
  act(provider, 'Submit handover report', 'All lights packed and keys locked.')
  readAll(buyer)
  assert(see(buyer).facts.some(f => f.includes('All lights packed')))
  act(buyer, 'Accept handover', 'Everything looked great.')
  assert.equal(physics.state().orders[0].state, 'closed')
})

test('schedule primitive detects overlaps, conflicts, and valid alternatives', () => {
  const a = { date: '2026-12-29', start: 600, end: 720 }
  const b = { date: '2026-12-29', start: 660, end: 780 }
  const c = { date: '2026-12-29', start: 720, end: 840 }
  assert.equal(slotsOverlap(a, b), true)
  assert.equal(slotsOverlap(a, c), false)

  const bookings = [{ ...a, client: 'u1', state: 'scheduled', team: ['p1'] }]
  assert.equal(hasConflict(bookings, 'p1', b, { isAssigned: (j, id) => j.team.includes(id) }), true)
  assert.equal(hasConflict(bookings, 'p2', b, { isAssigned: (j, id) => j.team.includes(id) }), false)

  const now = Date.parse('2026-12-27T10:00:00Z')
  const alts = proposeAlternatives(bookings, bookings[0], now)
  assert.equal(alts.length, 2)
  assert.equal(alts[0].start, 780)
  assert.equal(alts[1].date, '2026-12-30')
})
