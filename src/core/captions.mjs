// Portable WebVTT subtitle track for world-physics / desk exchanges on the common wall clock.
// Real app recordings stay unmodified and privacy pauses remain gaps.
const time = ms => {
  const s = Math.floor(ms / 1000)
  return (
    [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60]
      .map(n => String(n).padStart(2, '0'))
      .join(':') +
    '.' +
    String(ms % 1000).padStart(3, '0')
  )
}

export function captions(m, events, { prefix = 'Desk · ', label = 'World simulation' } = {}) {
  const names = Object.fromEntries(m.people.map(p => [p.id, p.name]))
  const clean = value =>
    String(value).replace(/[\r\n]/g, ' ').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const end = Math.min(m.minutes * 60000, (m.finished || m.end || m.start) - m.start)
  const lines = ['WEBVTT', '']
  for (const e of events) {
    if (!e.exchange || e.elapsed_ms >= end) continue
    const x = e.exchange
    const peer = x.peer ? (x.read ? ' read from ' : ' → ') + (names[x.peer] || x.peer) : ''
    const text = x.message?.text || x.read?.text
    const choice = x.choice.startsWith(prefix) ? x.choice.slice(prefix.length) : x.choice
    lines.push(
      `${time(e.elapsed_ms)} --> ${time(Math.min(end, e.elapsed_ms + 7000))}`,
      clean(`${label} · ${x.scope || 'Desk'} · ${names[x.actor] || x.actor}${peer}`),
      clean(choice.replace(/ · write$/, ''))
    )
    if (text) lines.push(clean(text))
    lines.push('')
  }
  return lines.join('\n') + '\n'
}
