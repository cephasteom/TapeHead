import type { Spool } from './spool.ts'
import { BASE_REVOLUTIONS_PER_SECOND } from './motor.ts'

// With no spool update for this long, the spool counts as stopped.
const IDLE_SECONDS = 0.1

// Reports the spool's speed (1 = normal playback, negative = backwards) whenever it changes.
// Speed is measured between spool updates, using the time each update applies to, so that
// uneven frame timing doesn't show up as uneven speed.
export function trackSpoolSpeed(spool: Spool, onSpeed: (speed: number) => void) {
  let lastAngle = spool.getAngle()
  let lastStamp = spool.getUpdatedAt()
  let stopped = true
  let resets = spool.getResets()
  const frame = (now: number) => {
    const stamp = spool.getUpdatedAt()
    if (stamp !== lastStamp) {
      const dt = (stamp - lastStamp) / 1000
      const angle = spool.getAngle()
      // A long gap means the spool was idle, so there's no speed to measure yet.
      if (spool.getResets() !== resets) {
        // A reset moves the knob without turning it, so there's no speed to report.
        resets = spool.getResets()
      } else if (dt > 0 && dt < IDLE_SECONDS) {
        // The spool angle wraps at ±π while dragging, so take the shortest way round.
        const delta = angle - lastAngle
        const wrapped = delta - 2 * Math.PI * Math.round(delta / (2 * Math.PI))
        onSpeed(wrapped / dt / (2 * Math.PI * BASE_REVOLUTIONS_PER_SECOND))
        stopped = false
      }
      lastAngle = angle
      lastStamp = stamp
    } else if (!stopped && (now - stamp) / 1000 > IDLE_SECONDS) {
      onSpeed(0)
      stopped = true
    }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
}
