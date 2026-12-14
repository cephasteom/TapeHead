import './style.css'
import { setupAudioOutput } from './audio-output.ts'
import { FADERS, setupDeck } from './deck.ts'
import { makeValueEditable } from './editable-value.ts'
import { icon, showMuteButton, showPlayIcon, showWindButton } from './icons.ts'
import { setupMidiInput } from './midi-input.ts'
import { nextWind, type Wind } from './motor.ts'
import { saveFile } from './storage.ts'
import { setupTooltips } from './tooltip.ts'

const DECK_COUNT = 2

document.querySelector<HTMLDivElement>('#app')!.innerHTML = `
<section id="left" class="panel">
  <small class="byline">// Cephas Teom</small>
  <h1>TapeWinder</h1>
  <p>Play MIDI or audio on tape; wind by hand or by motor. Drag and drop MIDI, WAV and MP3 files into the files section below each reel.</p>
</section>
<section id="bottom-left" class="panel">
  <div class="transport">
    <button id="master-to-start" type="button" aria-label="Back to start" data-tip="Back to start">${icon('to-start')}</button>
    <button id="master-rewind" type="button" aria-label="Rewind" data-tip="Rewind" aria-pressed="false">${icon('rewind')}</button>
    <button id="master-play" type="button" aria-label="Play" data-tip="Play">${icon('play')}</button>
    <button id="master-fast-forward" type="button" aria-label="Fast forward" data-tip="Fast forward" aria-pressed="false">${icon('fast-forward')}</button>
    <button id="master-mute" class="mute" type="button" aria-label="Mute" data-tip="Mute every reel" aria-pressed="false">${icon('sound')}</button>
  </div>
  <div class="transport loop-controls">
    <button id="master-loop" class="loop" type="button" aria-pressed="false" data-tip="Loop every reel">Loop</button>
    <button id="master-clear-loop" type="button" data-tip="Clear every loop" disabled>Clear</button>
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

// Remember whether the device settings are expanded; they start collapsed.
function rememberOpen(id: string, key: string) {
  const details = document.querySelector<HTMLDetailsElement>(`#${id}`)!
  details.open = localStorage.getItem(key) === '1'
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

// No '#' in the names: Vite's dev server fails to match it and falls back to index.html.
// Each bundled sample is stored in its deck on the first visit; `prefix` is that deck's storage prefix.
const DEFAULT_AUDIO = [
  { prefix: '', name: 'piano-f-sharp-minor.wav', seededKey: 'seeded:default-audio:v2' },
  { prefix: 'deck2:', name: 'air.wav', seededKey: 'seeded:default-audio:deck2:air' },
]

// On the very first visit, store a bundled sample as an audio file in its deck. The flag is set once it
// is saved, so a user who clears it never gets it back.
async function seedDefaultAudio({ prefix, name, seededKey }: (typeof DEFAULT_AUDIO)[number]) {
  if (localStorage.getItem(seededKey) !== null) return
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}audio/${encodeURIComponent(name)}`)
    // A missing file can come back as the HTML fallback page with a 200, so check it really is audio.
    if (!response.ok || !response.headers.get('content-type')?.startsWith('audio/')) return
    const blob = await response.blob()
    await saveFile(prefix, 'audio', new File([blob], name, { type: blob.type }))
    localStorage.setItem(seededKey, '1')
  } catch {
    // Leave the flag unset so the next load tries again.
  }
}

// DEFAULT_AUDIO[i] belongs to decks[i]; each deck restores its files once its sample is stored.
decks.forEach((deck, i) => {
  const seed = DEFAULT_AUDIO[i]
  void (seed ? seedDefaultAudio(seed) : Promise.resolve()).then(() => deck.restore())
})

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
const masterMute = el('master-mute')
const allMuted = () => decks.every((deck) => deck.isMuted())
// The master Play reads Pause while any deck is playing, since pressing it would pause them all; the
// wind buttons are lit while every deck winds their way at the same speed.
function updateMasterTransport() {
  showPlayIcon(masterPlay, decks.some((deck) => deck.isPlaying()))
  showWindButton(masterRewind, -sharedWind())
  showWindButton(masterForward, sharedWind())
  masterLoop.setAttribute('aria-pressed', String(markingAll()))
  masterLoop.classList.toggle('set', decks.every((deck) => deck.hasLoop()))
  masterClearLoop.disabled = !decks.some((deck) => deck.isMarkingLoop() || deck.hasLoop())
  showMuteButton(masterMute, allMuted())
  masterMute.dataset.tip = allMuted() ? 'Unmute every reel' : 'Mute every reel'
}
masterPlay.addEventListener('click', togglePlayingAll)
masterRewind.addEventListener('click', () => stepWindingAll(-1))
masterForward.addEventListener('click', () => stepWindingAll(1))
// The master Mute silences every deck, or unmutes them all once every one is muted.
masterMute.addEventListener('click', () => {
  const muting = !allMuted()
  for (const deck of decks) deck.setMuted(muting)
})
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

// MIDI mapping: controllers drive the sliders only. CC0 is the crossfader, CC4-7 reel 1's Speed, Flutter,
// Smooth and Volume, CC8-11 reel 2's. Transport and loop commands are on the computer keyboard (below).
const CROSSFADE_CONTROLLER = 0
const FIRST_FADER_CONTROLLER = 4

// The crossfader snaps to the centre within about a MIDI step of it, as 128 steps have no exact middle.
function setCrossfadeFromMidi(value: number) {
  const mapped = (value / 127) * 2 - 1
  crossfade.value = String(Math.abs(mapped) < 0.02 ? 0 : mapped)
  updateCrossfade()
}

midiInput.onMessage((data) => {
  if (data.length < 3) return
  // Pitch bend down adds friction to every spool (full bend holds them still); bend up speeds them slightly.
  // The wheel springs back to centre on release, which lifts either.
  if ((data[0] & 0xf0) === 0xe0) {
    const bend = ((data[2] << 7) | data[1]) - 8192
    for (const deck of decks) deck.setBend(bend / (bend < 0 ? 8192 : 8191))
    return
  }
  const [status, number, value] = data
  if ((status & 0xf0) !== 0xb0) return
  if (number === CROSSFADE_CONTROLLER) {
    setCrossfadeFromMidi(value)
    return
  }
  const offset = number - FIRST_FADER_CONTROLLER
  if (offset < 0) return
  const deck = decks[Math.floor(offset / FADERS.length)]
  if (deck) deck.setFader(FADERS[offset % FADERS.length], value)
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

// Keyboard mapping, by physical key so it holds on any layout. Each reel has a hand: the top row mirrors
// its transport buttons left to right, the home row below mirrors its Loop and Clear. Shift with any of
// them acts on every reel, as the master buttons do. A key presses the on-screen button, so it behaves
// exactly like a click (and a disabled Clear ignores it).
const COMMAND_KEYS: [command: string, reel1: string, reel2: string][] = [
  ['to-start', 'KeyQ', 'KeyY'],
  ['rewind', 'KeyW', 'KeyU'],
  ['play', 'KeyE', 'KeyI'],
  ['fast-forward', 'KeyR', 'KeyO'],
  ['mute', 'KeyT', 'KeyP'],
  ['loop', 'KeyA', 'KeyH'],
  ['clear-loop', 'KeyS', 'KeyJ'],
]
const deckContainers = Array.from(document.querySelectorAll<HTMLElement>('.deck'))
const keyCommands = new Map<string, { command: string; reel: number }>()
for (const [command, ...codes] of COMMAND_KEYS) codes.forEach((code, reel) => keyCommands.set(code, { command, reel }))

document.addEventListener('keydown', (event) => {
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return
  const target = event.target
  if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement) return
  if (target instanceof HTMLElement && target.isContentEditable) return
  const mapped = keyCommands.get(event.code)
  if (!mapped) return
  event.preventDefault()
  const button = event.shiftKey
    ? el(`master-${mapped.command}`)
    : deckContainers[mapped.reel].querySelector<HTMLElement>(`.${mapped.command}`)
  button?.click()
})

// Hover notes showing each control's mapping: a reel's key on its own buttons, Shift with either reel's
// key (plus Space for Play) on the master buttons, and the MIDI controller on each slider.
const keyName = (code: string) => code.replace(/^Key/, '')
for (const [command, ...codes] of COMMAND_KEYS) {
  codes.forEach((code, reel) => {
    deckContainers[reel].querySelector<HTMLElement>(`.${command}`)!.dataset.mapping = `Key: ${keyName(code)}`
  })
  const masterKeys = codes.map((code) => `Shift+${keyName(code)}`)
  if (command === 'play') masterKeys.unshift('Space')
  el(`master-${command}`).dataset.mapping = `Keys: ${masterKeys.join(', ')}`
}
crossfade.dataset.mapping = `MIDI CC ${CROSSFADE_CONTROLLER}`
deckContainers.forEach((container, reel) => {
  FADERS.forEach((fader, i) => {
    const controller = FIRST_FADER_CONTROLLER + reel * FADERS.length + i
    container.querySelector<HTMLElement>(`.${fader}`)!.dataset.mapping = `MIDI CC ${controller}`
  })
})
setupTooltips()
