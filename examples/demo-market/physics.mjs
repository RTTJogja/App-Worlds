import {
  createPhysicsEngine,
  addPipelineOptions,
  addInboxOptions,
  addDirectMessage,
  hasUnread,
  addPaymentFlow,
  refundIfPaid
} from '../../src/physics/index.mjs'

const STAFF_ID = 'ops'
const TASKS = [
  'Handover check: the previous renter left a tripod latch loose. What do you do before the next guest arrives?',
  'Schedule clash: a renter asks to arrive 30 minutes early while you are still wrapping up. How do you respond?'
]

export default function createDemoPhysics(db) {
  return createPhysicsEngine(db, {
    initialState: () => ({ names: {}, applications: {}, orders: [], messages: [], seq: 0 }),
    buildOptions(s, person, _now, { facts, add, identity }) {
      const me = person.id
      const isOps = me === STAFF_ID && person.role === 'Ops'

      addPipelineOptions(s, me, {
        isReviewer: isOps,
        reviewerId: STAFF_ID,
        applicantRole: 'Provider',
        actorRole: person.role,
        tasks: TASKS,
        applyLabel: 'Apply to become a provider',
        facts,
        add,
        identity
      })

      if (person.role === 'Buyer' && !s.orders.some(o => o.payer === me && !['closed', 'cancelled'].includes(o.state))) {
        add(
          'Request Daylight Studio booking ($45)',
          () => {
            const id = 'B' + (++s.seq)
            s.orders.push({
              id,
              title: 'Daylight Photo Studio (2 hrs)',
              amount: 45,
              payer: me,
              provider: null,
              state: 'awaiting payment',
              billing: 'unpaid'
            })
            return id
          },
          STAFF_ID,
          true
        )
      }

      for (const order of s.orders) {
        const isBuyer = order.payer === me
        const isProvider = order.provider === me
        if (!isOps && !isBuyer && !isProvider) continue

        facts.push(
          `${order.id} · ${identity(order.payer)} · ${order.title} · ${order.state} · $${order.amount} (${order.billing})${order.provider ? ' · provider ' + identity(order.provider) : ''}`
        )

        if (['closed', 'cancelled'].includes(order.state)) continue
        if (hasUnread(s, me, order.id)) continue

        if (isBuyer || isOps) addDirectMessage(s, me, isBuyer ? STAFF_ID : order.payer, order.id, { add, identity })

        addPaymentFlow(s, order, me, {
          isReviewer: isOps,
          reviewerId: STAFF_ID,
          facts,
          add,
          onVerified: item => { item.state = 'staffing' }
        })

        if (isBuyer && ['awaiting payment', 'verification', 'staffing'].includes(order.state)) {
          add(
            `Cancel booking · ${order.id}`,
            () => {
              refundIfPaid(order)
              order.state = 'cancelled'
              return order.id
            },
            STAFF_ID,
            true
          )
        }

        if (isOps && order.state === 'staffing' && !order.provider) {
          for (const [pid, app] of Object.entries(s.applications)) {
            if (app.stage !== 'accepted' || !app.available) continue
            add(
              `Assign ${identity(pid)} to ${order.id}`,
              () => {
                order.provider = pid
                order.state = 'scheduled'
                return order.id
              },
              pid,
              true
            )
          }
        }

        if (isProvider && order.state === 'scheduled') {
          addDirectMessage(s, me, order.payer, order.id, { add, identity })
          add(
            `Submit handover report · ${order.id}`,
            note => {
              order.handover = note
              order.state = 'inspection'
              return order.id
            },
            order.payer,
            true
          )
        }

        if (isBuyer && order.state === 'inspection') {
          facts.push(`${order.id} handover · ${order.handover}`)
          add(
            `Accept handover · ${order.id}`,
            note => {
              order.review = note
              order.state = 'closed'
              return order.id
            },
            STAFF_ID,
            true
          )
        }
      }

      addInboxOptions(s, me, { facts, add, identity })
    }
  })
}
