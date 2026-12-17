import type { Band } from './audio/player.ts'
import type { Deck } from './deck.ts'
import { nextWind, type Wind } from './motor.ts'

// The master controls: each acts on every deck at once, and reads as on when every deck agrees.
export interface Mixer {
  // The decks in use, the first `count` of those the mixer was made with.
  readonly decks: Deck[]
  // Puts the first `count` decks in use. Decks taken out of use are stopped and silenced, keeping their files
  // and settings for when they are put back.
  setDeckCount(count: number): void
  // Calls `listener` whenever any deck changes, or the decks in use do.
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
  // A pitch bend, -1 to 1, applied to every deck.
  setBend(bend: number): void
  // The master Volume, scaling every deck's own (decks out of use too, so they keep it when put back).
  setVolume(volume: number): void
  // The master Speed, scaling every deck's own (decks out of use too, so they keep it when put back).
  setSpeed(speed: number): void
}

export function createMixer(allDecks: Deck[]): Mixer {
  let decks = allDecks
  const listeners: (() => void)[] = []
  const changed = () => listeners.forEach((listener) => listener())
  allDecks.forEach((deck) => deck.onChange(changed))
  // Out-of-use decks get no level at all.
  const applyInUse = () => allDecks.forEach((deck, i) => deck.setInUse(i < decks.length))
  const getWind = (): Wind => {
    const wind = decks[0].getWind()
    return decks.every((deck) => deck.getWind() === wind) ? wind : 0
  }
  const isMarkingLoop = () => decks.every((deck) => deck.isMarkingLoop())
  const isMuted = () => decks.every((deck) => deck.isMuted())

  return {
    get decks() {
      return decks
    },
    setDeckCount(count) {
      decks = allDecks.slice(0, Math.max(1, Math.min(count, allDecks.length)))
      for (const deck of allDecks.slice(decks.length)) deck.setPlaying(false)
      applyInUse()
      changed()
    },
    onChange: (listener) => void listeners.push(listener),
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
    setBend: (bend) => decks.forEach((deck) => deck.setBend(bend)),
    setVolume: (volume) => allDecks.forEach((deck) => deck.setMasterVolume(volume)),
    setSpeed: (speed) => allDecks.forEach((deck) => deck.setMasterSpeed(speed)),
  }
}
