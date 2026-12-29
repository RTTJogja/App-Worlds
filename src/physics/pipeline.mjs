// Reusable Application / Review / Gate Pipeline primitive for World Physics.
// Supports apply -> invite -> multi-step exercises -> pass / retry / accept / reject.
import { hasUnread, addDirectMessage } from './inbox.mjs'

export function addPipelineOptions(state, actorId, {
  isReviewer,
  reviewerId,
  applicantRole,
  actorRole,
  tasks = ['Describe how you handle a surprise request cleanly.'],
  collectionKey = 'applications',
  idPrefix = 'T',
  applyLabel = 'Apply to join',
  facts,
  add,
  identity
}) {
  state[collectionKey] ??= {}
  const apps = state[collectionKey]

  if (actorRole === applicantRole && !apps[actorId]) {
    facts.push(`Application desk is open. Contact ${identity(reviewerId)} to apply.`)
    add(
      applyLabel,
      () => {
        const id = idPrefix + (++state.seq)
        apps[actorId] = { id, stage: 'applied', step: 0 }
        return id
      },
      reviewerId,
      true
    )
  }

  for (const [applicantId, app] of Object.entries(apps)) {
    if (!isReviewer && actorId !== applicantId) continue
    const name = identity(applicantId)
    const topic = `${app.id} ${name}`
    const unread = hasUnread(state, actorId, app.id)
    facts.push(`${topic} · ${app.stage} · ${app.step}/${tasks.length} passed`)

    const act = (label, update, write = true) =>
      add(`${label} · ${topic}`, note => {
        update(note)
        return app.id
      }, isReviewer ? applicantId : reviewerId, write)

    if (['accepted', 'rejected', 'withdrawn'].includes(app.stage)) {
      if (actorId === applicantId && app.stage === 'accepted') {
        act(app.available ? 'Go offline' : 'Mark available', () => {
          app.available = !app.available
        }, false)
      }
      if (app.stage === 'accepted') facts.push(`${topic}${app.available ? ' available' : ' offline'}`)
      continue
    }

    if (unread) continue
    if (app.stage !== 'applied') addDirectMessage(state, actorId, isReviewer ? applicantId : reviewerId, app.id, { add, identity })

    if (actorId === applicantId) {
      act('Withdraw', () => { app.stage = 'withdrawn' })
      if (app.stage === 'invited') act('Begin exercises', () => { app.stage = 'practicing' }, false)
      if (app.stage === 'practicing') {
        facts.push(`${app.id} · ${tasks[app.step]}`)
        act('Submit response', note => {
          app.stage = 'review'
          app.response = note
        })
      }
    }

    if (isReviewer) {
      if (app.stage === 'applied') {
        act('Invite to exercises', () => { app.stage = 'invited' })
        addDirectMessage(state, actorId, applicantId, app.id, { add, identity, label: 'Ask' })
      }
      if (app.stage === 'review') {
        facts.push(`${app.id} · ${tasks[app.step]}`, `${app.id} response · ${app.response}`)
        act('Pass this step', () => {
          app.stage = ++app.step === tasks.length ? 'final decision' : 'practicing'
        })
        act('Request revision', () => { app.stage = 'practicing' })
      }
      if (app.stage === 'final decision') {
        act('Accept applicant', () => {
          app.stage = 'accepted'
          app.available = false
        })
      }
      if (['review', 'applied', 'final decision'].includes(app.stage)) {
        act('Reject application', () => { app.stage = 'rejected' })
      }
    }
  }
}
