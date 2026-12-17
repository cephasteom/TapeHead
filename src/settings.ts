// Every localStorage key the app uses is built here (bar default-audio.ts's first-visit flags). The strings must never change, or visitors lose what
// they saved. The first deck's keys carry no deck marker, as they predate there being several decks.

import type { Slot } from './storage.ts'

// Marks a per-deck setting key: '' for the first deck, ':2' for the second.
const deckSuffix = (deck: number) => (deck === 0 ? '' : `:${deck + 1}`)

// Prefixes a deck's stored files (and their volumes): '' for the first deck, 'deck2:' for the second.
export const deckFilePrefix = (deck: number) => (deck === 0 ? '' : `deck${deck + 1}:`)

export const keys = {
  // A slider's value; `deck` is left out for sliders that aren't a deck's.
  slider: (name: string, deck?: number) => `slider:${name}${deck === undefined ? '' : deckSuffix(deck)}`,
  // A dropdown's choice; `deck` is left out for dropdowns that aren't a deck's.
  select: (name: string, deck?: number) => `select:${name}${deck === undefined ? '' : deckSuffix(deck)}`,
  // Which of a deck's Files, Controls and Routing panels is open.
  openPanel: (deck: number) => `open-panel${deckSuffix(deck)}`,
  // One file's volume within its deck.
  fileVolume: (deck: number, slot: Slot, fileName: string) => `volume:${deckFilePrefix(deck)}${slot}:${fileName}`,
  // Whether the master Routing section was expanded, from before masterOpenPanel replaced it; read
  // only to open Routing on the first visit since.
  deviceSettingsOpen: 'device-settings:open',
  // Which master panel is open: Routing or none (older visits may have saved the since removed Controls).
  masterOpenPanel: 'master-open-panel',
  // How many decks are in use.
  deckCount: 'deck-count',
}

export interface Setting {
  get(): string | null
  set(value: string): void
}

export function setting(key: string): Setting {
  return {
    get: () => localStorage.getItem(key),
    set: (value) => localStorage.setItem(key, value),
  }
}
