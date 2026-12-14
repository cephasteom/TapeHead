import { smoothingFactor } from './smoothing.ts'

const SIZE = 200
const CENTER = SIZE / 2
const TRACK_RADIUS = 80
const KNOB_RADIUS = 14
const START_ANGLE = -Math.PI / 2
// The tail behind a moving knob shows where it was this long ago, standing in for motion blur.
const TAIL_SECONDS = 0.08
// Longest the tail can get, in radians.
const MAX_TAIL = Math.PI / 2
// The tail is drawn as this many arc pieces, fading out toward its end.
const TAIL_SEGMENTS = 12
// Opacity of the tail piece next to the knob.
const TAIL_OPACITY = 0.45
// Time constant (seconds) for smoothing the knob's speed, so uneven pointer events don't make the tail flicker.
const VELOCITY_SMOOTHING_SECONDS = 0.05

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
  isDragging(): boolean
}

export function setupSpool(container: HTMLElement): Spool {
  container.innerHTML = `
    <svg class="spool" viewBox="0 0 ${SIZE} ${SIZE}" aria-label="Tape spool">
      <circle class="spool-track" cx="${CENTER}" cy="${CENTER}" r="${TRACK_RADIUS}" />
      <g class="spool-tail" stroke-width="${2 * KNOB_RADIUS}">
        ${Array.from({ length: TAIL_SEGMENTS }, (_, i) => `<path stroke-opacity="${(TAIL_OPACITY * (1 - i / TAIL_SEGMENTS)).toFixed(3)}" />`).join('')}
      </g>
      <circle class="spool-knob" r="${KNOB_RADIUS}" />
    </svg>
  `
  const svg = container.querySelector<SVGSVGElement>('.spool')!
  const knob = svg.querySelector<SVGCircleElement>('.spool-knob')!
  const tail = Array.from(svg.querySelectorAll<SVGPathElement>('.spool-tail path'))

  let angle = START_ANGLE
  let resets = 0
  let travel = 0
  let updatedAt = performance.now()
  let dragging = false
  let smoothing = 0
  // Where the pointer is, while the knob is still catching up to it.
  let target: number | undefined
  let lastFrame = performance.now()
  // Smoothed angular velocity (radians per second), which sets the tail's length and direction.
  let velocity = 0
  let lastFrameAngle = angle

  const point = (radians: number) =>
    `${(CENTER + TRACK_RADIUS * Math.cos(radians)).toFixed(2)} ${(CENTER + TRACK_RADIUS * Math.sin(radians)).toFixed(2)}`

  // Lays the tail along the track behind the knob, ending under it, so the two always move together.
  const drawTail = () => {
    const length = Math.max(-MAX_TAIL, Math.min(MAX_TAIL, velocity * TAIL_SECONDS))
    if (Math.abs(length) < 0.01) {
      for (const piece of tail) piece.removeAttribute('d')
      return
    }
    const step = length / TAIL_SEGMENTS
    // Increasing angle runs clockwise on screen, which is SVG's sweep flag 1.
    const sweep = step > 0 ? 1 : 0
    tail.forEach((piece, i) => {
      const from = angle - step * (i + 1)
      const to = angle - step * i
      piece.setAttribute('d', `M ${point(from)} A ${TRACK_RADIUS} ${TRACK_RADIUS} 0 0 ${sweep} ${point(to)}`)
    })
  }

  // Shows the knob at `radians` without counting the move as travel.
  const place = (radians: number, time = performance.now()) => {
    angle = radians
    updatedAt = time
    knob.setAttribute('cx', String(CENTER + TRACK_RADIUS * Math.cos(radians)))
    knob.setAttribute('cy', String(CENTER + TRACK_RADIUS * Math.sin(radians)))
    drawTail()
  }

  const setAngle = (radians: number, time = performance.now()) => {
    // Dragging wraps the angle at ±π, so take the shortest way round.
    const delta = radians - angle
    travel += delta - 2 * Math.PI * Math.round(delta / (2 * Math.PI))
    place(radians, time)
  }

  const moveTo = (event: PointerEvent) => {
    const rect = svg.getBoundingClientRect()
    const pointer = Math.atan2(
      event.clientY - (rect.top + rect.height / 2),
      event.clientX - (rect.left + rect.width / 2),
    )
    if (smoothing <= 0) {
      target = undefined
      setAngle(pointer, event.timeStamp)
    } else {
      // Take the shortest way round, so the knob never chases the long way past the ±π seam.
      const delta = pointer - angle
      target = angle + delta - 2 * Math.PI * Math.round(delta / (2 * Math.PI))
    }
  }

  const chase = (now: number) => {
    const dt = (now - lastFrame) / 1000
    lastFrame = now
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
      // Dragging wraps the angle at ±π, so take the shortest way round.
      const delta = angle - lastFrameAngle
      const moved = delta - 2 * Math.PI * Math.round(delta / (2 * Math.PI))
      velocity += (moved / dt - velocity) * (1 - Math.exp(-dt / VELOCITY_SMOOTHING_SECONDS))
      if (Math.abs(velocity) < 0.01) velocity = 0
      lastFrameAngle = angle
      drawTail()
    }
    requestAnimationFrame(chase)
  }
  requestAnimationFrame(chase)

  knob.addEventListener('pointerdown', (event) => {
    knob.setPointerCapture(event.pointerId)
    dragging = true
    knob.classList.add('active')
  })
  knob.addEventListener('pointermove', (event) => {
    if (knob.hasPointerCapture(event.pointerId)) moveTo(event)
  })
  const release = () => {
    dragging = false
    knob.classList.remove('active')
  }
  knob.addEventListener('pointerup', release)
  knob.addEventListener('pointercancel', release)

  place(angle)

  return {
    getAngle: () => angle,
    setAngle,
    reset() {
      target = undefined
      resets++
      velocity = 0
      lastFrameAngle = START_ANGLE
      travel = 0
      place(START_ANGLE)
    },
    jump(radians) {
      target = undefined
      resets++
      travel += radians
      // Keep the tail as it was, rather than drawing the jump as a burst of speed.
      lastFrameAngle += radians
      place(angle + radians)
    },
    getResets: () => resets,
    getTravel: () => travel,
    getUpdatedAt: () => updatedAt,
    // Also true while the knob is still catching up to the pointer, so the motor stays out of it.
    isDragging: () => dragging || target !== undefined,
    setSmoothing: (value) => (smoothing = value),
  }
}
