import { smoothingFactor } from './smoothing.ts'

const SIZE = 200
const CENTER = SIZE / 2
const TRACK_RADIUS = 80
const KNOB_RADIUS = 14
const START_ANGLE = -Math.PI / 2

export interface Crank {
  getAngle(): number
  // `time` is the moment the angle applies to (performance.now() timebase).
  setAngle(radians: number, time?: number): void
  getUpdatedAt(): number
  // Puts the knob back at the start position. Not a turn, so it doesn't count as speed.
  reset(): void
  // Changes on every reset, so speed tracking can skip the jump.
  getResets(): number
  setSmoothing(smoothing: number): void
  isDragging(): boolean
}

export function setupCrank(container: HTMLElement): Crank {
  container.innerHTML = `
    <svg id="crank" viewBox="0 0 ${SIZE} ${SIZE}" aria-label="Hand crank">
      <circle class="crank-track" cx="${CENTER}" cy="${CENTER}" r="${TRACK_RADIUS}" />
      <circle class="crank-knob" r="${KNOB_RADIUS}" />
    </svg>
  `
  const svg = container.querySelector<SVGSVGElement>('#crank')!
  const knob = svg.querySelector<SVGCircleElement>('.crank-knob')!

  let angle = START_ANGLE
  let resets = 0
  let updatedAt = performance.now()
  let dragging = false
  let smoothing = 0
  // Where the pointer is, while the knob is still catching up to it.
  let target: number | undefined
  let lastFrame = performance.now()

  const setAngle = (radians: number, time = performance.now()) => {
    angle = radians
    updatedAt = time
    knob.setAttribute('cx', String(CENTER + TRACK_RADIUS * Math.cos(radians)))
    knob.setAttribute('cy', String(CENTER + TRACK_RADIUS * Math.sin(radians)))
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

  setAngle(angle)

  return {
    getAngle: () => angle,
    setAngle,
    reset() {
      target = undefined
      resets++
      setAngle(START_ANGLE)
    },
    getResets: () => resets,
    getUpdatedAt: () => updatedAt,
    // Also true while the knob is still catching up to the pointer, so the motor stays out of it.
    isDragging: () => dragging || target !== undefined,
    setSmoothing: (value) => (smoothing = value),
  }
}
