import type { Command } from './commands.ts'

// Every key and MIDI controller the app responds to, and the hover text describing them.

// Keyboard, by physical key so it holds on any layout. Each reel has a hand: the top row mirrors its
// transport buttons left to right, the home row below mirrors its Loop and Clear. Shift with any of them
// acts on every reel, as the master buttons do; Space plays or pauses every reel.
export const COMMAND_KEYS: Record<Command, [reel1: string, reel2: string]> = {
  'to-start': ['KeyQ', 'KeyY'],
  rewind: ['KeyW', 'KeyU'],
  play: ['KeyE', 'KeyI'],
  'fast-forward': ['KeyR', 'KeyO'],
  mute: ['KeyT', 'KeyP'],
  loop: ['KeyA', 'KeyH'],
  'clear-loop': ['KeyS', 'KeyJ'],
}

// The number row opens a deck's panels: 1-3 reel 1's Files, Controls and Routing, 4-6 reel 2's. Pressing
// the key of the open panel closes it, as clicking its button does.
export const PANELS = ['files', 'controls', 'routing'] as const
export type Panel = (typeof PANELS)[number]
export const PANEL_KEYS: Record<Panel, [reel1: string, reel2: string]> = {
  files: ['Digit1', 'Digit4'],
  controls: ['Digit2', 'Digit5'],
  routing: ['Digit3', 'Digit6'],
}

// A deck's Controls faders, in the order they appear: Volume, then the faders that run in a block per reel.
export const BLOCK_FADERS = ['tape', 'speed', 'flutter', 'smoothing'] as const
export const FADERS = ['volume', ...BLOCK_FADERS] as const
export type Fader = (typeof FADERS)[number]

// MIDI controllers drive the sliders only: CC0 is the crossfader, CC1-2 reel 1's and reel 2's Volume,
// CC4-7 reel 1's Tape, Speed, Flutter and Smooth, and CC8-11 reel 2's. Pitch bend brakes or pushes every spool.
export const CROSSFADE_CONTROLLER = 0
const FIRST_VOLUME_CONTROLLER = 1
const FIRST_BLOCK_CONTROLLER = 4
const REELS = 2
const LAST_BLOCK_CONTROLLER = FIRST_BLOCK_CONTROLLER + REELS * BLOCK_FADERS.length - 1

export function faderController(deck: number, fader: Fader) {
  if (fader === 'volume') return FIRST_VOLUME_CONTROLLER + deck
  return FIRST_BLOCK_CONTROLLER + deck * BLOCK_FADERS.length + BLOCK_FADERS.indexOf(fader)
}

// Which deck and fader a controller moves, if any.
export function faderOf(controller: number): { deck: number; fader: Fader } | undefined {
  if (controller >= FIRST_VOLUME_CONTROLLER && controller < FIRST_VOLUME_CONTROLLER + REELS) {
    return { deck: controller - FIRST_VOLUME_CONTROLLER, fader: 'volume' }
  }
  if (controller < FIRST_BLOCK_CONTROLLER || controller > LAST_BLOCK_CONTROLLER) return undefined
  const offset = controller - FIRST_BLOCK_CONTROLLER
  return { deck: Math.floor(offset / BLOCK_FADERS.length), fader: BLOCK_FADERS[offset % BLOCK_FADERS.length] }
}

// Hover text naming a control's mapping.
const keyName = (code: string) => code.replace(/^(Key|Digit)/, '')
export const deckKeyLabel = (command: Command, deck: number) => `Key: ${keyName(COMMAND_KEYS[command][deck])}`
export const panelKeyLabel = (panel: Panel, deck: number) => `Key: ${keyName(PANEL_KEYS[panel][deck])}`
export function masterKeyLabel(command: Command) {
  const keys = COMMAND_KEYS[command].map((code) => `Shift+${keyName(code)}`)
  if (command === 'play') keys.unshift('Space')
  return `Keys: ${keys.join(', ')}`
}
export const controllerLabel = (controller: number) => `MIDI CC ${controller}`
