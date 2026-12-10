import type { Crank } from './crank.ts'
import { BASE_REVOLUTIONS_PER_SECOND } from './motor.ts'

// With no crank update for this long, the crank counts as stopped.
const IDLE_SECONDS = 0.1

// Reports the crank's speed (1 = normal playback, negative = backwards) whenever it changes.
// Speed is measured between crank updates, using the time each update applies to, so that
// uneven frame timing doesn't show up as uneven speed.
export function trackCrankSpeed(crank: Crank, onSpeed: (speed: number) => void) {
  let lastAngle = crank.getAngle()
  let lastStamp = crank.getUpdatedAt()
  let stopped = true
  let resets = crank.getResets()
  const frame = (now: number) => {
    const stamp = crank.getUpdatedAt()
    if (stamp !== lastStamp) {
      const dt = (stamp - lastStamp) / 1000
      const angle = crank.getAngle()
      // A long gap means the crank was idle, so there's no speed to measure yet.
      if (crank.getResets() !== resets) {
        // A reset moves the knob without turning it, so there's no speed to report.
        resets = crank.getResets()
      } else if (dt > 0 && dt < IDLE_SECONDS) {
        // The crank angle wraps at ±π while dragging, so take the shortest way round.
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
