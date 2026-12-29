export function identityName(state, id, fallback = 'Staff') {
  const name = state.names?.[id] || fallback
  return Object.values(state.names || {}).filter(x => x === name).length > 1 ? `${name} (${id})` : name
}

export function createPhysicsEngine(db, {
  initialState = () => ({ names: {}, messages: [], seq: 0 }),
  prefix = 'Desk · ',
  buildOptions,
  sameChoice,
  onObserve
} = {}) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS desk(id INTEGER PRIMARY KEY, body TEXT NOT NULL); ' +
    'CREATE TABLE IF NOT EXISTS desk_actions(id TEXT PRIMARY KEY, body TEXT NOT NULL)'
  )
  db.prepare('INSERT OR IGNORE INTO desk VALUES(1,?)').run(JSON.stringify(initialState()))

  const state = () => JSON.parse(db.prepare('SELECT body FROM desk WHERE id=1').get().body)
  const save = s => db.prepare('UPDATE desk SET body=? WHERE id=1').run(JSON.stringify(s))

  function register(people) {
    const s = state()
    s.names ??= {}
    for (const p of people) s.names[p.id] = p.name
    save(s)
  }

  function makeContext(s, person, now) {
    const facts = []
    const commands = new Map()
    const add = (label, apply, peer = null, write = false) => {
      const key = `${prefix}${label}${write ? ' · write' : ''}`
      if (commands.has(key)) throw Error('Duplicate physics choice: ' + key)
      commands.set(key, { apply, peer, write })
    }
    buildOptions(s, person, now, { facts, commands, add, identity: id => identityName(s, id) })
    return { facts, commands }
  }

  function view(person, now = Date.now()) {
    const { facts, commands } = makeContext(state(), person, now)
    return { facts, keys: [...commands.keys()] }
  }

  function commit(person, choice, note, id, expected, now = Date.now()) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const s = state()
      const { facts, commands } = makeContext(s, person, now)
      const cmd = commands.get(choice)
      if (!cmd || JSON.stringify(expected) !== JSON.stringify({ facts, keys: [...commands.keys()] })) {
        db.exec('ROLLBACK')
        return null
      }
      if (cmd.write && (!note?.trim() || note.length > 240 || /@|https?:|\d{6,}|[<>]/i.test(note))) {
        throw Error('Invalid message note')
      }
      const scope = cmd.apply(note)
      const event = { id, scope, actor: person.id, peer: cmd.peer, choice, at: now }
      if (cmd.write) {
        s.messages ??= []
        const msg = { id: 'M' + (++s.seq), scope, from: person.id, to: cmd.peer, text: note, read: false, source: id }
        s.messages.push(msg)
        event.message = msg
      } else if (choice.startsWith(`${prefix}Read `)) {
        const msgId = choice.slice(`${prefix}Read `.length).split(' ')[0]
        const m = (s.messages || []).find(x => x.id === msgId && x.to === person.id)
        if (m) event.read = { ...m }
      }
      db.prepare('INSERT INTO desk_actions VALUES(?,?)').run(id, JSON.stringify(event))
      save(s)
      db.exec('COMMIT')
      return event
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }

  return {
    db,
    state,
    save,
    register,
    view,
    commit,
    sameChoice: sameChoice || ((choice, before, after) => {
      if (!before?.keys.includes(choice) || !after?.keys.includes(choice)) return false
      return choice.startsWith(`${prefix}Read `)
    }),
    onObserve
  }
}
