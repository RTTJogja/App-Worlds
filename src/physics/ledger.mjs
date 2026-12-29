// Reusable Ledger / Simulated Payment primitive for World Physics.

export function formatMoney(amount, { currency = '$', locale = 'en-US' } = {}) {
  return `${currency}${Number(amount).toLocaleString(locale)}`
}

export function addPaymentFlow(state, item, actorId, {
  isReviewer,
  reviewerId,
  facts,
  add,
  format = amount => formatMoney(amount),
  onVerified,
  onReturned
}) {
  const isPayer = item.payer === actorId
  if (!isReviewer && !isPayer) return

  if (isPayer && item.state === 'awaiting payment') {
    add(
      `Send simulated payment receipt ${format(item.amount)} · ${item.id}`,
      () => {
        item.receipt = { by: actorId, amount: item.amount, id: 'SIM-' + (++state.seq) }
        item.state = 'verification'
        return item.id
      },
      reviewerId,
      true
    )
  }

  if (item.state === 'verification' && item.receipt) {
    facts.push(`${item.id} receipt ${item.receipt.id} · ${format(item.receipt.amount)} · simulated only`)
    if (isReviewer && item.receipt.by === item.payer && item.receipt.amount === item.amount) {
      add(
        `Verify simulated payment · ${item.id}`,
        note => {
          item.billing = 'paid'
          if (onVerified) onVerified(item, note)
          else item.state = 'paid'
          return item.id
        },
        item.payer,
        true
      )
      add(
        `Return payment for correction · ${item.id}`,
        note => {
          delete item.receipt
          if (onReturned) onReturned(item, note)
          else item.state = 'awaiting payment'
          return item.id
        },
        item.payer,
        true
      )
    }
  }
}

export function refundIfPaid(item) {
  if (item.receipt && item.billing !== 'refunded') {
    item.billing = 'refunded'
    return true
  }
  return false
}
