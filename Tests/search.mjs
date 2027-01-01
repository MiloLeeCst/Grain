import assert from 'node:assert/strict'
import { test } from 'node:test'
import { localQuery } from '../Web/search-range.js'

process.env.TZ = 'Asia/Shanghai'
const now = new Date('2026-12-31T10:00')
const query = text => localQuery(text,now)

test('calendar words are separate from a literal search of the original text', () => {
  const q=query('本月 互联网 微信')
  assert(q.matches('互联网/网费','微信','午餐'))
  assert(q.includes('2026-12-01T00:00'))
  assert(q.includes('2026-12-31T23:59'))
  assert(!q.includes('2027-01-01T00:00'))
  assert(!q.literal('互联网 微信'))
  assert(q.literal('微信 互联网 本月'))
  assert(query('ＷＷＷ．').literal('https://www.example.org'))
  assert(!query('今天的计划').hasDate)
  assert(!query('12.50').hasDate)
})

test('date, week and month matching cross year boundaries', () => {
  assert(query('本周').includes('2027-01-03T23:59'))
  assert(!query('本周').includes('2027-01-04T00:00'))
  assert(query('下周').includes('2027-01-04T00:00'))
  assert(query('上月').includes('2026-11-30T23:59'))
  assert(query('明天').includes('2027-01-01T08:00'))
  assert(query('2028-02-29').includes('2028-02-29T12:00'))
  assert(!query('2027-02-29').hasDate)
})

test('one result per repeating series, overnight events, missing month days', () => {
  const weekly={start:'2026-01-01T23:00',end:'2026-01-02T01:00',repeat:'weekly'}
  assert.equal(query('今天').eventStart(weekly),'2026-12-31T23:00')
  assert.equal(query('明天').eventStart(weekly),'2026-12-31T23:00')
  assert.equal(query('后天').eventStart(weekly),null)
  const monthly={start:'2026-12-31T11:00',end:'2026-12-31T12:00',repeat:'monthly'}
  assert.equal(query('下月').eventStart(monthly),'2027-01-31T11:00')
  assert.equal(query('2027-02-28').eventStart(monthly),null)
})

test('local days still end at midnight after a daylight saving transition', () => {
  process.env.TZ='America/Los_Angeles'
  const q=localQuery('明天',new Date('2026-03-07T18:45'))
  assert(q.includes('2026-03-08T23:59'))
  assert(!q.includes('2026-03-09T00:00'))
  process.env.TZ='Asia/Shanghai'
})
