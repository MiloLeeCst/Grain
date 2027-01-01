const threshold = 40
const idleMs = 160

// null leaves scrolling to WebKit, 0 consumes a partial swipe or its momentum,
// and ±1 moves one week. Keep this state alive when the grid is replaced.
export function createWeekSwipe() {
  let last = -Infinity, distance = 0, paged = 0
  return event => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return null
    const {deltaMode, deltaX, deltaY, shiftKey, timeStamp} = event
    // Shift can arrive as a pre-converted horizontal wheel on macOS.
    const x = shiftKey && Math.abs(deltaY) > Math.abs(deltaX) ? deltaY : deltaX
    if (timeStamp - last >= idleMs) distance = paged = 0
    last = timeStamp
    if (!x || (!shiftKey && Math.abs(x) < 1.5 * Math.abs(deltaY))) {
      distance = 0
      return null
    }
    const direction = Math.sign(x)
    if (Math.sign(distance) !== direction) distance = 0
    if (direction === paged) return 0
    // A line or page wheel tick is already intentional. Accumulate small
    // pixel deltas and let an explicit reversal start a new swipe immediately.
    distance += deltaMode === 0 ? x : direction * threshold
    if (Math.abs(distance) < threshold) return 0
    distance = 0
    paged = direction
    return direction
  }
}
