import './style.css'
import { setupAudioOutput } from './audio-output.ts'
import { FADERS, setupDeck } from './deck.ts'
import { makeValueEditable } from './editable-value.ts'
import { icon, showPlayIcon, showWindButton } from './icons.ts'
import { setupMidiInput } from './midi-input.ts'
import { nextWind, type Wind } from './motor.ts'
import { saveFile } from './storage.ts'

const DECK_COUNT = 2

document.querySelector<HTMLDivElement>('#app')!.innerHTML = `
<section id="left" class="panel">
  <small class="byline">// Cephas Teom</small>
  <h1>TapeWinder</h1>
  <p>Play MIDI or audio on tape; wind by hand or by motor. Drag and drop MIDI, WAV and MP3 files into the files section below each reel.</p>
</section>
<section id="bottom-left" class="panel">
  <div class="transport loop-controls">
    <button id="master-loop" class="loop" type="button" aria-pressed="false" title="Loop every reel">Loop</button>
    <button id="master-clear-loop" type="button" title="Clear every loop" disabled>Clear</button>
  </div>
  <div class="transport">
    <button id="master-to-start" type="button" aria-label="Back to start" title="Back to start">${icon('to-start')}</button>
    <button id="master-rewind" type="button" aria-label="Rewind" title="Rewind" aria-pressed="false">${icon('rewind')}</button>
    <button id="master-play" type="button" aria-label="Play" title="Play">${icon('play')}</button>
    <button id="master-fast-forward" type="button" aria-label="Fast forward" title="Fast forward" aria-pressed="false">${icon('fast-forward')}</button>
  </div>
  <label class="control">
    <span>Crossfade <output id="crossfade-value">0.00</output></span>
    <input id="crossfade" type="range" min="-1" max="1" step="0.01" value="0" />
  </label>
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
const decks = Array.from(document.querySelectorAll<HTMLElement>('.deck'), (container, i) =>
  setupDeck(container, i, () => updateMasterTransport()),
)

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

// Space and the master Play button play every deck, or pause them all if any is playing.
function togglePlayingAll() {
  const playing = !decks.some((deck) => deck.isPlaying())
  for (const deck of decks) deck.setPlaying(playing)
}

// Master fast forward and rewind step every deck together, as a deck's own button does: once to wind that
// way, twice for double speed, a third time to stop. Decks that differ start over at single speed.
const sharedWind = (): Wind => {
  const wind = decks[0].getWind()
  return decks.every((deck) => deck.getWind() === wind) ? wind : 0
}
function stepWindingAll(direction: -1 | 1) {
  const next = nextWind(sharedWind(), direction)
  for (const deck of decks) deck.setWind(next)
}

// The master Loop marks the same loop on every reel at once: pressing it on drops any loops (or ones
// being marked) and marks the start on each reel; pressing it off marks the end on each. Each reel marks
// its own position, as each keeps its own playhead. It reads as on while every reel is marking a loop.
const masterLoop = el('master-loop')
const masterClearLoop = el('master-clear-loop') as HTMLButtonElement
const markingAll = () => decks.every((deck) => deck.isMarkingLoop())
masterLoop.addEventListener('click', () => {
  const ending = markingAll()
  for (const deck of decks) {
    if (ending) deck.markLoopEnd()
    else deck.markLoopStart()
  }
})
masterClearLoop.addEventListener('click', () => {
  for (const deck of decks) deck.clearLoop()
})

const masterPlay = el('master-play')
const masterRewind = el('master-rewind')
const masterForward = el('master-fast-forward')
// The master Play reads Pause while any deck is playing, since pressing it would pause them all; the
// wind buttons are lit while every deck winds their way at the same speed.
function updateMasterTransport() {
  showPlayIcon(masterPlay, decks.some((deck) => deck.isPlaying()))
  showWindButton(masterRewind, -sharedWind())
  showWindButton(masterForward, sharedWind())
  masterLoop.setAttribute('aria-pressed', String(markingAll()))
  masterLoop.classList.toggle('set', decks.every((deck) => deck.hasLoop()))
  masterClearLoop.disabled = !decks.some((deck) => deck.isMarkingLoop() || deck.hasLoop())
}
masterPlay.addEventListener('click', togglePlayingAll)
masterRewind.addEventListener('click', () => stepWindingAll(-1))
masterForward.addEventListener('click', () => stepWindingAll(1))
el('master-to-start').addEventListener('click', () => {
  for (const deck of decks) deck.reset()
})

// The crossfader runs from -1 (deck 1 only) to 1 (deck 2 only). At 0 both play at full volume; moving
// towards one side fades the other deck out, leaving the near deck untouched.
const crossfade = el('crossfade') as HTMLInputElement
const crossfadeValue = el('crossfade-value') as HTMLOutputElement
const CROSSFADE_KEY = 'slider:crossfade'
function updateCrossfade() {
  const value = crossfade.valueAsNumber
  decks[0].setCrossfadeGain(Math.min(1, 1 - value))
  decks[1].setCrossfadeGain(Math.min(1, 1 + value))
  crossfadeValue.textContent = value.toFixed(2)
  localStorage.setItem(CROSSFADE_KEY, crossfade.value)
}
const savedCrossfade = localStorage.getItem(CROSSFADE_KEY)
if (savedCrossfade !== null) crossfade.value = savedCrossfade
crossfade.addEventListener('input', updateCrossfade)
crossfade.addEventListener('dblclick', () => {
  crossfade.value = crossfade.defaultValue
  updateCrossfade()
})
makeValueEditable(crossfade, crossfadeValue, updateCrossfade)
updateCrossfade()

// MIDI mapping, in blocks of CONTROLLERS_PER_DECK controllers per deck (deck 1 from CC0, deck 2 from CC8):
// the first at 0 pauses and above 0 plays; the second above 0 goes back to the start (0, e.g. a button
// release, is ignored); the next four drive the Speed, Flutter, Smooth and Volume faders; the last two
// rewind and fast forward while above 0, like a held button: at single speed up to 63, double from 64 (a
// button sending 127 winds at double speed).
const CONTROLLERS_PER_DECK = 8
midiInput.onMessage((data) => {
  if (data.length < 3) return
  // Pitch bend down adds friction to every spool (full bend holds them still); bend up speeds them slightly.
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
  else if (offset === 6 || offset === 7) {
    const direction = offset === 6 ? -1 : 1
    if (value > 0) deck.setWind((direction * (value >= 64 ? 2 : 1)) as Wind)
    else if (Math.sign(deck.getWind()) === direction) deck.setWind(0)
  }
})

// Escape lets go of focus and collapses every expandable area. An in-place value edit handles its own
// Escape (cancel) and stops it here.
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  document.querySelectorAll('details').forEach((details) => (details.open = false))
  for (const deck of decks) deck.closePanels()
})

// Buttons already activate on space natively, so leave those events alone.
document.addEventListener('keydown', (event) => {
  if (event.code !== 'Space' || event.repeat) return
  if (event.target instanceof HTMLButtonElement) return
  event.preventDefault()
  togglePlayingAll()
})
