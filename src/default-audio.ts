import { saveFile } from './storage.ts'

// The sample each deck starts with on a first visit, in deck order. No '#' in the names: Vite's dev server
// fails to match it and falls back to index.html. `seededKey` is the localStorage flag set once it is stored.
const DEFAULT_AUDIO = [
  { name: 'piano-f-sharp-minor.wav', seededKey: 'seeded:default-audio:v2' },
  { name: 'air.wav', seededKey: 'seeded:default-audio:deck2:air' },
]

// On the very first visit, stores a deck's bundled sample as one of its audio files. The flag is set once
// it is saved, so a user who clears it never gets it back.
export async function seedDefaultAudio(deck: number) {
  const seed = DEFAULT_AUDIO[deck]
  if (!seed || localStorage.getItem(seed.seededKey) !== null) return
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}audio/${encodeURIComponent(seed.name)}`)
    // A missing file can come back as the HTML fallback page with a 200, so check it really is audio.
    if (!response.ok || !response.headers.get('content-type')?.startsWith('audio/')) return
    const blob = await response.blob()
    await saveFile(deck, 'audio', new File([blob], seed.name, { type: blob.type }))
    localStorage.setItem(seed.seededKey, '1')
  } catch {
    // Leave the flag unset so the next load tries again.
  }
}
