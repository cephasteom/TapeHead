import type { Mixer } from '../engine/mixer.ts'
import { keys, setting } from '../settings.ts'

const DEFAULT_COUNT = 1
// The page's widest (in rem) with 1, 2 and 3 decks...
const MAX_WIDTHS = [50, 77.5, 90]
// ...and how far below that the window can shrink before the intro stacks above the decks (85rem with 3 decks).
const STACK_RATIO = 85 / 90
// Windows this narrow (mobile; the same breakpoint as styles/responsive.css) get one deck and no + or -.
const MOBILE = '(max-width: 768px)'

// The + and - buttons in the top right of the last deck in use: + puts the next deck in use to its right,
// - takes that last deck out. The count is remembered, and starts at one deck. With a single deck the master
// controls are hidden, as the deck's own do the same. The page's width, and the window widths at which it fills
// the window and stacks, follow the number of decks. On mobile there is only ever the first deck; the remembered
// count comes back once the window is wide enough.
export function mountDeckCountButtons(app: HTMLElement, containers: HTMLElement[], mixer: Mixer) {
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
  // The count chosen with + and -, whatever the window allows.
  let chosen = Math.max(1, Math.min(Number(saved.get() ?? DEFAULT_COUNT) || DEFAULT_COUNT, max))

  const show = () => {
    const count = mobile.matches ? 1 : chosen
    mixer.setDeckCount(count)
    containers.forEach((container, i) => (container.hidden = i >= count))
    containers[count - 1].append(buttons)
    buttons.hidden = mobile.matches
    remove.hidden = count === 1
    add.hidden = count === max
    fitPage(count)
    app.classList.toggle('single-deck', count === 1)
  }
  const choose = (count: number) => {
    chosen = count
    saved.set(String(count))
    show()
  }

  remove.addEventListener('click', () => choose(chosen - 1))
  add.addEventListener('click', () => choose(chosen + 1))
  mobile.addEventListener('change', show)
  show()
}
