import type { Command } from './commands.ts'

// Every key and MIDI controller the app responds to, and the hover text describing them.

// Keyboard, by physical key so it holds on any layout. Each reel has a block of keys four columns wide, reel 1's
// at the left edge and reels 2 and 3 moved along to the right: the number row is its transport buttons (1-4,
// 5-8, 9-=), the top row its Mute, Lo, Mid and Hi (Q-R, T-I, O-]), the home row its Loop and Clear (A-S, G-H,
// L-;) and the bottom row opens its Files, Controls and Routing panels (Z-C, B-M, ,-/). Shift with reel 1's
// keys acts on every reel, as the master buttons do; Space plays or pauses every reel.
type PerReel = [reel1: string, reel2: string, reel3: string]
export const COMMAND_KEYS: Record<Command, PerReel> = {
  'to-start': ['Digit1', 'Digit5', 'Digit9'],
  rewind: ['Digit2', 'Digit6', 'Digit0'],
  play: ['Digit3', 'Digit7', 'Minus'],
  'fast-forward': ['Digit4', 'Digit8', 'Equal'],
  mute: ['KeyQ', 'KeyT', 'KeyO'],
  lo: ['KeyW', 'KeyY', 'KeyP'],
  mid: ['KeyE', 'KeyU', 'BracketLeft'],
  hi: ['KeyR', 'KeyI', 'BracketRight'],
  loop: ['KeyA', 'KeyG', 'KeyL'],
  'clear-loop': ['KeyS', 'KeyH', 'Semicolon'],
}

// Pressing the key of the open panel closes it, as clicking its button does.
export const PANELS = ['files', 'controls', 'routing'] as const
export type Panel = (typeof PANELS)[number]
export const PANEL_KEYS: Record<Panel, PerReel> = {
  files: ['KeyZ', 'KeyB', 'Comma'],
  controls: ['KeyX', 'KeyN', 'Period'],
  routing: ['KeyC', 'KeyM', 'Slash'],
}

// A deck's Controls faders, in the order they appear: Volume, then the faders that run in a block per reel.
export const BLOCK_FADERS = ['tape', 'speed', 'flutter', 'smoothing'] as const
export const FADERS = ['volume', ...BLOCK_FADERS] as const
export type Fader = (typeof FADERS)[number]

// MIDI controllers drive the sliders only: CC0 is the master Volume, CC1-3 are reels 1-3's Volume, CC4-7 reel 1's
// Tape, Speed, Flutter and Smooth, CC8-11 reel 2's, CC12-15 reel 3's and CC16 the master Speed. Pitch bend brakes
// or pushes every spool.
export const MASTER_VOLUME_CONTROLLER = 0
export const MASTER_SPEED_CONTROLLER = 16
const FIRST_VOLUME_CONTROLLER = 1
const FIRST_BLOCK_CONTROLLER = 4
const REELS = 3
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
const PUNCTUATION: Record<string, string> = {
  Comma: ',', Period: '.', Semicolon: ';', Slash: '/', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']',
}
const keyName = (code: string) => PUNCTUATION[code] ?? code.replace(/^(Key|Digit)/, '')
export const deckKeyLabel = (command: Command, deck: number) => `Key: ${keyName(COMMAND_KEYS[command][deck])}`
export const panelKeyLabel = (panel: Panel, deck: number) => `Key: ${keyName(PANEL_KEYS[panel][deck])}`
export function masterKeyLabel(command: Command) {
  const shifted = `Shift+${keyName(COMMAND_KEYS[command][0])}`
  return command === 'play' ? `Keys: Space, ${shifted}` : `Key: ${shifted}`
}
export const controllerLabel = (controller: number) => `MIDI CC ${controller}`
