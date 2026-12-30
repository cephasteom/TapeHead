import type { Mixer } from '../engine/mixer.ts'
import { keys, setting } from '../settings.ts'

// The page's widest (in rem) with 1 to 6 decks; from 3 on, the intro and each deck get 22.5rem...
const MAX_WIDTHS = [50, 77.5, 90, 112.5, 135, 157.5]
// ...and how far below that the window can shrink before the intro stacks above the decks (85rem with 3 decks).
const STACK_RATIO = 85 / 90
// Windows this narrow (mobile; the same breakpoint as styles/responsive.css) get one deck and no + or -...
const MOBILE = '(max-width: 768px)'
// ...and these (tablet) at most two, as a third would sit alone on a row below the other two.
const TABLET = '(max-width: 64rem)'
const TABLET_MAX = 2
// Anything wider takes three, and each deck past those needs a window wide enough to keep the intro beside them all:
// 106.25rem (1700px) for 4, 127.5rem (2040px) for 5 and 148.75rem (2380px) for 6.
const WIDE_MIN = 3
// Until a count is chosen, windows wider than tablet start with two decks, narrower ones with one.
const DEFAULT_COUNT_WIDE = 2

// The + and - buttons in the top right of the last deck in use: + puts the next deck in use to its right,
// - takes that last deck out. The count is remembered, and starts at two decks on a window wider than tablet, one
// otherwise. With a single deck the master controls are hidden, as the deck's own do the same. The page's width,
// and the window widths at which it fills the window and stacks, follow the number of decks. On mobile there is
// only ever the first deck, on tablet at most two, and beyond that as many as fit beside the intro; the remembered
// count comes back once the window is wide enough. Returns a function choosing the count, as the buttons do.
export function mountDeckCountButtons(app: HTMLElement, containers: HTMLElement[], mixer: Mixer): (count: number) => void {
  const max = containers.length
  const saved = setting(keys.deckCount)

  const buttons = document.createElement('div')
  buttons.className = 'deck-count'
  buttons.innerHTML = `
    <button type="button" class="remove-deck" aria-label="Remove this reel" data-tip="Remove this reel">−</button>
    <button type="button" class="add-deck" aria-label="Add a reel" data-tip="Add a reel">+</button>
  `
  const remove = buttons.querySelector<HTMLButtonElement>('.remove-deck')!
  const add = buttons.querySelector<HTMLButtonElement>('.add-deck')!

  const root = document.documentElement
  // Media queries can't read CSS variables, so the window widths are watched here, for the current count.
  let unwatch = () => {}
  const watchWidth = (rem: number, className: string) => {
    const query = matchMedia(`(max-width: ${rem}rem)`)
    const apply = () => root.classList.toggle(className, query.matches)
    apply()
    query.addEventListener('change', apply)
    return () => query.removeEventListener('change', apply)
  }
  const fitPage = (count: number) => {
    const width = MAX_WIDTHS[count - 1]
    unwatch()
    root.style.setProperty('--deck-count', String(count))
    root.style.setProperty('--max-width', `${width}rem`)
    const unwatchFills = watchWidth(width, 'fills-window')
    const unwatchStacked = watchWidth(width * STACK_RATIO, 'stacked')
    unwatch = () => {
      unwatchFills()
      unwatchStacked()
    }
  }

  const mobile = matchMedia(MOBILE)
  const tablet = matchMedia(TABLET)
  // One for each deck past WIDE_MIN, matching while the window has room for it.
  const roomFor = Array.from({ length: Math.max(0, max - WIDE_MIN) }, (_, i) =>
    matchMedia(`(min-width: ${MAX_WIDTHS[WIDE_MIN + i] * STACK_RATIO}rem)`),
  )
  const allowedCount = () => {
    if (mobile.matches) return 1
    if (tablet.matches) return Math.min(TABLET_MAX, max)
    return Math.min(WIDE_MIN, max) + roomFor.filter((query) => query.matches).length
  }
  // The count chosen with + and -, whatever the window allows.
  const defaultCount = tablet.matches ? 1 : Math.min(DEFAULT_COUNT_WIDE, max)
  let chosen = Math.max(1, Math.min(Number(saved.get() ?? defaultCount) || defaultCount, max))

  // The count on screen.
  let count = chosen

  const show = () => {
    const allowed = allowedCount()
    count = Math.min(chosen, allowed)
    mixer.setDeckCount(count)
    containers.forEach((container, i) => (container.hidden = i >= count))
    containers[count - 1].append(buttons)
    buttons.hidden = mobile.matches
    remove.hidden = count === 1
    add.hidden = count === allowed
    fitPage(count)
    app.classList.toggle('single-deck', count === 1)
  }
  const choose = (count: number) => {
    chosen = Math.max(1, Math.min(count, max))
    saved.set(String(count))
    show()
  }

  // From the count on screen, which on a narrow window may be less than the one chosen.
  remove.addEventListener('click', () => choose(count - 1))
  add.addEventListener('click', () => choose(count + 1))
  for (const query of [mobile, tablet, ...roomFor]) query.addEventListener('change', show)
  show()
  return choose
}
