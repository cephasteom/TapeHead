import { smoothingFactor } from './smoothing.ts'

// Where the knob sits at the start, in radians: the top of the circle.
export const START_ANGLE = -Math.PI / 2
// Time constant (seconds) for smoothing the knob's speed, so uneven pointer events don't make it flicker.
const VELOCITY_SMOOTHING_SECONDS = 0.05

// The shortest turn from one angle to another, as dragging wraps the angle at ±π.
export const shortestTurn = (delta: number) => delta - 2 * Math.PI * Math.round(delta / (2 * Math.PI))

// The spool's position, turned by the motor or by hand. Drawing it is ui/spool-view.ts's job.
export interface Spool {
  getAngle(): number
  // `time` is the moment the angle applies to (performance.now() timebase).
  setAngle(radians: number, time?: number): void
  getUpdatedAt(): number
  // Puts the knob back at the start position. Not a turn, so it doesn't count as speed.
  reset(): void
  // Changes on every reset or jump, so speed tracking can skip the move.
  getResets(): number
  // How far the spool has turned since the last reset, in radians, counting every turn (unlike the angle).
  getTravel(): number
  // Moves the spool by `radians` of travel at once, as when a loop wraps. Not a turn, so it doesn't count as speed.
  jump(radians: number): void
  setSmoothing(smoothing: number): void
  // Also true while the knob is still catching up to the pointer, so the motor stays out of it.
  isDragging(): boolean
  // Smoothed angular velocity (radians per second); the view draws a tail from it.
  getVelocity(): number
  // A hand takes hold of the knob, moves it toward `pointer` (an angle) and lets go.
  grab(): void
  dragTo(pointer: number, time: number): void
  release(): void
  // Once a frame: moves the knob toward the pointer (with smoothing) and measures its speed.
  tick(now: number, dt: number): void
}

export function createSpool(): Spool {
  let angle = START_ANGLE
  let resets = 0
  let travel = 0
  let updatedAt = performance.now()
  let held = false
  let smoothing = 0
  // Where the pointer is, while the knob is still catching up to it.
  let target: number | undefined
  let velocity = 0
  let lastFrameAngle = angle

  const setAngle = (radians: number, time = performance.now()) => {
    travel += shortestTurn(radians - angle)
    angle = radians
    updatedAt = time
  }

  return {
    getAngle: () => angle,
    setAngle,
    getUpdatedAt: () => updatedAt,
    reset() {
      target = undefined
      resets++
      velocity = 0
      lastFrameAngle = START_ANGLE
      travel = 0
      angle = START_ANGLE
      updatedAt = performance.now()
    },
    getResets: () => resets,
    getTravel: () => travel,
    jump(radians) {
      target = undefined
      resets++
      travel += radians
      // Keep the speed as it was, rather than counting the jump as a burst of it.
      lastFrameAngle += radians
      angle += radians
      updatedAt = performance.now()
    },
    setSmoothing: (value) => (smoothing = value),
    isDragging: () => held || target !== undefined,
    getVelocity: () => velocity,
    grab: () => (held = true),
    release: () => (held = false),
    dragTo(pointer, time) {
      if (smoothing <= 0) {
        target = undefined
        setAngle(pointer, time)
      } else {
        // Take the shortest way round, so the knob never chases the long way past the ±π seam.
        target = angle + shortestTurn(pointer - angle)
      }
    },
    tick(now, dt) {
      if (target !== undefined) {
        const next = angle + (target - angle) * smoothingFactor(smoothing, dt)
        if (Math.abs(target - next) < 0.001) {
          setAngle(target, now)
          target = undefined
        } else {
          setAngle(next, now)
        }
      }
      if (dt > 0) {
        velocity += (shortestTurn(angle - lastFrameAngle) / dt - velocity) * (1 - Math.exp(-dt / VELOCITY_SMOOTHING_SECONDS))
        if (Math.abs(velocity) < 0.01) velocity = 0
        lastFrameAngle = angle
      }
    },
  }
}
