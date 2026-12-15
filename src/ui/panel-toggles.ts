import type { Setting } from '../settings.ts'

export interface PanelToggles {
  // Closes whichever panel is open.
  close(): void
  // Opens a panel (by its id less the `${id}-` prefix, e.g. 'files-panel'), or closes it if already open.
  toggle(panel: string): void
}

// Panels that share one space beneath a row of `.toggle` buttons (each naming its panel in aria-controls, as
// `${id}-<name>-panel`): opening one closes the others, and clicking the open one closes it. The open panel is
// remembered in `stored` ('' for none), starting as `initial`.
export function mountPanelToggles(container: HTMLElement, id: string, stored: Setting, initial: string): PanelToggles {
  const toggles = Array.from(container.querySelectorAll<HTMLButtonElement>('.toggle'))
  const panelOf = (toggle: HTMLButtonElement) => toggle.getAttribute('aria-controls')!.slice(id.length + 1)
  const show = (panel: string) => {
    for (const toggle of toggles) {
      const name = panelOf(toggle)
      const open = name === panel
      toggle.setAttribute('aria-expanded', String(open))
      const element = container.querySelector<HTMLElement>(`#${id}-${name}`)!
      element.classList.toggle('open', open)
      element.inert = !open
    }
    stored.set(panel)
  }
  const toggle = (panel: string) => {
    const button = toggles.find((toggle) => panelOf(toggle) === panel)
    show(button?.getAttribute('aria-expanded') === 'true' ? '' : panel)
  }
  for (const button of toggles) button.addEventListener('click', () => toggle(panelOf(button)))
  show(stored.get() ?? initial)
  return { close: () => show(''), toggle }
}
