import { join } from 'node:path'
import { readFileSync, writeFileSync, existsSync, statSync, renameSync } from 'node:fs'
import { run } from './runtime.mjs'
import { captions } from './captions.mjs'

function unionDuration(spans, start, end) {
  let through = start
  let total = 0
  for (const s of [...spans].sort((a, b) => a.start - b.start)) {
    const until = Math.min(end, s.end ?? Infinity, s.start + (s.duration || 0))
    total += Math.max(0, until - Math.max(s.start, through))
    through = Math.max(through, until)
  }
  return total
}

export function coverage(tracks, start, end) {
  if (!(end > start)) return 0
  return Math.floor((1000 * unionDuration(tracks.filter(t => t.verified), start, end)) / (end - start)) / 10
}

function where(p, time) {
  const track = p.tracks.find(
    t => t.verified && time >= t.start && time < Math.min(t.end ?? Infinity, t.start + t.duration)
  )
  if (!track) return 'gap'
  return `[${p.name}](${track.file}#t=${((time - track.start) / 1000).toFixed(2)})`
}

export async function report(dir, { worldName, captionLabel } = {}) {
  const path = join(dir, 'manifest.json')
  const m = JSON.parse(readFileSync(path, 'utf8'))
  if (['Running', 'Preparing'].includes(m.state)) throw Error('Run still active')
  const title = worldName || m.worldName || 'App Worlds'
  const list = name => {
    const file = join(dir, name + '.jsonl')
    if (!existsSync(file)) return []
    return readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)
  }
  const events = list('events')
  const contacts = list('relationships')
  const obs = events.filter(e => e.kind === 'observation')
  const reads = contacts.filter(c => c.type === 'message read')
  const roster = contacts.filter(c => c.type === 'roster observation')
  const elapsedSec = Math.max(0, Math.floor((Math.min(m.end || 0, m.finished || 0) - (m.start || 0)) / 1000))

  const notes = [
    `# ${title} · ${m.id}`,
    '',
    `${m.provider || 'Subscription sessions'} · ${m.scope || 'Live app run'}`,
    '',
    `${m.supervised ? 'Supervised capture of **' : 'Requested **'}${m.people.length} people for ${m.minutes} minutes**. ${elapsedSec} seconds elapsed including final capture.`,
    '',
    '## What happened',
    '',
    `${events.filter(e => e.kind === 'decision').length} model decisions. ${obs.length} observations. ${obs.filter(e => e.choice === 'Wait').length} waits. ${events.filter(e => e.kind === 'blocked').length} blocked actions.${m.summary ? ' ' + m.summary : ''}`,
    '',
    '## People',
    '',
    '| Person | Surface | Changes | Waits | Earlier memories cited | Video coverage |',
    '|---|---|---:|---:|---:|---:|'
  ]
  const index = [
    '# Recording index',
    '',
    '| Clip | Session | Platform | Role | Viewport | Duration | Check | Status | Items |',
    '|---|---|---|---|---|---:|---|---|---|'
  ]

  let bytes = 0
  for (const p of m.people) {
    const mine = obs.filter(e => e.actor === p.id)
    const earlier = events.filter(e => e.actor === p.id && e.recall && !e.recall.startsWith(m.id + '/'))
    p.coverage = coverage(p.tracks, m.start, m.end)
    notes.push(
      '| ' +
        [
          p.name,
          p.surface || 'Web',
          mine.filter(e => e.outcome === 'changed').length,
          mine.filter(e => e.choice === 'Wait').length,
          earlier.length,
          p.coverage + '%'
        ].join(' | ') +
        ' |'
    )
    for (const t of p.tracks) {
      const file = join(dir, t.file)
      if (!t.verified || !existsSync(file)) continue
      bytes += statSync(file).size
      const shot = t.file.replace('.mp4', '-sample.jpg')
      if (!existsSync(join(dir, shot))) {
        await run('ffmpeg', [
          '-nostdin',
          '-loglevel',
          'error',
          '-ss',
          String(t.duration / 2000),
          '-i',
          file,
          '-frames:v',
          '1',
          '-vf',
          'scale=320:-2',
          join(dir, shot)
        ])
      }
      const actions = mine.filter(e => e.track === t.file).map(e => e.choice)
      index.push(
        `| \`${t.file}\` | ${m.id} | ${p.surface || 'Web'} | ${p.role || 'User'} | native | ${(t.duration / 1000).toFixed(1)}s | decoded · [frame](${shot}) | verified | ${actions.join(', ') || 'Observation'} |`
      )
    }
  }

  if (m.desk) {
    writeFileSync(join(dir, 'desk.vtt'), captions(m, events, { label: captionLabel || `${title} simulation` }))
    m.captions = true
    notes.push(
      '',
      '## World physics & desk',
      '',
      'These are local simulation exchanges synchronized on the run clock alongside the real app recordings.',
      ''
    )
    for (const note of m.corrections || []) notes.push('**Review note** ' + note, '')
    for (const e of events.filter(e => e.exchange)) {
      const x = e.exchange
      const text = x.message?.text || x.read?.text || ''
      notes.push(
        `- ${e.utc.slice(11, 19)} · ${x.scope || 'Desk'} · ${x.actor} · ${x.choice}${text ? ' · ' + text.replace(/[^\p{L}\p{N} .,?!]/gu, '') : ''}`
      )
    }
  }

  if (m.people.some(p => p.initialStage)) {
    notes.push('', '## First visits and sign-in', '')
    for (const p of m.people) {
      const seconds = (p.privateIntervals || []).reduce((sum, i) => sum + (i.end - i.start) / 1000, 0)
      notes.push(
        `- ${p.name} · ${p.initialStage} → ${p.stage} · ${p.prior} prior memories · ${seconds.toFixed(1)}s private sign-in omitted`
      )
    }
  }

  if (m.people.some(p => p.soul)) {
    notes.push(
      '',
      '## Personal decisions',
      '',
      'Short explanations supplied at decision time. The manifest preserves the SOUL.md version used in this run.',
      ''
    )
    for (const p of m.people) {
      if (!p.soul) continue
      notes.push(`### ${p.name} · ${p.provider} · ${p.soul.version}`, '')
      for (const e of events.filter(e => e.actor === p.id && e.kind === 'decision' && e.motive)) {
        const clean = s => s.replace(/[^\p{L}\p{N} .,!?‘’“”'’–-]/gu, '')
        notes.push(
          `- ${e.utc.slice(11, 19)} · ${clean(e.choice)} · ${clean(e.intent)} ${clean(e.motive)}${e.followUp ? ' Later — ' + clean(e.followUp) : ''} · ${where(p, m.start + e.elapsed_ms)}`
        )
      }
      notes.push('')
    }
  }

  notes.push(
    '',
    '## Contact and memory',
    '',
    `${roster.length} roster observations, ${reads.length} in-app message reads, and ${contacts.filter(c => c.type === 'desk read').length} world-physics reads were recorded. Memory citations alone do not establish causation.`,
    ''
  )
  for (const e of events.filter(e => e.recall && !e.recall.startsWith(m.id + '/'))) {
    notes.push(`- ${e.actor} chose ${e.choice} citing ${e.recall}`)
  }

  notes.push(
    '',
    '## Capture and exceptions',
    '',
    `${Math.round(bytes / 104857.6) / 10} MiB of video. Coverage uses the union of decoded clip intervals inside the requested window. Static mobile screens can pause encoding before a segment ends. Still previews do not count toward coverage.`,
    ''
  )
  for (const p of m.people) {
    let at = m.start
    for (const t of p.tracks.filter(t => t.verified)) {
      if (t.start - at > 100) {
        notes.push(`- ${p.name} gap ${new Date(at).toISOString()} · ${((t.start - at) / 1000).toFixed(1)}s`)
      }
      at = Math.max(at, Math.min(t.end ?? Infinity, t.start + t.duration))
    }
    if ((m.end || 0) - at > 100) {
      notes.push(`- ${p.name} uncovered tail ${((m.end - at) / 1000).toFixed(1)}s`)
    }
  }
  for (const e of events.filter(
    e => e.kind === 'decision' && !events.some(y => y.action === m.id + '/' + e.seq && y.kind === 'observation')
  )) {
    notes.push(`- Unconfirmed ${e.actor} · ${e.choice} at ${e.utc}`)
  }
  if (m.error) notes.push('- ' + m.error)

  notes.push('', '## Timeline', '', 'Each link opens the same wall-clock instant on that person’s track. All times are UTC.', '')
  for (const e of obs) {
    notes.push(
      `- ${e.utc.slice(11, 19)} · ${e.actor} · ${e.choice} → ${e.outcome}${e.facts?.length ? ' · ' + e.facts.join(' · ') : ''} · ${m.people.map(p => where(p, m.start + e.elapsed_ms)).join(' · ')}`
    )
  }

  m.index = true
  m.videoBytes = bytes
  if (m.state === 'Complete' && m.people.some(p => p.coverage < 98)) m.state = 'Partial'
  writeFileSync(join(dir, 'video-index.md'), index.join('\n') + '\n')
  writeFileSync(join(dir, 'analysis.md'), notes.join('\n') + '\n')
  writeFileSync(path + '.part', JSON.stringify(m, null, 2))
  renameSync(path + '.part', path)
  return m
}
