import { readFileSync, statSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'

export function verifyRun(dataDir, id) {
  assert.match(id, /^\d{4}-[\dTZ-]+$/)
  const runsDir = join(dataDir, 'runs')
  const dir = join(runsDir, id)
  const lines = path => readFileSync(path, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)
  const events = lines(join(dir, 'events.jsonl'))
  const m = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
  assert(!['Running', 'Finalizing', 'Preparing'].includes(m.state))

  const memories = new Map()
  const notes = new Map()
  const seen = new Set()

  for (const entry of readdirSync(runsDir).filter(e => /^\d{4}-[\dTZ-]+$/.test(e) && e <= id).sort()) {
    for (const e of lines(join(runsDir, entry, 'events.jsonl'))) {
      const x = e.exchange
      if (!x) continue
      assert.equal(e.actor, x.actor)
      assert.equal(e.action, x.id)
      if (x.message) {
        assert.equal(x.message.from, e.actor)
        assert.equal(x.message.to, x.peer)
        assert.notEqual(x.peer, e.actor)
        assert.equal(x.message.source, x.id)
        notes.set(x.id, x.message)
      }
      if (x.read) {
        const original = notes.get(x.read.source)
        assert(original && !seen.has(x.read.source), 'Missing or duplicate message')
        assert.deepEqual(x.read, { ...original, read: true })
        assert.equal(original.to, e.actor)
        assert.equal(original.from, x.peer)
        seen.add(x.read.source)
      }
    }
    for (const memory of lines(join(runsDir, entry, 'memory-changes.jsonl'))) {
      memories.set(memory.id, memory)
    }
  }

  for (const [i, e] of events.entries()) {
    assert.equal(e.seq, i + 1)
    assert.equal(e.run, id)
    for (const key of e.memoryIds || []) {
      const mem = memories.get(key)
      assert.equal(mem?.person, e.actor, 'A memory from the wrong person entered the prompt')
      assert(Date.parse(mem.when) <= Date.parse(e.utc))
    }
    if (e.recall) {
      const mem = memories.get(e.recall)
      assert.equal(mem?.person, e.actor)
      assert(Date.parse(mem.when) <= Date.parse(e.utc))
    }
    if (e.kind === 'decision') assert(e.elapsed_ms >= 0 && e.elapsed_ms < m.minutes * 60000)
    if (e.track) assert(m.people.find(p => p.id === e.actor)?.tracks.some(t => t.file === e.track))
  }

  const contacts = lines(join(dir, 'relationships.jsonl'))
  for (const contact of contacts) {
    const memory = memories.get(contact.event)
    assert.equal(memory?.person, contact.person)
    assert.notEqual(contact.peer, contact.person)
    if (contact.type === 'desk read') {
      assert.equal(memory.exchange.read.source, contact.source)
      assert.equal(notes.get(contact.source).to, contact.person)
      assert.equal(notes.get(contact.source).from, contact.peer)
    }
  }

  for (const person of m.people.filter(p => p.initialStage)) {
    const mine = events.filter(e => e.actor === person.id)
    if (!person.prior && person.initialStage === 'guest') {
      const first = mine.find(e => e.kind === 'decision')
      if (first) assert(first.facts.includes('Signed out') && !first.recall, 'New person had inherited state')
    }
    for (const interval of person.privateIntervals || []) {
      assert(interval.start <= interval.end)
      for (const t of person.tracks) {
        assert(t.end <= interval.start || t.start >= interval.end, 'Recording crosses private authentication')
        assert(!t.stills?.some(s => s.at >= interval.start && s.at < interval.end))
      }
    }
  }

  const clips = m.people.flatMap(p => p.tracks)
  for (const t of clips) {
    assert(t.verified && t.duration > 0)
    assert(statSync(join(dir, t.file)).size > 0)
  }

  return {
    state: m.state,
    deskActions: events.filter(e => e.exchange).length,
    deskReads: contacts.filter(c => c.type === 'desk read').length,
    decisions: events.filter(e => e.kind === 'decision').length,
    observations: events.filter(e => e.kind === 'observation').length,
    blocked: events.filter(e => e.kind === 'blocked').length,
    citations: events.filter(e => e.recall).length,
    earlier: events.filter(e => e.recall && !e.recall.startsWith(id + '/')).length,
    verifiedClips: clips.length,
    coverage: m.people.map(p => [p.name, p.coverage])
  }
}
