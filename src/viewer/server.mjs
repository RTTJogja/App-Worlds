import http from 'node:http'
import fs from 'node:fs'
import { join } from 'node:path'
import { createRunner } from '../core/runner.mjs'

const viewerDir = import.meta.dirname

function media(req, res, path) {
  const n = fs.statSync(path).size
  const range = req.headers.range
  let start = 0
  let end = n - 1
  if (range) {
    const match = /^bytes=(\d+)-(\d*)$/.exec(range)
    if (!match || +match[1] >= n || (match[2] && +match[2] < +match[1])) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + n })
      return res.end()
    }
    start = +match[1]
    end = match[2] ? Math.min(n - 1, +match[2]) : n - 1
    res.setHeader('Content-Range', `bytes ${start}-${end}/${n}`)
  }
  res.writeHead(range ? 206 : 200, {
    'Content-Type': 'video/mp4',
    'Content-Length': end - start + 1,
    'Accept-Ranges': 'bytes'
  })
  const file = fs.createReadStream(path, { start, end })
  res.on('close', () => file.destroy())
  file.on('error', () => res.destroy()).pipe(res)
}

export function createViewerServer(config, { runner: suppliedRunner } = {}) {
  const runner = suppliedRunner || createRunner(config)
  const port = config.port ?? 4174
  const runs = runner.runs
  const ids = () =>
    fs
      .readdirSync(runs)
      .filter(v => /^\d{4}-[\dTZ-]+$/.test(v) && fs.existsSync(join(runs, v, 'manifest.json')))
      .sort()
      .reverse()
  const manifest = id => runner.read(join(runs, id, 'manifest.json'))
  const busy = m => ['Preparing', 'Running', 'Finalizing'].includes(m.state)

  function ensureRecovery() {
    for (const id of ids()) {
      const m = manifest(id)
      if (!busy(m)) continue
      if (m.pid) {
        try {
          process.kill(m.pid, 0)
          return
        } catch {}
      }
      if (!m.pid && Date.now() - fs.statSync(join(runs, id, 'manifest.json')).mtimeMs < 120000) return
    }
    runner.recover()
  }

  // Review only. No archive event is passed to an actor by this endpoint.
  const earlier = new Map()
  function deskHistory(m) {
    if (!m.desk) return []
    const present = new Set(m.people.map(p => p.id))
    const history = []
    for (const id of ids().reverse()) {
      if (id >= m.id) break
      if (!earlier.has(id)) {
        const file = join(runs, id, 'events.jsonl')
        if (!fs.existsSync(file)) continue
        const people = manifest(id).people
        const names = Object.fromEntries(people.map(p => [p.id, p.name]))
        earlier.set(
          id,
          fs
            .readFileSync(file, 'utf8')
            .split('\n')
            .filter(Boolean)
            .map(JSON.parse)
            .filter(e => e.exchange?.scope)
            .map(e => ({ ...e, actorName: names[e.actor], peerName: names[e.exchange.peer] }))
        )
      }
      for (const e of earlier.get(id)) {
        if (present.has(e.actor) || present.has(e.exchange.peer)) history.push(e)
      }
    }
    return history
  }

  const publicConfig = () => ({
    id: config.id,
    name: config.name,
    subtitle: config.subtitle,
    timezone: config.timezone || 'UTC',
    timezoneLabel: config.timezoneLabel || config.timezone || 'UTC',
    defaultPopulation: config.defaultPopulation || Math.min(3, Math.max(1, config.starters?.length || 3)),
    defaultMinutes: config.defaultMinutes || 10,
    deskTitle: config.deskTitle || 'World desk',
    deskSubtitle: config.deskSubtitle || 'Local simulation · messages, reviews, scheduling and state',
    usesMobile: (config.starters || []).some(p => ['Android', 'iOS', 'Mobile'].includes(p.surface))
  })

  const server = http.createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'"
    )
    const json = (v, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(v))
    }
    const host = req.headers.host
    const origin = 'http://' + host
    const actualPort = server.address()?.port || port
    if (
      !['localhost:' + actualPort, '127.0.0.1:' + actualPort].includes(host) ||
      (req.headers.origin && req.headers.origin !== origin) ||
      req.headers['sec-fetch-site'] === 'cross-site'
    ) {
      return json({}, 403)
    }

    try {
      const u = new URL(req.url, origin)
      const path = u.pathname

      if (req.method === 'POST') {
        if (path !== '/start' || req.headers.origin !== origin || req.headers['x-worlds'] !== 'start') {
          return json({}, 403)
        }
        ensureRecovery()
        if (runner.live || ids().some(i => busy(manifest(i)))) {
          return json({ error: 'Another run is active' }, 409)
        }
        const n = Number(u.searchParams.get('population'))
        const m = Number(u.searchParams.get('minutes'))
        const subscription = u.searchParams.get('subscription') ?? 'auto'
        try {
          runner.validate(n, m, subscription)
        } catch (e) {
          return json({ error: e.message }, 422)
        }
        runner.start(n, m, subscription).catch(() => console.error('Run failed. Inspect the local manifest.'))
        return json({ id: runner.live?.id }, 202)
      }

      if (!['HEAD', 'GET'].includes(req.method)) return json({}, 405)

      if (path === '/' || path === '/viewer.js') {
        res.writeHead(200, {
          'Content-Type': path === '/' ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8'
        })
        return res.end(fs.readFileSync(join(viewerDir, path === '/' ? 'live.html' : 'viewer.js')))
      }

      if (path === '/config') {
        return json(publicConfig())
      }

      if (path === '/storage') {
        try {
          return json(runner.storage.storagePlan(Number(u.searchParams.get('population')), Number(u.searchParams.get('minutes'))))
        } catch (e) {
          return json({ error: e.message }, 422)
        }
      }

      if (path === '/runs') {
        const deviceReady = config.deviceCheck ? config.deviceCheck(runner.root) : true
        return json({
          runs: ids().map(id => {
            const m = manifest(id)
            for (const p of m.people) for (const t of p.tracks) delete t.stills
            return m
          }),
          android: deviceReady,
          deviceReady,
          world: publicConfig()
        })
      }

      const [, folder, id, ...rest] = path.split('/')
      if (folder !== 'run' || !ids().includes(id)) return json({}, 404)
      const file = rest.join('/')
      const target = join(runs, id, file)
      const m = manifest(id)

      if (file === 'data') {
        const lines = f => {
          const p = join(runs, id, f + '.jsonl')
          if (!fs.existsSync(p)) return []
          return fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).map(s => JSON.parse(s))
        }
        return json({
          m,
          earlierDesk: deskHistory(m),
          events: lines('events'),
          memories: lines('memory-changes'),
          contacts: lines('relationships'),
          prior: busy(m) ? Object.fromEntries(m.people.map(p => [p.id, runner.recall(p.id)])) : null
        })
      }

      if (m.people.some(p => p.tracks.some(t => t.verified && t.file === file))) {
        return media(req, res, target)
      }

      if (
        m.people.some(
          p => (p.id + '.png' === file && p.frame) || p.tracks.some(t => t.stills?.some(s => s.file === file))
        ) &&
        fs.existsSync(target)
      ) {
        res.writeHead(200, { 'Content-Type': 'image/png' })
        return res.end(fs.readFileSync(target))
      }

      if (
        ['manifest.json', 'desk.vtt', 'video-index.md', 'events.jsonl', 'memory-changes.jsonl', 'relationships.jsonl', 'analysis.md'].includes(file) &&
        fs.existsSync(target)
      ) {
        res.writeHead(200, {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': 'attachment; filename="' + id + '-' + file + '"'
        })
        return res.end(fs.readFileSync(target))
      }

      json({}, 404)
    } catch {
      json({ error: 'Archive unavailable' }, 500)
    }
  })

  return { server, runner, ensureRecovery }
}

export function startViewer(config, opts = {}) {
  const { server, runner, ensureRecovery } = createViewerServer(config, opts)
  const port = opts.port ?? config.port ?? 4174
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => {
      ensureRecovery()
      const url = `http://127.0.0.1:${server.address().port}`
      console.log(`${config.name || 'App Worlds'} · ${url}`)
      resolve({ server, runner, url })
    })
  })
}
