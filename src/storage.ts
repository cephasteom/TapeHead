import { deckFilePrefix } from './settings.ts'

export type Slot = 'audio' | 'midi'

export interface StoredFile {
  name: string
  blob: Blob
  // When the file was uploaded (ms since epoch); missing on files stored before this was recorded.
  added?: number
  // Identifies the file by its contents (see hashOf); missing on files stored before presets existed.
  hash?: string
}

// A file's contents as a hex SHA-256, so the same file is recognised whatever it is called.
export async function hashOf(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

const DB_NAME = 'musicbox'
const DB_VERSION = 2
// The files loaded on each deck now.
const STORE = 'files'
// Saved reel states (see preset-storage.ts), and the files they refer to, by hash.
export const PRESETS = 'presets'
export const PRESET_FILES = 'preset-files'

// MIDI has a single record, so a new upload replaces it; audio is keyed by file name, so several can coexist.
export function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      for (const name of [STORE, PRESETS, PRESET_FILES]) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name)
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function run<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = action(db.transaction(STORE, mode).objectStore(STORE))
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}

// Each deck's records carry its own key prefix (see deckFilePrefix), counted from 0.
const keyOf = (deck: number, slot: Slot, name: string) =>
  `${deckFilePrefix(deck)}${slot === 'midi' ? 'midi' : `audio:${name}`}`

export async function loadFiles(deck: number, slot: Slot): Promise<StoredFile[]> {
  if (slot === 'midi') {
    const stored = await run<StoredFile | undefined>('readonly', (store) => store.get(keyOf(deck, 'midi', '')))
    return stored ? [stored] : []
  }
  const prefix = keyOf(deck, 'audio', '')
  const files = await run<StoredFile[]>('readonly', (store) =>
    store.getAll(IDBKeyRange.bound(prefix, `${prefix}\uffff`)),
  )
  // Keys sort by name, so reorder by upload time; the sort is stable, so older untimed files stay alphabetical.
  return files.sort((a, b) => (a.added ?? 0) - (b.added ?? 0))
}

// `hash` is the file's, if already known.
export async function saveFile(deck: number, slot: Slot, name: string, blob: Blob, hash?: string): Promise<void> {
  const file: StoredFile = { name, blob, added: Date.now(), hash: hash ?? (await hashOf(blob)) }
  await run('readwrite', (store) => store.put(file, keyOf(deck, slot, name)))
}

export async function deleteFile(deck: number, slot: Slot, name: string): Promise<void> {
  await run('readwrite', (store) => store.delete(keyOf(deck, slot, name)))
}
