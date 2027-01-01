// Treat each date as a local calendar day. Adding 24 hours to a timestamp
// would shift a recurring appointment by an hour when a DST change occurs.
export function addDays(date, amount) {
  const next = new Date(date)
  next.setDate(next.getDate() + amount)
  return next
}

export function midnight(date) {
  const day = new Date(date)
  day.setHours(0, 0, 0, 0)
  return day
}

export function daysBetween(a, b) {
  return Math.round((midnight(b) - midnight(a)) / 86400000)
}

const periods = ['none', 'yearly', 'monthly', 'weekly', 'daily']

function stepIndex(base, target, repeat) {
  const years = target.getFullYear() - base.getFullYear()
  switch (repeat) {
    case 'yearly': return years
    case 'monthly': return years * 12 + target.getMonth() - base.getMonth()
    case 'weekly': return Math.floor(daysBetween(base, target) / 7)
    case 'daily': return daysBetween(base, target)
    default: return 0
  }
}

function startAt(base, index, repeat) {
  if (index === 0) return new Date(base)
  if (repeat === 'daily' || repeat === 'weekly') {
    return addDays(base, repeat === 'daily' ? index : index * 7)
  }
  // Always advance from the original start so February cannot shift dates
  // on the 29th–31st into March, or permanently move a leap-day event.
  const result = new Date(base)
  if (repeat === 'monthly') result.setMonth(base.getMonth() + index)
  else result.setFullYear(base.getFullYear() + index)
  return result.getDate() === base.getDate() ? result : null
}

// [from, to), including events that started before 'from' and are still running.
function* instances(event, from, to) {
  const first = new Date(event.start)
  const last = new Date(event.end)
  if (!(first < last && first < to && from < to)) return
  const repeat = event.repeat
  if (!periods.includes(repeat) || repeat === 'none') {
    if (last > from) yield { event, start: first, end: last }
    return
  }

  const span = daysBetween(first, last)
  const minIndex = Math.max(0, stepIndex(first, addDays(from, -span), repeat))
  const maxIndex = stepIndex(first, to, repeat)
  for (let i = minIndex; i <= maxIndex; i++) {
    const start = startAt(first, i, repeat)
    if (!start) continue
    if (start >= to || start.getFullYear() > 9999) break
    const end = addDays(start, span)
    end.setHours(last.getHours(), last.getMinutes(), 0, 0)
    // For a skipped wall-clock hour, retain the original duration if the
    // adjusted end would be at or before the adjusted start.
    if (end <= start) end.setTime(+start + (+last - +first))
    if (end > from) yield { event, start, end }
  }
}

export function occurrences(events, from, to) {
  const result = []
  for (const event of events) {
    for (const instance of instances(event, from, to)) result.push(instance)
  }
  return result.sort((a, b) => a.start - b.start || a.end - b.end)
}

// Search the sparser series, projecting directly into the other series.
// With no weekday constraint, only the lengths of adjacent months matter.
// An eight-year block covers even leap days separated by a century exception.
// Weekday + month combinations repeat over the Gregorian 400-year cycle.
function firstOverlap(a, b) {
  if (periods.indexOf(a.repeat) > periods.indexOf(b.repeat)) [a, b] = [b, a]
  // Appointments confined to disjoint hours of a single local day need no
  // expansion, even when their repeat intervals differ.
  if (a.start.slice(0, 10) === a.end.slice(0, 10) && b.start.slice(0, 10) === b.end.slice(0, 10) &&
    (a.end.slice(11) <= b.start.slice(11) || b.end.slice(11) <= a.start.slice(11))) return
  if (a.repeat === 'none') {
    const start = new Date(a.start)
    const match = instances(b, start, new Date(a.end)).next().value
    return match && new Date(Math.max(+start, +match.start))
  }
  const from = new Date(Math.max(+new Date(a.start), +new Date(b.start)))
  const to = new Date(from)
  if (a.repeat === 'weekly' || a.repeat === 'daily') to.setDate(to.getDate() + 8)
  else to.setFullYear(to.getFullYear() + (b.repeat === 'weekly' ? 400 : 9))
  for (const item of instances(a, from, to)) {
    const match = instances(b, item.start, item.end).next().value
    if (match) return new Date(Math.max(+item.start, +match.start))
  }
}

export function conflicts(candidate, events) {
  const found = []
  for (const event of events) {
    if (candidate.id && candidate.id === event.id) continue
    const start = firstOverlap(candidate, event)
    if (start) found.push({ event, start })
  }
  return found.sort((a, b) => a.start - b.start)
}
