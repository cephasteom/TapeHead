import type { Fader } from './controls/mappings.ts'
import type { HashedFile } from './deck-files.ts'
import type { Band } from './engine/audio/player.ts'
import type { DeckLoop } from './engine/deck.ts'
import { openDb, PRESET_FILES, PRESETS, type Slot } from './storage.ts'
import type { Route } from './ui/routing.ts'

// A deck's saved states, numbered from 1. Each refers to its files by hash; the files themselves are stored once,
// however many states (on any deck) use them, and deleted along with the last state that does.

// A file a preset refers to, and its volume within the deck.
export interface PresetFile {
  slot: Slot
  name: string
  hash: string
  volume: string
}

export interface Preset {
  faders: Record<Fader, number>
  bands: Record<Band, boolean>
  routing: { audio: Route; midi: Route }
  files: PresetFile[]
  // Left out when no loop was set (and by states saved before loops were).
  loop?: DeckLoop
}

const keyOf = (deck: number, number: number) => `${deck}:${number}`

// The stored files (by hash) that no preset refers to.
export function unreferenced(hashes: string[], presets: Pick<Preset, 'files'>[]): string[] {
  const used = new Set(presets.flatMap((preset) => preset.files.map((file) => file.hash)))
  return hashes.filter((hash) => !used.has(hash))
}

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

// Runs `action` on both stores in one transaction, so a state and its files are always stored or deleted
// together, even with the page closed midway or open twice.
async function transact<T>(
  mode: IDBTransactionMode,
  action: (presets: IDBObjectStore, files: IDBObjectStore) => Promise<T>,
): Promise<T> {
  const db = await openDb()
  try {
    const transaction = db.transaction([PRESETS, PRESET_FILES], mode)
    const finished = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error)
    })
    const [result] = await Promise.all([action(transaction.objectStore(PRESETS), transaction.objectStore(PRESET_FILES)), finished])
    return result
  } finally {
    db.close()
  }
}

async function deleteUnreferenced(presets: IDBObjectStore, files: IDBObjectStore) {
  const all: Preset[] = await done(presets.getAll())
  const hashes = (await done(files.getAllKeys())) as string[]
  for (const hash of unreferenced(hashes, all)) files.delete(hash)
}

// The numbers of a deck's saved states.
export async function listPresets(deck: number): Promise<number[]> {
  const keys = (await transact('readonly', (presets) => done(presets.getAllKeys()))) as string[]
  return keys.map((key) => key.split(':').map(Number)).filter(([of]) => of === deck).map(([, number]) => number)
}

// Saves a state over any already there; `files` holds the contents of each file it refers to.
export async function savePreset(deck: number, number: number, preset: Preset, files: HashedFile[]): Promise<void> {
  await transact('readwrite', async (presets, stored) => {
    presets.put(preset, keyOf(deck, number))
    const held = new Set(await done(stored.getAllKeys()))
    for (const { hash, blob } of files) if (!held.has(hash)) stored.put(blob, hash)
    await deleteUnreferenced(presets, stored)
  })
}

// A saved state and its files, or undefined if there is none.
export async function loadPreset(deck: number, number: number): Promise<{ preset: Preset; files: HashedFile[] } | undefined> {
  return transact('readonly', async (presets, stored) => {
    const preset: Preset | undefined = await done(presets.get(keyOf(deck, number)))
    if (!preset) return undefined
    const files: HashedFile[] = []
    for (const { slot, name, hash } of preset.files) {
      const blob: Blob | undefined = await done(stored.get(hash))
      if (blob) files.push({ slot, name, hash, blob })
    }
    return { preset, files }
  })
}

export async function deletePreset(deck: number, number: number): Promise<void> {
  await transact('readwrite', async (presets, stored) => {
    presets.delete(keyOf(deck, number))
    await deleteUnreferenced(presets, stored)
  })
}
