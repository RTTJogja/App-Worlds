// Reusable Schedule & Conflict Engine primitive for World Physics.

export const formatClock = mins =>
  `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`

export const formatSlot = (q, tzLabel = 'UTC') =>
  `${q.date} ${formatClock(q.start)}–${formatClock(q.end)} ${tzLabel}`

export const slotsOverlap = (a, b) => a.date === b.date && a.start < b.end && b.start < a.end

export function hasConflict(bookings, actorId, candidateSlot, { isAssigned, activeStates = ['working', 'inspection'] } = {}) {
  return bookings.some(
    b =>
      b.state !== 'cancelled' &&
      isAssigned(b, actorId) &&
      (activeStates.includes(b.state) || slotsOverlap(b, candidateSlot))
  )
}

export function proposeAlternatives(bookings, booking, now, {
  timezoneOffsetHours = 0,
  dayStartMin = 540,
  altSplitMin = 780,
  dayEndMin = 1020,
  maxDate = null,
  ownerKey = 'client'
} = {}) {
  const offsetMs = timezoneOffsetHours * 3600000
  const day = Date.parse(booking.date)
  const next = new Date(day + 86400000).toISOString().slice(0, 10)
  const altStart = booking.start < altSplitMin ? altSplitMin : dayStartMin
  return [
    { date: booking.date, start: altStart, end: altStart + (booking.end - booking.start) },
    { date: next, start: booking.start, end: booking.end }
  ]
    .filter(q => q.end <= dayEndMin && !slotsOverlap(q, booking) && Date.parse(q.date) + q.start * 60000 - offsetMs > now)
    .filter(q => !maxDate || q.date <= maxDate)
    .filter(
      q =>
        !bookings.some(
          other => other !== booking && other[ownerKey] === booking[ownerKey] && other.state !== 'cancelled' && slotsOverlap(other, q)
        )
    )
}
