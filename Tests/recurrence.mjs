// Run with `node Tests/recurrence.mjs`. Only local times are used by the app.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { occurrences, conflicts } from '../Web/recurrence.js'

process.env.TZ = 'Asia/Shanghai'

function item(start, end, repeat = 'none', id = 'seed') {
  return { start, end, repeat, id }
}

function within(event, from, to) {
  return occurrences([event], new Date(from + 'T00:00'), new Date(to + 'T00:00'))
}

test('monthly: skip absent dates, and do not drift after a short month', () => {
  const series = item('2024-01-31T10:00', '2024-01-31T11:00', 'monthly')
  const result = within(series, '2024-01-01', '2024-07-01')
  assert.deepEqual(result.map(r => r.start.getMonth() + 1), [1, 3, 5])
  assert.ok(result.every(r => r.start.getDate() === 31 && r.event === series))
})

test('yearly: leap day survives a century that is not a leap year', () => {
  const series = item('2096-02-29T10:00', '2096-02-29T11:00', 'yearly')
  const result = within(series, '2096-02-01', '2109-01-01')
  assert.deepEqual(result.map(r => r.start.getFullYear()), [2096, 2104, 2108])
})

test('old daily and weekly series begin at the original day and remain anchored', () => {
  const daily = item('2000-01-05T10:00', '2000-01-05T11:00', 'daily')
  assert.equal(within(daily, '2040-01-01', '2041-01-01').length, 366)
  const weekly = { ...daily, repeat: 'weekly' }
  assert.equal(within(weekly, '1999-01-01', '2000-01-11').length, 1)
  const week = within(weekly, '2040-01-01', '2040-01-08')
  assert.equal(week.length, 1)
  assert.equal(week[0].start.getDay(), 3)
})

test('inclusive start and exclusive end for all-day and overnight events', () => {
  const allDay = item('2024-01-29T00:00', '2024-02-01T00:00', 'monthly')
  assert.equal(within(allDay, '2024-01-31', '2024-02-01').length, 1)
  assert.equal(within(allDay, '2024-02-01', '2024-02-02').length, 0)
  const overnight = item('2024-01-31T23:30', '2024-02-01T00:10', 'monthly')
  const result = within(overnight, '2024-04-01', '2024-04-02')
  assert.equal(result.length, 1)
  assert.equal(result[0].start.getDate(), 31)
  assert.equal(result[0].end.getDate(), 1)
  assert.equal(result[0].end.getMinutes(), 10)
})

test('conflict checks exclude self and adjacent intervals and include future overlaps', () => {
  const monthly = item('2024-01-31T10:00', '2024-01-31T11:00', 'monthly')
  const once = item('2025-01-31T10:30', '2025-01-31T11:30', 'none', 'new')
  const weekly = item('2025-04-23T10:30', '2025-04-23T11:30', 'weekly', 'new')
  assert.equal(conflicts(monthly, [monthly]).length, 0)
  assert.equal(conflicts(once, [monthly]).length, 1)
  assert.equal(conflicts({ ...once, start: '2025-01-31T11:00' }, [monthly]).length, 0)
  const first = conflicts(weekly, [monthly])[0].start
  assert.equal(first.getDay(), 3)
  assert.equal(first.getDate(), 31)
  assert.equal(first.getMinutes(), 30)
})

test('wall time is stable across both DST transitions', () => {
  const original = process.env.TZ
  process.env.TZ = 'America/New_York'
  try {
    const series = item('2024-01-01T10:00', '2024-01-01T11:00', 'daily')
    const result = within(series, '2024-01-01', '2025-01-01')
    assert.equal(result.length, 366)
    assert.ok(result.every(r => r.start.getHours() === 10 && r.end.getHours() === 11))
  } finally { process.env.TZ = original }
})
