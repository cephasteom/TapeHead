import type { Deck } from '../engine/deck.ts'
import type { Mixer } from '../engine/mixer.ts'

// What the transport buttons do. A command's name is also its button's class (on a deck) or id suffix
// (master-<name>), and the keyboard runs the same commands.
export const COMMANDS = ['to-start', 'rewind', 'play', 'fast-forward', 'mute', 'lo', 'mid', 'hi', 'loop', 'clear-loop'] as const
export type Command = (typeof COMMANDS)[number]

export function runDeckCommand(deck: Deck, command: Command) {
  switch (command) {
    case 'to-start': return deck.reset()
    case 'rewind': return deck.stepWind(-1)
    case 'play': return deck.togglePlaying()
    case 'fast-forward': return deck.stepWind(1)
    case 'mute': return deck.setMuted(!deck.isMuted())
    case 'lo':
    case 'mid':
    case 'hi': return deck.setBand(command, !deck.isBandOn(command))
    case 'loop': return deck.toggleLoop()
    case 'clear-loop': return deck.clearLoop()
  }
}

export function runMasterCommand(mixer: Mixer, command: Command) {
  switch (command) {
    case 'to-start': return mixer.reset()
    case 'rewind': return mixer.stepWind(-1)
    case 'play': return mixer.togglePlaying()
    case 'fast-forward': return mixer.stepWind(1)
    case 'mute': return mixer.toggleMuted()
    case 'lo':
    case 'mid':
    case 'hi': return mixer.toggleBand(command)
    case 'loop': return mixer.toggleLoop()
    case 'clear-loop': return mixer.clearLoop()
  }
}
