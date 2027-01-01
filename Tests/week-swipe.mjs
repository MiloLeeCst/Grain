import test from 'node:test'
import assert from 'node:assert/strict'
import { createWeekSwipe } from '../Web/week-swipe.js'

function gesture() {
  const swipe = createWeekSwipe()
  return (timeStamp, deltaX, deltaY = 0, options = {}) =>
    swipe({timeStamp, deltaX, deltaY, deltaMode:0, ...options})
}

test('one trackpad swipe advances one week, even with a long momentum tail', () => {
  const move = gesture()
  const stream = [4, 10, 18, 24, 140, 112, 88, 61, 44, 32, 22, 15, 8, 4, 2, 1]
  const pages = stream.map((x, i) => move(i * 16, x, 1)).filter(Boolean)
  assert.deepEqual(pages, [1])
  assert.equal(move(500, 120), 1)
  assert.equal(move(750, -120), -1)
})

test('short or reversed motions do not carry over, and a deliberate reversal works', () => {
  const move = gesture()
  assert.equal(move(0, 26), 0)
  assert.equal(move(200, 26), 0)
  assert.equal(move(216, -20), 0)
  assert.equal(move(232, -21), -1)
  assert.equal(move(248, 2), 0)
  assert.equal(move(264, -25), 0)
  assert.equal(move(280, 65), 1)
})

test('vertical scrolling, ambiguous diagonals, zoom and claimed events stay native', () => {
  const move = gesture()
  assert.equal(move(0, 0, 100), null)
  assert.equal(move(16, -90, 80), null)
  assert.equal(move(32, 35, -120), null)
  for (const key of ['metaKey','ctrlKey','altKey','defaultPrevented']) {
    assert.equal(move(48, 120, 2, {[key]:true}), null)
  }
  assert.equal(move(300, 60, 10), 1)
  assert.equal(move(320, 0, -60), null)
})

test('horizontal wheels and Shift with a vertical wheel support pixels, lines and pages', () => {
  const move = gesture()
  assert.equal(move(0, 0, -100, {shiftKey:true}), -1)
  assert.equal(move(250, 90, 0, {shiftKey:true}), 1)
  assert.equal(move(500, 0, 1, {shiftKey:true, deltaMode:1}), 1)
  assert.equal(move(750, -1, 0, {deltaMode:2}), -1)
})
