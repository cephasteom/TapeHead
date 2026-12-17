import type { Spool } from './spool.ts'
import { smoothingFactor } from './smoothing.ts'

// Revolutions per second at speed 1.
export const BASE_REVOLUTIONS_PER_SECOND = 0.5
// Temporarily bypasses flutter so the motor runs at a perfectly steady speed.
const WOBBLE_ENABLED = true
// Largest fraction of the current speed that flutter can add or remove (at flutter 1).
const MAX_WOBBLE = 0.4
// How fast the wobble evolves, as a multiple of real time, at flutter 0 and 1.
const MIN_WOBBLE_RATE = 0
const MAX_WOBBLE_RATE = 1
// Fraction of extra speed a full upward bend adds.
const MAX_BEND_BOOST = 0.25
// Speed of fast forward and rewind at each press, whatever the Speed faders say: one press winds at
// WIND_SPEED, a second at twice that.
export const WIND_SPEED = 2

// Smooth pseudo-random value in [-1, 1] built from incommensurate sine waves.
function wobble(phase: number): number {
  return (
    Math.sin(phase * 1.7) * 0.5 +
    Math.sin(phase * 3.1 + 1.3) * 0.3 +
    Math.sin(phase * 5.9 + 2.9) * 0.2
  )
}

// Fast forward (1, or 2 for double speed), rewind (-1, or -2 for double speed) or neither (0).
export type Wind = -2 | -1 | 0 | 1 | 2

// The wind after pressing fast forward (direction 1) or rewind (-1): a first press winds that way, a second
// doubles the speed and a third stops winding. Pressing the other way starts over at single speed.
export function nextWind(current: Wind, direction: -1 | 1): Wind {
  if (current === direction) return (2 * direction) as Wind
  if (current === 2 * direction) return 0
  return direction
}

export interface Motor {
  setPlaying(playing: boolean): void
  // Winds at `wind` × WIND_SPEED, overriding play; back to 0, the motor plays or stops as before.
  setWind(wind: Wind): void
  setSpeed(speed: number): void
  // The mixer's Speed, which scales the motor's own while playing (not fast forward or rewind).
  setMasterSpeed(speed: number): void
  setFlutter(flutter: number): void
  setSmoothing(smoothing: number): void
  // Once a frame, while running: eases toward the wanted speed and turns the spool.
  tick(now: number, dt: number): void
  // Briefly brakes or pushes the spool while the motor turns it, from -1 (friction that holds it still)
  // through 0 (none) to 1 (a slight push, MAX_BEND_BOOST faster). Applied and lifted at once, unlike
  // speed, so it suits brief changes such as a pitch bend.
  setBend(bend: number): void
}

export function createMotor(spool: Spool): Motor {
  let playing = false
  let wind: Wind = 0
  // Current speed: eases up from 0 on play and back down to 0 on stop.
  let speed = 0
  let flutter = 0
  let smoothing = 0
  let bend = 0
  // What the sliders ask for; speed and flutter ease toward these.
  let targetSpeed = 1
  let masterSpeed = 1
  let targetFlutter = 0
  // Runs on past `playing` while the motor winds down.
  let running = false
  // Accumulated wobble time, so changing the rate never makes the wobble jump.
  let wobblePhase = 0

  const tick = (now: number, dt: number) => {
    if (!running) return
    const factor = smoothingFactor(smoothing, dt)
    const goal = wind !== 0 ? wind * WIND_SPEED : playing ? targetSpeed * masterSpeed : 0
    speed += (goal - speed) * factor
    flutter += (targetFlutter - flutter) * factor
    if (!playing && wind === 0 && Math.abs(speed) < 0.001) {
      speed = 0
      running = false
      return
    }
    const rate = MIN_WOBBLE_RATE + (MAX_WOBBLE_RATE - MIN_WOBBLE_RATE) * flutter
    wobblePhase += dt * rate
    if (!spool.isDragging()) {
      const wobbleFactor = WOBBLE_ENABLED ? 1 + flutter * MAX_WOBBLE * wobble(wobblePhase) : 1
      const radiansPerSecond = BASE_REVOLUTIONS_PER_SECOND * 2 * Math.PI * speed * wobbleFactor * (1 + bend * (bend > 0 ? MAX_BEND_BOOST : 1))
      spool.setAngle(spool.getAngle() + radiansPerSecond * dt, now)
    }
  }

  // A quick Stop then Play while winding down just carries on from the speed it has wound down to.
  const start = () => {
    if (running || (!playing && wind === 0)) return
    running = true
    flutter = targetFlutter
  }

  return {
    tick,
    setPlaying(value) {
      playing = value
      start()
    },
    setWind(value) {
      wind = value
      start()
    },
    setSpeed: (value) => (targetSpeed = value),
    setMasterSpeed: (value) => (masterSpeed = value),
    setFlutter: (value) => (targetFlutter = value),
    setSmoothing: (value) => (smoothing = value),
    setBend: (value) => (bend = Math.min(1, Math.max(-1, value))),
  }
}
