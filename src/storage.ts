export type Slot = 'audio' | 'midi'

export interface StoredFile {
  name: string
  blob: Blob
}

const DB_NAME = 'musicbox'
const STORE = 'files'

// MIDI has a single record, so a new upload replaces it; audio is keyed by file name, so several can coexist.
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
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

const keyOf = (slot: Slot, name: string) => (slot === 'midi' ? 'midi' : `audio:${name}`)

export async function loadFiles(slot: Slot): Promise<StoredFile[]> {
  if (slot === 'midi') {
    const stored = await run<StoredFile | undefined>('readonly', (store) => store.get('midi'))
    return stored ? [stored] : []
  }
  return run<StoredFile[]>('readonly', (store) =>
    store.getAll(IDBKeyRange.bound('audio:', 'audio:\uffff')),
  )
}

export async function saveFile(slot: Slot, file: File): Promise<void> {
  await run('readwrite', (store) => store.put({ name: file.name, blob: file }, keyOf(slot, file.name)))
}

export async function deleteFile(slot: Slot, name: string): Promise<void> {
  await run('readwrite', (store) => store.delete(keyOf(slot, name)))
}
