// How long the pointer must rest on an element before its tooltip shows.
const DELAY_MS = 1000
// Gap between the element and its tooltip, and the least distance kept from the window's edges.
const GAP = 6

// Shows a tooltip for any element with a `data-tip` (what it does) and/or `data-mapping` (its keys or MIDI
// controller) once the pointer has rested on it for a second. One tooltip serves the whole page, so
// elements can gain or change these attributes at any time. Pressing hides it until the pointer moves to
// another element, so it never covers a slider being dragged.
export function setupTooltips() {
  const tip = document.createElement('div')
  tip.className = 'tooltip'
  tip.setAttribute('role', 'tooltip')
  tip.hidden = true
  document.body.append(tip)

  let timer: number | undefined
  let current: HTMLElement | undefined

  const hide = () => {
    clearTimeout(timer)
    tip.hidden = true
  }

  const show = (target: HTMLElement) => {
    const lines = [target.dataset.tip, target.dataset.mapping].filter((line) => line)
    if (lines.length === 0 || !target.isConnected) return
    tip.replaceChildren(
      ...lines.map((line, i) => {
        const row = document.createElement('div')
        row.textContent = line!
        if (i > 0 || !target.dataset.tip) row.className = 'tooltip-mapping'
        return row
      }),
    )
    tip.hidden = false
    // Centred below the element, or above it when there is no room below, and kept inside the window.
    const box = target.getBoundingClientRect()
    const { width, height } = tip.getBoundingClientRect()
    const left = Math.min(Math.max(box.left + box.width / 2 - width / 2, GAP), innerWidth - width - GAP)
    const below = box.bottom + GAP
    const top = below + height > innerHeight - GAP ? box.top - height - GAP : below
    tip.style.left = `${left}px`
    tip.style.top = `${top}px`
  }

  document.addEventListener('pointerover', (event) => {
    // Touch has no hover, and a long press already means something else.
    if (event.pointerType === 'touch') return
    const target =
      event.target instanceof Element
        ? (event.target.closest<HTMLElement>('[data-tip], [data-mapping]') ?? undefined)
        : undefined
    if (target === current) return
    hide()
    current = target
    if (target) timer = window.setTimeout(() => show(target), DELAY_MS)
  })
  document.addEventListener('pointerout', (event) => {
    // Leaving the window altogether.
    if (event.relatedTarget === null) {
      hide()
      current = undefined
    }
  })
  document.addEventListener('pointerdown', hide)
  document.addEventListener('keydown', hide)
  addEventListener('scroll', hide, true)
}
