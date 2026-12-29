// Reusable Inbox / Direct Message primitive for World Physics.
// Tracks unread messages, read receipts, and contextual follow-ups per scope.

export function hasUnread(state, actorId, scope) {
  return (state.messages || []).some(m => (!scope || m.scope === scope) && m.to === actorId && !m.read)
}

export function addDirectMessage(state, actorId, peerId, scope, { add, identity, label = 'Message' }) {
  const messages = state.messages || []
  const last = messages.findLast(m => m.scope === scope && [peerId, actorId].includes(m.from) && [peerId, actorId].includes(m.to))
  const update =
    last?.from === actorId &&
    last.read &&
    messages.slice(messages.lastIndexOf(last) + 1).some(m => m.scope === scope && m.to === actorId && m.read)
  if (last?.from !== actorId || update) {
    add(`${update ? 'Follow up with' : label} ${identity(peerId)} · ${scope}`, () => scope, peerId, true)
  }
}

export function addInboxOptions(state, actorId, { facts, add, identity, recentLimit = 6 }) {
  const messages = state.messages || []
  for (const m of messages.filter(m => m.to === actorId && !m.read)) {
    facts.push(`Unread ${m.id} · ${identity(m.from)} · ${m.scope}`)
    add(`Read ${m.id} from ${identity(m.from)}`, () => {
      m.read = true
      return m.scope
    }, m.from)
  }
  for (const m of messages.filter(m => m.from === actorId || (m.to === actorId && m.read)).slice(-recentLimit)) {
    facts.push(`${m.id} ${m.scope} · ${identity(m.from)} to ${identity(m.to)} · ${m.text}`)
  }
}
