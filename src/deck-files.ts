import type { Deck } from './engine/deck.ts'
import { deleteFile, loadFiles, saveFile, type Slot, type StoredFile } from './storage.ts'

const EXTENSIONS: Record<string, Slot> = {
  mp3: 'audio',
  wav: 'audio',
  mid: 'midi',
  midi: 'midi',
}
const LIMITS: Record<Slot, number> = { audio: 4, midi: 1 }
// In the order they are listed: audio first, then MIDI.
const SLOTS = ['audio', 'midi'] as const

function slotOf(file: File): Slot | undefined {
  return EXTENSIONS[file.name.split('.').pop()?.toLowerCase() ?? '']
}

export interface DeckFiles {
  // Every stored file, audio first.
  list(): { slot: Slot; file: StoredFile }[]
  // Whether no more files of any type fit.
  isFull(): boolean
  // Sorts each file by type and adds it until its type is full; a file with a name already stored replaces
  // it. Files of other types are ignored.
  add(files: Iterable<File>): Promise<void>
  remove(slot: Slot, name: string): Promise<void>
  // Loads the deck's stored files into its players.
  restore(): Promise<void>
  // Calls `listener` whenever the stored files change.
  onChange(listener: () => void): void
}

// A deck's files: up to 4 audio files and 1 MIDI file, stored in IndexedDB and loaded into its players.
export function createDeckFiles(index: number, deck: Deck): DeckFiles {
  // Files currently stored in each slot, kept in step by refresh.
  const stored: Record<Slot, StoredFile[]> = { audio: [], midi: [] }
  const listeners: (() => void)[] = []
  const isFull = (slot: Slot) => stored[slot].length >= LIMITS[slot]

  const refresh = async (slot: Slot) => {
    stored[slot] = await loadFiles(index, slot)
    listeners.forEach((listener) => listener())
  }

  const play = (slot: Slot, file: StoredFile) => {
    if (slot === 'audio') void deck.audio.add(file.name, file.blob).catch(() => alert(`Could not decode ${file.name}.`))
    else void deck.midi.load(file.blob).catch(() => alert('Could not read that MIDI file.'))
  }

  return {
    list: () => SLOTS.flatMap((slot) => stored[slot].map((file) => ({ slot, file }))),
    isFull: () => SLOTS.every(isFull),
    async add(files) {
      for (const file of files) {
        const slot = slotOf(file)
        if (!slot) continue
        if (isFull(slot) && !stored[slot].some((f) => f.name === file.name)) continue
        await saveFile(index, slot, file)
        play(slot, { name: file.name, blob: file })
        await refresh(slot)
      }
    },
    async remove(slot, name) {
      await deleteFile(index, slot, name)
      if (slot === 'audio') deck.audio.remove(name)
      else void deck.midi.load(undefined)
      await refresh(slot)
    },
    async restore() {
      for (const slot of SLOTS) {
        for (const file of await loadFiles(index, slot)) play(slot, file)
        await refresh(slot)
      }
    },
    onChange: (listener) => void listeners.push(listener),
  }
}
