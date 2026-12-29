import fs from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { ensureRuntime, delay, run } from './runtime.mjs'
import { createStorage } from './storage.mjs'
import { loadProfile, decide } from './people.mjs'
import { createPopulation } from './population.mjs'
import { coverage, report } from './report.mjs'
import { checkSubscription, assign, names, validateSubscription } from '../providers/index.mjs'
import { createSurfaceDriver } from '../surfaces/index.mjs'

export const readJson = file => JSON.parse(fs.readFileSync(file, 'utf8'))
const saveJson = (file, data) => {
  fs.writeFileSync(file + '.part', JSON.stringify(data, null, 2))
  fs.renameSync(file + '.part', file)
}
const appendJsonl = (file, data) => fs.appendFileSync(file, JSON.stringify(data) + '\n')

export async function inspectVideo(file) {
  const dur = Number(await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]))
  if (!Number.isFinite(dur) || dur <= 0) throw Error('Invalid video duration')
  await run('ffmpeg', ['-nostdin', '-v', 'error', '-xerror', '-i', file, '-vf', 'fps=1/10,scale=120:-2', '-f', 'null', '-'], '', 120000)
  return Math.round(dur * 1000)
}

export function createRunner(config) {
  const { root, work } = ensureRuntime(config.dataDir)
  const runsDir = join(root, 'runs')
  fs.mkdirSync(runsDir, { recursive: true })

  const db = new DatabaseSync(join(root, 'people.sqlite'))
  db.exec('PRAGMA busy_timeout=3000')
  db.exec(`CREATE TABLE IF NOT EXISTS memory(id TEXT PRIMARY KEY, person TEXT, record TEXT);
CREATE TABLE IF NOT EXISTS pending(id TEXT PRIMARY KEY, person TEXT, action TEXT);
CREATE TABLE IF NOT EXISTS contact(person TEXT, peer TEXT, last_event TEXT, PRIMARY KEY(person, peer))`)

  const physics =
    typeof config.physics === 'function'
      ? config.physics(db, config)
      : config.physics && typeof config.physics.view === 'function'
        ? config.physics
        : null

  const storage = createStorage({
    dataDir: root,
    starters: config.starters || [],
    defaultSurface: config.organic?.surface || 'Web',
    ...(config.storage || {})
  })

  const pop = createPopulation({
    dataDir: root,
    starters: config.starters || [],
    organic: config.organic || {},
    appName: config.appName,
    timezoneLabel: config.timezoneLabel,
    workDir: work
  })

  function recall(person) {
    return db
      .prepare('SELECT record FROM memory WHERE person=? ORDER BY rowid DESC LIMIT 8')
      .all(person)
      .map(x => JSON.parse(x.record))
  }

  function history(person, obs, recent) {
    const ids = new Set(recent.slice(0, 5).map(x => x.id))
    const older = db.prepare('SELECT record FROM memory WHERE person=? ORDER BY rowid DESC LIMIT 80').all(person)
    const choices = new Set(Object.keys(obs.actions || {}))
    const relevant = older
      .map(x => JSON.parse(x.record))
      .filter(x => !ids.has(x.id) && (choices.has(x.choice) || (x.facts || []).some(f => (obs.facts || []).includes(f))))
    const contact = db
      .prepare(
        'SELECT record FROM contact JOIN memory ON last_event=memory.id AND contact.person=memory.person WHERE contact.person=? AND peer!=contact.person AND contact.person!=? ORDER BY memory.rowid DESC LIMIT 1'
      )
      .get(person, person.endsWith('staff') ? person : 'staff')
    const result = recent.slice(0, 5)
    if (contact) {
      const sighting = JSON.parse(contact.record)
      if (!ids.has(sighting.id)) {
        result.push(sighting)
        ids.add(sighting.id)
      }
    }
    for (const m of [...relevant, ...recent.slice(5)]) {
      if (result.length === 8) break
      if (!ids.has(m.id)) {
        ids.add(m.id)
        result.push(m)
      }
    }
    return result
  }

  function validate(n, m, subscription = 'auto') {
    validateSubscription(subscription)
    const plan = storage.storagePlan(n, m)
    if (!plan.fits) throw Error(plan.message)
  }

  function recover() {
    for (const id of fs.readdirSync(runsDir)) {
      const path = join(runsDir, id, 'manifest.json')
      if (!fs.existsSync(path)) continue
      const m = readJson(path)
      if (['Preparing', 'Running', 'Finalizing'].includes(m.state)) {
        if (m.pid) {
          try {
            process.kill(m.pid, 0)
            continue
          } catch {}
        }
        m.finished = Date.now()
        m.state = 'Interrupted'
        m.error = 'Worker stopped. Pending decisions will not be replayed.'
        saveJson(path, m)
      }
    }
  }

  let live = null

  async function start(n, minutes, subscription = 'auto') {
    if (live) throw Error('Run already active')
    const lease = new DatabaseSync(join(root, 'owner.sqlite'))
    try {
      lease.exec('BEGIN IMMEDIATE')
      return await execute(n, minutes, subscription)
    } finally {
      lease.close()
      live = null
    }
  }

  async function execute(n, minutes, subscription) {
    if (live) throw Error('A population is already active')
    validate(n, minutes, subscription)
    const id = new Date().toISOString().replace(/[:.]/g, '-')
    const dir = join(runsDir, id)
    fs.mkdirSync(dir)

    const rawPop = pop.populationFor(n)
    const population = config.transformRoster ? config.transformRoster(rawPop) : rawPop
    if (physics?.register) physics.register(population)

    const people = population.map(person => {
      const st = config.stageOf ? config.stageOf(person) : 'member'
      return {
        id: person.id,
        name: person.name,
        role: person.role,
        surface: person.surface || 'Web',
        tracks: [],
        status: 'Waiting',
        prior: recall(person.id).length,
        initialStage: config.stageOf ? st : undefined,
        stage: st
      }
    })

    const scopeText = typeof config.scope === 'function' ? config.scope() : config.scope
    const m = (live = {
      id,
      worldId: config.id,
      worldName: config.name,
      pid: process.pid,
      minutes,
      people,
      subscription,
      state: 'Preparing',
      start: null,
      end: null,
      provider: names[subscription] || 'Checking subscriptions',
      desk: !!physics,
      scope: scopeText,
      created: Date.now()
    })
    const path = join(dir, 'manifest.json')
    const flush = () => saveJson(path, m)
    flush()

    for (const file of ['events', 'relationships', 'memory-changes']) {
      fs.writeFileSync(join(dir, file + '.jsonl'), '')
    }

    let seq = 0
    const drivers = []
    let failing = false
    const events = []

    const log = (p, kind, data = {}) => {
      const t = Date.now()
      const track = p.tracks.at(-1)
      const e = {
        run: id,
        seq: ++seq,
        utc: new Date(t).toISOString(),
        elapsed_ms: m.start ? t - m.start : null,
        actor: p.id,
        surface: p.surface,
        kind,
        track: track?.recording ? track.file : undefined,
        offset_ms: track?.recording ? t - track.start : null,
        ...data
      }
      appendJsonl(join(dir, 'events.jsonl'), e)
      events.push(e)
      return id + '/' + e.seq
    }

    const fail = err => {
      failing = true
      const publicMessage = err instanceof SyntaxError ? 'Malformed driver or model response' : err.message
      m.error ??= publicMessage
      flush()
    }
    const valid = () => !failing && Date.now() < m.end
    const set = (p, status) => {
      p.status = status
      flush()
    }

    async function begin(d, p) {
      const folder = join(dir, 'tracks', p.id)
      fs.mkdirSync(folder, { recursive: true })
      const file = 'tracks/' + p.id + '/' + String(p.tracks.length + 1).padStart(4, '0') + '.mp4'
      const startTs = Date.now()
      await d.begin(join(dir, file))
      p.tracks.push({ file, start: Math.round((Date.now() + startTs) / 2), recording: true })
      flush()
    }

    async function finish(d, p) {
      const track = p.tracks.at(-1)
      if (!track?.recording) return
      track.end = Date.now()
      await d.end()
      track.recording = false
      track.duration = await inspectVideo(join(dir, track.file))
      track.verified = true
      track.tail_ms = Math.max(0, track.end - track.start - track.duration)
      saveJson(join(dir, 'tracks', p.id, 'index.json'), p.tracks)
      flush()
    }

    async function observe(d, p) {
      const obs = await d.observe()
      if (!physics || (d.stage && d.stage !== 'member')) return obs
      const view = physics.view(p)
      obs.desk = view
      obs.facts.push(...view.facts)
      for (const key of view.keys) obs.actions[key] = 'desk'
      return obs
    }

    function maybeSyncQuote(d, p, obs) {
      if (!physics?.onObserve) return false
      return physics.onObserve({ driver: d, person: p, obs, log })
    }

    async function capture(d, p) {
      if (d.recording === false) throw Error('No capture during private sign-in')
      const obs = await observe(d, p)
      if (maybeSyncQuote(d, p, obs)) return capture(d, p)
      const file = join(dir, p.id + '.png')
      await d.snap(file + '.new.png')
      fs.renameSync(file + '.new.png', file)
      p.frame = Date.now()
      if (d.native && p.tracks.length) {
        const tr = p.tracks.at(-1)
        const still = 'tracks/' + p.id + '/' + p.frame + '.png'
        fs.linkSync(file, join(dir, still))
        ;(tr.stills ??= []).push({ file: still, at: p.frame })
      }
      flush()
      return obs
    }

    async function monitor(d, p) {
      while (valid() && !p.paused) {
        if (!p.busy) {
          storage.checkCaptureSpace()
          p.sampling = true
          try {
            const sample = await capture(d, p)
            if (p.resting && p.lastScreen !== JSON.stringify([Object.keys(sample.actions), sample.facts])) {
              p.wake = true
              p.resting = false
              log(p, 'screen changed')
            }
          } finally {
            p.sampling = false
          }
        }
        await delay(2200)
      }
    }

    let authQueue = Promise.resolve()
    async function authenticate(d, p, choice) {
      const task = authQueue.then(async () => {
        if (!valid() || m.end - Date.now() < 12000) return false
        set(p, 'Private sign-in')
        await finish(d, p)
        const pause = Date.now()
        log(p, 'privacy pause')
        try {
          if (!valid()) return false
          await d.authenticate(choice, valid)
          p.stage = d.stage
          const authenticated = await d.observe()
          log(p, 'account verified', { stage: p.stage })
          if (!valid()) maybeSyncQuote(d, p, authenticated)
          return true
        } catch (err) {
          if (d.stage !== 'verifying' || d.recording !== false) throw err
          p.paused = true
          set(p, 'Private sign-in needs review')
          log(p, 'verification paused', { stage: d.stage })
          return false
        } finally {
          p.stage = d.stage
          ;(p.privateIntervals ??= []).push({ start: pause, end: Date.now() })
          if (valid() && d.stage === 'member') await begin(d, p)
          flush()
        }
      })
      authQueue = task.catch(() => {})
      return task
    }

    async function actor(d, p) {
      let next = 0
      let repeat = 0
      let previous = ''
      let stuck = false
      while (valid()) {
        const track = p.tracks.at(-1)
        if (p.wake) {
          p.wake = false
          next = 0
          stuck = false
          repeat = 0
        }
        const rotate = Date.now() - track.start > 125000 && m.end - Date.now() > 10000
        if (!rotate && (stuck || Date.now() < next || m.end - Date.now() < 6000)) {
          await delay(400)
          continue
        }
        p.busy = true
        while (p.sampling) await delay(80)
        try {
          if (rotate) {
            set(p, 'Rotating clip')
            await finish(d, p)
            if (valid()) {
              await d.observe()
              await begin(d, p)
              log(p, 'resumed')
              set(p, stuck ? 'No progress · paused' : 'Waiting for next check')
            }
            continue
          }
          p.resting = false
          const obs = await capture(d, p)
          const mem = history(p.id, obs, recall(p.id))
          log(p, 'recall', { memoryIds: mem.map(x => x.id) })
          set(p, 'Choosing')
          p.busy = false
          const remaining = Math.min(60000, m.end - Date.now() - 1500)
          if (remaining < 2000) {
            next = m.end
            continue
          }
          let decision
          try {
            decision = await decide(
              d.p,
              obs,
              mem,
              {
                appName: config.appName,
                timezoneOffsetHours: config.timezoneOffsetHours,
                timezoneLabel: config.timezoneLabel,
                startersDir: config.startersDir,
                worldRules: config.worldRules,
                roleGuidance: config.roleGuidance,
                guestGuidance: config.guestGuidance,
                circumstanceFor: config.circumstanceFor,
                memberNotice: config.memberNotice,
                physicsGuidance: config.physicsGuidance,
                promptFor: config.promptFor,
                workDir: work
              },
              remaining
            )
          } catch (e) {
            if (m.end - Date.now() < 4500 && e.message.includes('timeout')) {
              log(p, 'deadline')
              next = m.end
              continue
            }
            throw e
          }
          p.busy = true
          while (p.sampling) await delay(80)
          if (!valid()) return
          const { choice, message, seconds, recall: used, provider, intent, motive, followUp, attention } = decision
          const current = await observe(d, p)
          if (!valid()) return
          if (!track.recording || p.frame < Date.now() - 12000) throw Error('Recorder or preview unavailable')
          const changed =
            JSON.stringify([Object.keys(obs.actions), obs.facts]) !==
            JSON.stringify([Object.keys(current.actions), current.facts])
          const sameChoice = config.samePhysicsChoice || physics?.sameChoice || (() => false)
          if (
            (changed && !sameChoice(choice, obs.desk, current.desk)) ||
            (choice !== 'Wait' && !Object.hasOwn(current.actions, choice))
          ) {
            log(p, 'stale', { choice })
            next = Date.now() + 5000
            continue
          }
          const perspective = { provider, intent, motive, followUp, attention, soul: p.soul.version }
          const action = log(p, 'decision', {
            ...perspective,
            choice,
            recall: used,
            seconds,
            visible: Object.keys(obs.actions),
            facts: obs.facts
          })
          let exchange
          if (choice !== 'Wait') {
            db.prepare('INSERT INTO pending VALUES (?,?,?)').run(action, p.id, choice)
            if (!valid()) return
            try {
              if (current.actions[choice] === 'desk' && physics) {
                exchange = physics.commit(p, choice, message, action, current.desk)
                if (!exchange) {
                  log(p, 'stale', { choice, action })
                  db.prepare('DELETE FROM pending WHERE id=?').run(action)
                  next = 0
                  continue
                }
                log(p, 'desk', { action, exchange })
              } else if (config.isPrivateChoice(choice)) {
                const completed = await authenticate(d, p, choice)
                if (p.paused) return
                if (!completed || !valid()) {
                  log(p, completed ? 'verified after deadline' : 'deferred', { action, choice })
                  db.prepare('DELETE FROM pending WHERE id=?').run(action)
                  next = m.end
                  continue
                }
              } else {
                await d.navigate(choice, current.actions[choice])
              }
            } catch (err) {
              if (config.isPrivateChoice(choice) || d.native || !err.message.includes('target unavailable')) throw err
              log(p, 'blocked', { action, choice, reason: 'Control unavailable at tap time' })
              db.prepare('DELETE FROM pending WHERE id=?').run(action)
              if (config.onBlocked) {
                await config.onBlocked({ driver: d, person: p, choice, valid, capture, log })
              } else {
                if (valid() && /^Back/i.test(choice)) await d.cmd('press', 'Escape').catch(() => {})
                await delay(700)
                await capture(d, p)
              }
              next = Date.now() + 8000
              set(p, 'Blocked · screen rechecked')
              continue
            }
          }
          const after = await capture(d, p)
          const screen = Object.keys(after.actions)
          const outcome =
            choice === 'Wait'
              ? 'waited'
              : JSON.stringify([Object.keys(current.actions), current.facts]) === JSON.stringify([screen, after.facts])
                ? 'unchanged'
                : 'changed'
          const eid = log(p, 'observation', { action, choice, outcome, screen, facts: after.facts })
          db.prepare('DELETE FROM pending WHERE id=?').run(action)
          const memory = {
            ...perspective,
            ...(exchange ? { exchange } : {}),
            id: eid,
            when: new Date().toISOString(),
            choice,
            outcome,
            screen,
            facts: after.facts
          }
          db.prepare('INSERT INTO memory VALUES (?,?,?)').run(eid, p.id, JSON.stringify(memory))
          appendJsonl(join(dir, 'memory-changes.jsonl'), { person: p.id, ...memory })
          if (exchange?.peer) {
            const peer = exchange.peer
            const prior = db.prepare('SELECT last_event FROM contact WHERE person=? AND peer=?').get(p.id, peer)
            db.prepare('INSERT OR REPLACE INTO contact VALUES (?,?,?)').run(p.id, peer, eid)
            appendJsonl(join(dir, 'relationships.jsonl'), {
              person: p.id,
              peer,
              type: exchange.read ? 'desk read' : exchange.message ? 'desk sent' : 'desk update',
              event: eid,
              source: exchange.read?.source,
              prior: prior?.last_event
            })
          }
          if (config.onObservation) {
            config.onObservation({
              person: p,
              after,
              eid,
              recordContact(peer, type) {
                const prior = db.prepare('SELECT last_event FROM contact WHERE person=? AND peer=?').get(p.id, peer)
                db.prepare('INSERT OR REPLACE INTO contact VALUES (?,?,?)').run(p.id, peer, eid)
                appendJsonl(join(dir, 'relationships.jsonl'), { person: p.id, peer, type, event: eid, prior: prior?.last_event })
              }
            })
          }
          repeat = previous === choice && outcome === 'unchanged' ? repeat + 1 : 0
          previous = choice
          stuck = repeat >= 2
          p.lastScreen = JSON.stringify([screen, after.facts])
          p.resting = true
          next = Date.now() + seconds * 1000
          p.next = Math.min(next, m.end)
          set(p, stuck ? 'No progress · paused' : choice + ' · ' + outcome)
        } finally {
          p.busy = false
        }
      }
    }

    try {
      m.subscriptions = await checkSubscription(subscription, undefined, work)
      for (const [i, p] of people.entries()) {
        const identity = population[i]
        const provider = assign(identity.preference || 'codex', m.subscriptions)
        p.provider = provider.id
        p.preferred = identity.preference || 'codex'
        if (identity.circumstance) set(p, 'Preparing personal profile')
        const generatedPath = await pop.personalize(identity, provider)
        p.soul = loadProfile(identity, { startersDir: config.startersDir, filePath: generatedPath })
      }
      m.provider = [...new Set(people.map(p => names[p.provider]))].join(' · ')
      flush()

      for (const [i, p] of people.entries()) {
        storage.checkCaptureSpace()
        const actorInfo = { ...population[i], soul: p.soul, provider: m.subscriptions.find(x => x.id === p.provider) }
        const d = config.createDriver
          ? config.createDriver(actorInfo, { root, config })
          : createSurfaceDriver(actorInfo, { root, config })
        drivers.push(d)
        if (p.stage === 'verifying') {
          p.paused = true
          set(p, 'Private sign-in needs review')
          continue
        }
        set(p, p.stage === 'guest' ? 'Opening first visit' : 'Opening session')
        await d.prepare()
        const o = await observe(d, p)
        if (!Object.keys(o.actions).length && !o.desk) throw Error(p.name + ' has no verified controls')
        set(p, 'Ready')
      }

      if (failing) throw Error('Preparation cancelled')
      const active = drivers.map((d, i) => [d, people[i]]).filter(([, p]) => !p.paused)
      if (!active.length) throw Error('All requested people need private sign-in review')
      storage.checkCaptureSpace()
      const init = await Promise.allSettled(
        active.map(async ([d, p]) => {
          await begin(d, p)
          await capture(d, p)
        })
      )
      for (const r of init) if (r.status === 'rejected') throw r.reason
      m.start = Date.now()
      m.end = m.start + minutes * 60000
      m.state = 'Running'
      flush()
      await Promise.all(active.flatMap(([d, p]) => [monitor(d, p).catch(fail), actor(d, p).catch(fail)]))
    } catch (err) {
      fail(err)
    } finally {
      m.state = 'Finalizing'
      flush()
      await Promise.all(drivers.map((d, i) => finish(d, people[i]).catch(fail)))
      await Promise.all(drivers.filter(d => !d.native && d.stage !== 'verifying').map(d => d.cmd?.('close').catch(() => {})))
      m.finished = Date.now()
      for (const p of people) {
        p.coverage = coverage(p.tracks, m.start, m.end)
        if (!p.paused) p.status = p.tracks.length && p.tracks.every(t => t.verified) ? 'Recorded' : 'Incomplete'
      }
      m.state = failing
        ? 'Stopped'
        : people.some(p => p.paused || p.coverage < 98 || !events.some(e => e.actor === p.id && e.kind === 'observation'))
          ? 'Partial'
          : 'Complete'
      flush()
      try {
        await report(dir, { worldName: config.name })
      } catch {
        m.error ??= 'Could not finish evidence report'
        m.state = 'Stopped'
        flush()
      }
    }
    return m
  }

  return {
    root,
    work,
    runs: runsDir,
    db,
    physics,
    storage,
    population: pop,
    get live() {
      return live
    },
    read: readJson,
    recall,
    history,
    validate,
    inspect: inspectVideo,
    recover,
    start,
    close() {
      db.close()
    }
  }
}
