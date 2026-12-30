import type { Fader } from './controls/mappings.ts'
import type { HashedFile } from './deck-files.ts'
import type { Band } from './engine/audio/player.ts'
import type { DeckLoop } from './engine/deck.ts'
import { openDb, PRESET_FILES, PRESETS, type Slot } from './storage.ts'
import type { Route } from './ui/routing.ts'

// Each deck's saved states, and the master's (each holding every reel's), numbered from 1. Each refers to its files
// by hash; the files themselves are stored once, however many states (on any deck or the master) use them, and
// deleted along with the last state that does.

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

// The master's saved state: the master Volume, and the state of each reel in use, in order.
export interface MasterPreset {
  volume: number
  decks: Preset[]
}

// Whose states: a deck's (by index, from 0) or the master's.
export type Owner = number | 'master'

type Stored = Pick<Preset, 'files'> | { decks: Pick<Preset, 'files'>[] }

const keyOf = (owner: Owner, number: number) => `${owner}:${number}`

// The files a stored state refers to, a master state's through its reels.
const filesOf = (state: Stored): PresetFile[] => ('decks' in state ? state.decks.flatMap(filesOf) : state.files)

// The stored files (by hash) that no preset refers to.
export function unreferenced(hashes: string[], presets: Stored[]): string[] {
  const used = new Set(presets.flatMap((preset) => filesOf(preset).map((file) => file.hash)))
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
  const all: Stored[] = await done(presets.getAll())
  const hashes = (await done(files.getAllKeys())) as string[]
  for (const hash of unreferenced(hashes, all)) files.delete(hash)
}

// The numbers of a deck's, or the master's, saved states.
export async function listPresets(owner: Owner): Promise<number[]> {
  const keys = (await transact('readonly', (presets) => done(presets.getAllKeys()))) as string[]
  return keys
    .map((key) => key.split(':'))
    .filter(([of]) => of === String(owner))
    .map(([, number]) => Number(number))
}

// Saves a state over any already there; `files` holds the contents of each file it refers to.
export async function savePreset(owner: 'master', number: number, preset: MasterPreset, files: HashedFile[]): Promise<void>
export async function savePreset(owner: number, number: number, preset: Preset, files: HashedFile[]): Promise<void>
export async function savePreset(owner: Owner, number: number, preset: Preset | MasterPreset, files: HashedFile[]): Promise<void> {
  await transact('readwrite', async (presets, stored) => {
    presets.put(preset, keyOf(owner, number))
    const held = new Set(await done(stored.getAllKeys()))
    for (const { hash, blob } of files) if (!held.has(hash)) stored.put(blob, hash)
    await deleteUnreferenced(presets, stored)
  })
}

// A saved state and the contents of its files by hash, or undefined if there is none.
export async function loadPreset(owner: 'master', number: number): Promise<{ preset: MasterPreset; blobs: Map<string, Blob> } | undefined>
export async function loadPreset(owner: number, number: number): Promise<{ preset: Preset; blobs: Map<string, Blob> } | undefined>
export async function loadPreset(owner: Owner, number: number): Promise<{ preset: Preset | MasterPreset; blobs: Map<string, Blob> } | undefined> {
  return transact('readonly', async (presets, stored) => {
    const preset: Preset | MasterPreset | undefined = await done(presets.get(keyOf(owner, number)))
    if (!preset) return undefined
    const blobs = new Map<string, Blob>()
    for (const { hash } of filesOf(preset)) {
      const blob: Blob | undefined = await done(stored.get(hash))
      if (blob) blobs.set(hash, blob)
    }
    return { preset, blobs }
  })
}

export async function deletePreset(owner: Owner, number: number): Promise<void> {
  await transact('readwrite', async (presets, stored) => {
    presets.delete(keyOf(owner, number))
    await deleteUnreferenced(presets, stored)
  })
}
