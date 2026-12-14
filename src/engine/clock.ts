// `now` is the frame's time (performance.now() timebase); `dt` the seconds since the previous frame.
export type Tick = (now: number, dt: number) => void

const ticks: Tick[] = []
let last = performance.now()

// One requestAnimationFrame loop for the whole app. Every frame runs the ticks in the order they were added,
// so whatever must happen first in a frame (moving the spool before measuring its speed, say) is added first.
export function onFrame(tick: Tick) {
  if (ticks.length === 0) requestAnimationFrame(frame)
  ticks.push(tick)
}

function frame(now: number) {
  const dt = (now - last) / 1000
  last = now
  for (const tick of ticks) tick(now, dt)
  requestAnimationFrame(frame)
}
