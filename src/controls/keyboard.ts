import type { Mixer } from '../engine/mixer.ts'
import { COMMANDS, runDeckCommand, runMasterCommand, type Command } from './commands.ts'
import { COMMAND_KEYS, KEY_BLOCKS, PANEL_KEYS, PANELS, type Panel } from './mappings.ts'

const keyCommands = new Map<string, { command: Command; deck: number }>()
for (const command of COMMANDS) COMMAND_KEYS[command].forEach((code, deck) => keyCommands.set(code, { command, deck }))
const keyPanels = new Map<string, { panel: Panel; deck: number }>()
for (const panel of PANELS) PANEL_KEYS[panel].forEach((code, deck) => keyPanels.set(code, { panel, deck }))

// Runs the keyboard mapping (see mappings.ts) on the decks in use (`mixer.decks`). `onEscape` lets go of focus
// and collapses whatever is open; `togglePanel` opens or closes one of a deck's Files, Controls and Routing panels.
export function setupKeyboard(
  mixer: Mixer,
  onEscape: () => void,
  togglePanel: (deck: number, panel: Panel) => void,
) {
  // An in-place value edit handles its own Escape (cancel) and stops it before it gets here.
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') onEscape()
  })

  // Buttons already activate on space natively, so leave those events alone.
  document.addEventListener('keydown', (event) => {
    if (event.code !== 'Space' || event.repeat) return
    if (event.target instanceof HTMLButtonElement) return
    event.preventDefault()
    mixer.togglePlaying()
  })

  document.addEventListener('keydown', (event) => {
    if (event.repeat || event.ctrlKey || event.metaKey) return
    // Shift is for every reel and Alt for reels 4-6, so together they mean nothing.
    if (event.shiftKey && event.altKey) return
    const target = event.target
    if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement) return
    if (target instanceof HTMLElement && target.isContentEditable) return
    const firstDeck = event.altKey ? KEY_BLOCKS : 0
    const panel = keyPanels.get(event.code)
    if (panel && !event.shiftKey) {
      const index = firstDeck + panel.deck
      if (index >= mixer.decks.length) return
      event.preventDefault()
      togglePanel(index, panel.panel)
      return
    }
    const mapped = keyCommands.get(event.code)
    if (!mapped) return
    const deck = mixer.decks[firstDeck + mapped.deck]
    if (!event.shiftKey && deck) runDeckCommand(deck, mapped.command)
    else if (event.shiftKey && mapped.deck === 0) runMasterCommand(mixer, mapped.command)
    else return
    event.preventDefault()
  })
}
