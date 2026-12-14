import './style.css'
import { setupAudioOutput } from './audio-output.ts'
import { FADERS, setupDeck } from './deck.ts'
import { setupMidiInput } from './midi-input.ts'
import { saveFile } from './storage.ts'

const DECK_COUNT = 2

document.querySelector<HTMLDivElement>('#app')!.innerHTML = `
<section id="left" class="panel">
  <small class="byline">// Cephas Teom</small>
  <h1>Organ Grinder</h1>
  <p>Play MIDI or audio like a barrel organ; grind by hand or by motor. Drag and drop MIDI, WAV and MP3 files into the files section below each crank.</p>
  <details class="settings" id="device-settings">
  <summary>Routing</summary>
  <div class="devices">
    <div id="audio-device"></div>
    <div id="midi-in-device"></div>
    <div id="midi-in-channel"></div>
  </div>
  </details>
</section>
${Array.from({ length: DECK_COUNT }, () => '<section class="panel deck"></section>').join('')}
`

// Remember whether the device settings are expanded; they start open.
function rememberOpen(id: string, key: string) {
  const details = document.querySelector<HTMLDetailsElement>(`#${id}`)!
  details.open = localStorage.getItem(key) !== '0'
  details.addEventListener('toggle', () => localStorage.setItem(key, details.open ? '1' : '0'))
}
rememberOpen('device-settings', 'device-settings:open')

const el = (id: string) => document.querySelector<HTMLElement>(`#${id}`)!
const decks = Array.from(document.querySelectorAll<HTMLElement>('.deck'), (container, i) => setupDeck(container, i))

setupAudioOutput(
  el('audio-device'),
  decks.map((deck, i) => ({ audio: deck.audio, channelContainer: deck.audioChannelContainer, keySuffix: i === 0 ? '' : `:${i + 1}` })),
)
const midiInput = setupMidiInput(el('midi-in-device'), el('midi-in-channel'))

// Dropping a file outside a files box would otherwise make the browser navigate to it.
document.addEventListener('dragover', (e) => e.preventDefault())
document.addEventListener('drop', (e) => e.preventDefault())

// No '#' in the name: Vite's dev server fails to match it and falls back to index.html.
const DEFAULT_AUDIO = 'piano-f-sharp-minor.wav'
const SEEDED_KEY = 'seeded:default-audio:v2'

// On the very first visit, store the bundled sample as an audio file in the first deck. The flag is set
// once it is saved, so a user who clears it never gets it back.
async function seedDefaultAudio() {
  if (localStorage.getItem(SEEDED_KEY) !== null) return
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}audio/${encodeURIComponent(DEFAULT_AUDIO)}`)
    // A missing file can come back as the HTML fallback page with a 200, so check it really is audio.
    if (!response.ok || !response.headers.get('content-type')?.startsWith('audio/')) return
    const blob = await response.blob()
    await saveFile('', 'audio', new File([blob], DEFAULT_AUDIO, { type: blob.type }))
    localStorage.setItem(SEEDED_KEY, '1')
  } catch {
    // Leave the flag unset so the next load tries again.
  }
}

void seedDefaultAudio().then(() => decks[0].restore())
for (const deck of decks.slice(1)) void deck.restore()

// Space plays every deck, or pauses them all if any is playing.
function togglePlayingAll() {
  const playing = !decks.some((deck) => deck.isPlaying())
  for (const deck of decks) deck.setPlaying(playing)
}

// MIDI mapping, in blocks of CONTROLLERS_PER_DECK controllers per deck (deck 1 from CC0, deck 2 from CC8):
// the first at 0 pauses and above 0 plays; the second above 0 resets (0, e.g. a button release, is ignored);
// the next four drive the Speed, Flutter, Smooth and Volume faders.
const CONTROLLERS_PER_DECK = 8
midiInput.onMessage((data) => {
  if (data.length < 3) return
  // Pitch bend down adds friction to every crank (full bend holds them still); bend up speeds them slightly.
  // The wheel springs back to centre on release, which lifts either.
  if ((data[0] & 0xf0) === 0xe0) {
    const bend = ((data[2] << 7) | data[1]) - 8192
    for (const deck of decks) deck.setBend(bend / (bend < 0 ? 8192 : 8191))
    return
  }
  if ((data[0] & 0xf0) !== 0xb0) return
  const [, controller, value] = data
  const deck = decks[Math.floor(controller / CONTROLLERS_PER_DECK)]
  if (!deck) return
  const offset = controller % CONTROLLERS_PER_DECK
  if (offset === 0) deck.setPlaying(value > 0)
  else if (offset === 1 && value > 0) deck.reset()
  else if (offset >= 2 && offset < 2 + FADERS.length) deck.setFader(FADERS[offset - 2], value)
})

// Buttons already activate on space natively, so leave those events alone.
document.addEventListener('keydown', (event) => {
  if (event.code !== 'Space' || event.repeat) return
  if (event.target instanceof HTMLButtonElement) return
  event.preventDefault()
  togglePlayingAll()
})
