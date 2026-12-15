import type { Band } from './audio/player.ts'
import type { Deck } from './deck.ts'
import { nextWind, type Wind } from './motor.ts'

// The master controls: each acts on every deck at once, and reads as on when every deck agrees.
export interface Mixer {
  readonly decks: Deck[]
  // Calls `listener` whenever any deck changes.
  onChange(listener: () => void): void
  // Whether any deck is playing: the master Play then reads Pause, as pressing it would pause them all.
  isAnyPlaying(): boolean
  // Plays every deck, or pauses them all if any is playing.
  togglePlaying(): void
  // The wind every deck shares, or 0 when they differ.
  getWind(): Wind
  // Steps every deck's wind together, as a deck's own button does; decks that differ start over at single speed.
  stepWind(direction: -1 | 1): void
  reset(): void
  // Whether every deck is marking a loop; whether every deck has one set; whether any deck has either.
  isMarkingLoop(): boolean
  hasLoop(): boolean
  hasAnyLoop(): boolean
  // Marks the same loop on every deck at once: starts one on each (dropping any loops), or, while every deck
  // is marking one, ends it on each. Each deck marks its own position, as each keeps its own playhead.
  toggleLoop(): void
  clearLoop(): void
  isMuted(): boolean
  // Mutes every deck, or unmutes them all once every one is muted.
  toggleMuted(): void
  // Whether every deck lets a band through.
  isBandOn(band: Band): boolean
  // Cuts a band on every deck, or lets it through on them all once every one cuts it.
  toggleBand(band: Band): void
  // From -1 (first deck only) to 1 (last deck only). The decks sit evenly along the fader, from the first
  // at -1 to the last at 1. At 0 every deck plays at full volume; moving towards one end fades out the decks
  // on the far side of the centre and those between, leaving the decks on the near side untouched.
  setCrossfade(value: number): void
  // A pitch bend, -1 to 1, applied to every deck.
  setBend(bend: number): void
}

// A deck's level for a crossfader `value` (-1 to 1). Each deck plays at full volume from its own place on
// the fader to the centre, and fades out linearly beyond that, reaching silence a full half-fader away.
export function crossfadeGain(value: number, deck: number, deckCount: number) {
  const place = deckCount < 2 ? 0 : -1 + (2 * deck) / (deckCount - 1)
  const beyond = Math.max(0, Math.min(place, 0) - value, value - Math.max(place, 0))
  return Math.max(0, 1 - beyond)
}

export function createMixer(decks: Deck[]): Mixer {
  const getWind = (): Wind => {
    const wind = decks[0].getWind()
    return decks.every((deck) => deck.getWind() === wind) ? wind : 0
  }
  const isMarkingLoop = () => decks.every((deck) => deck.isMarkingLoop())
  const isMuted = () => decks.every((deck) => deck.isMuted())

  return {
    decks,
    onChange: (listener) => decks.forEach((deck) => deck.onChange(listener)),
    isAnyPlaying: () => decks.some((deck) => deck.isPlaying()),
    togglePlaying() {
      const playing = !decks.some((deck) => deck.isPlaying())
      for (const deck of decks) deck.setPlaying(playing)
    },
    getWind,
    stepWind(direction) {
      const next = nextWind(getWind(), direction)
      for (const deck of decks) deck.setWind(next)
    },
    reset: () => decks.forEach((deck) => deck.reset()),
    isMarkingLoop,
    hasLoop: () => decks.every((deck) => deck.hasLoop()),
    hasAnyLoop: () => decks.some((deck) => deck.isMarkingLoop() || deck.hasLoop()),
    toggleLoop() {
      const ending = isMarkingLoop()
      for (const deck of decks) {
        if (ending) deck.markLoopEnd()
        else deck.markLoopStart()
      }
    },
    clearLoop: () => decks.forEach((deck) => deck.clearLoop()),
    isMuted,
    toggleMuted() {
      const muting = !isMuted()
      for (const deck of decks) deck.setMuted(muting)
    },
    isBandOn: (band) => decks.every((deck) => deck.isBandOn(band)),
    toggleBand(band) {
      const on = !decks.every((deck) => deck.isBandOn(band))
      for (const deck of decks) deck.setBand(band, on)
    },
    setCrossfade(value) {
      decks.forEach((deck, i) => deck.setCrossfadeGain(crossfadeGain(value, i, decks.length)))
    },
    setBend: (bend) => decks.forEach((deck) => deck.setBend(bend)),
  }
}
