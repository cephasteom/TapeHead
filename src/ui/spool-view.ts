import { onFrame } from '../engine/clock.ts'
import type { Spool } from '../engine/spool.ts'

const SIZE = 200
const CENTER = SIZE / 2
const TRACK_RADIUS = 80
const KNOB_RADIUS = 14
// The tail behind a moving knob shows where it was this long ago, standing in for motion blur.
const TAIL_SECONDS = 0.08
// Longest the tail can get, in radians.
const MAX_TAIL = Math.PI / 2
// The tail is drawn as this many arc pieces, fading out toward its end.
const TAIL_SEGMENTS = 12
// Opacity of the tail piece next to the knob.
const TAIL_OPACITY = 0.45

// Draws the spool as a circular track with a knob that can be dragged round it, redrawn every frame.
export function mountSpoolView(container: HTMLElement, spool: Spool) {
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

  const point = (radians: number) =>
    `${(CENTER + TRACK_RADIUS * Math.cos(radians)).toFixed(2)} ${(CENTER + TRACK_RADIUS * Math.sin(radians)).toFixed(2)}`

  // Lays the tail along the track behind the knob, ending under it, so the two always move together.
  const drawTail = (angle: number) => {
    const length = Math.max(-MAX_TAIL, Math.min(MAX_TAIL, spool.getVelocity() * TAIL_SECONDS))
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

  const draw = () => {
    const angle = spool.getAngle()
    knob.setAttribute('cx', String(CENTER + TRACK_RADIUS * Math.cos(angle)))
    knob.setAttribute('cy', String(CENTER + TRACK_RADIUS * Math.sin(angle)))
    drawTail(angle)
  }

  // The pointer's angle round the spool's centre.
  const pointerAngle = (event: PointerEvent) => {
    const rect = svg.getBoundingClientRect()
    return Math.atan2(event.clientY - (rect.top + rect.height / 2), event.clientX - (rect.left + rect.width / 2))
  }

  knob.addEventListener('pointerdown', (event) => {
    knob.setPointerCapture(event.pointerId)
    spool.grab()
    knob.classList.add('active')
  })
  knob.addEventListener('pointermove', (event) => {
    if (knob.hasPointerCapture(event.pointerId)) spool.dragTo(pointerAngle(event), event.timeStamp)
  })
  const release = () => {
    spool.release()
    knob.classList.remove('active')
  }
  knob.addEventListener('pointerup', release)
  knob.addEventListener('pointercancel', release)

  draw()
  onFrame(draw)
}
