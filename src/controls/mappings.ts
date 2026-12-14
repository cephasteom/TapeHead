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

// A deck's Controls faders, in the order their MIDI controllers run.
export const FADERS = ['speed', 'flutter', 'smoothing', 'volume'] as const
export type Fader = (typeof FADERS)[number]

// MIDI controllers drive the sliders only: CC0 is the crossfader, CC4-7 reel 1's Speed, Flutter, Smooth
// and Volume, CC8-11 reel 2's. Pitch bend brakes or pushes every spool.
export const CROSSFADE_CONTROLLER = 0
const FIRST_FADER_CONTROLLER = 4

export const faderController = (deck: number, fader: Fader) => FIRST_FADER_CONTROLLER + deck * FADERS.length + FADERS.indexOf(fader)

// Which deck and fader a controller moves, if any.
export function faderOf(controller: number): { deck: number; fader: Fader } | undefined {
  const offset = controller - FIRST_FADER_CONTROLLER
  if (offset < 0) return undefined
  return { deck: Math.floor(offset / FADERS.length), fader: FADERS[offset % FADERS.length] }
}

// Hover text naming a control's mapping.
const keyName = (code: string) => code.replace(/^Key/, '')
export const deckKeyLabel = (command: Command, deck: number) => `Key: ${keyName(COMMAND_KEYS[command][deck])}`
export function masterKeyLabel(command: Command) {
  const keys = COMMAND_KEYS[command].map((code) => `Shift+${keyName(code)}`)
  if (command === 'play') keys.unshift('Space')
  return `Keys: ${keys.join(', ')}`
}
export const controllerLabel = (controller: number) => `MIDI CC ${controller}`
