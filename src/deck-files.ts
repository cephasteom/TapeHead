import type { Deck } from './engine/deck.ts'
import { deleteFile, hashOf, loadFiles, saveFile, type Slot, type StoredFile } from './storage.ts'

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

// A file and its contents' hash (see storage.ts), which tells whether two are the same.
export interface HashedFile {
  slot: Slot
  name: string
  hash: string
  blob: Blob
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
  // Every stored file with its hash, once any change under way is done.
  snapshot(): Promise<HashedFile[]>
  // Swaps the deck's files for these, settling once the new ones are loaded. Files already loaded play on untouched.
  replace(files: HashedFile[]): Promise<void>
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

  // Settles once the file is loaded into its player, or has failed to.
  const play = (slot: Slot, file: StoredFile) =>
    slot === 'audio'
      ? deck.audio.add(file.name, file.blob).catch(() => alert(`Could not decode ${file.name}.`))
      : deck.midi.load(file.blob).catch(() => alert('Could not read that MIDI file.'))

  // Changes run one after another, so that none sees another's half done.
  let queue: Promise<unknown> = Promise.resolve()
  const inTurn = <T>(task: () => Promise<T>): Promise<T> => {
    const result = queue.then(task)
    queue = result.catch(() => {})
    return result
  }

  const list = () => SLOTS.flatMap((slot) => stored[slot].map((file) => ({ slot, file })))
  const hashed = () =>
    Promise.all(
      list().map(async ({ slot, file: { name, blob, hash } }): Promise<HashedFile> => ({ slot, name, blob, hash: hash ?? (await hashOf(blob)) })),
    )
  const unload = async (slot: Slot, name: string) => {
    await deleteFile(index, slot, name)
    if (slot === 'audio') deck.audio.remove(name)
    else void deck.midi.load(undefined)
  }

  return {
    list,
    isFull: () => SLOTS.every(isFull),
    add: (files) => {
      // Read now, as a file input's list empties once it is reset.
      const added = Array.from(files)
      return inTurn(async () => {
        for (const file of added) {
          const slot = slotOf(file)
          if (!slot) continue
          if (isFull(slot) && !stored[slot].some((f) => f.name === file.name)) continue
          await saveFile(index, slot, file.name, file)
          void play(slot, { name: file.name, blob: file })
          await refresh(slot)
        }
      })
    },
    remove: (slot, name) =>
      inTurn(async () => {
        await unload(slot, name)
        await refresh(slot)
      }),
    snapshot: () => inTurn(hashed),
    replace: (files) =>
      inTurn(async () => {
        const current = await hashed()
        const includes = (list: HashedFile[], file: HashedFile) =>
          list.some((other) => other.slot === file.slot && other.name === file.name && other.hash === file.hash)
        for (const file of current) if (!includes(files, file)) await unload(file.slot, file.name)
        const loading: Promise<void>[] = []
        for (const file of files) {
          if (includes(current, file)) continue
          await saveFile(index, file.slot, file.name, file.blob, file.hash)
          loading.push(play(file.slot, file))
        }
        for (const slot of SLOTS) await refresh(slot)
        await Promise.all(loading)
      }),
    restore: () =>
      inTurn(async () => {
        for (const slot of SLOTS) {
          for (const file of await loadFiles(index, slot)) void play(slot, file)
          await refresh(slot)
        }
      }),
    onChange: (listener) => void listeners.push(listener),
  }
}
