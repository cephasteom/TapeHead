import './style.css'
import { setupAudio } from './audio.ts'
import { setupAudioOutput } from './audio-output.ts'
import { setupCrank } from './crank.ts'
import { makeValueEditable } from './editable-value.ts'
import { setupMidi } from './midi.ts'
import { setupMidiInput } from './midi-input.ts'
import { setupMidiOutput } from './midi-output.ts'
import { setupMotor } from './motor.ts'
import { deleteFile, loadFiles, saveFile, type Slot, type StoredFile } from './storage.ts'

const EXTENSIONS: Record<string, Slot> = {
  mp3: 'audio',
  wav: 'audio',
  mid: 'midi',
  midi: 'midi',
}

document.querySelector<HTMLDivElement>('#app')!.innerHTML = `
<section id="left" class="panel">
  <small class="byline">// Cephas Teom</small>
  <h1>Organ Grinder</h1>
  <p>Play MIDI or audio like a barrel organ; grind by hand or by motor. Drag and drop MIDI, WAV and MP3 files into the box below.</p>
  <input id="file-input" type="file" hidden />
  <div class="devices">
    <div id="audio-device"></div>
    <div id="midi-in-device"></div>
    <div id="midi-out-device"></div>
  </div>
</section>
<section id="bottom-left" class="panel">
  <div class="slot" id="files"></div>
</section>
<section id="right" class="panel">
<div id="top-right"></div>
<div id="bottom-right">
  <div id="transport">
    <button id="play" type="button">Play</button>
    <button id="reset" type="button">Reset</button>
  </div>
  <label class="control">
    <span>Speed <output id="speed-value">1.00</output></span>
    <input id="speed" type="range" min="-2" max="2" step="0.01" value="1" />
  </label>
  <label class="control">
    <span>Flutter <output id="flutter-value">0.00</output></span>
    <input id="flutter" type="range" min="0" max="1" step="0.01" value="0.2" />
  </label>
  <label class="control">
    <span>Smooth <output id="smoothing-value">0.00</output></span>
    <input id="smoothing" type="range" min="0" max="1" step="0.01" value="0.2" />
  </label>
  <div class="channels">
    <div id="audio-channel"></div>
    <div id="midi-in-channel"></div>
    <div id="midi-out-channel"></div>
  </div>
</div>
</section>
`

const crank = setupCrank(document.querySelector<HTMLElement>('#top-right')!)
const motor = setupMotor(crank)
const audio = setupAudio(crank)
const el = (id: string) => document.querySelector<HTMLElement>(`#${id}`)!
const midiOutput = setupMidiOutput(el('midi-out-device'), el('midi-out-channel'))
const midi = setupMidi(crank, midiOutput)

setupAudioOutput(el('audio-device'), el('audio-channel'), audio)
setupMidiInput(el('midi-in-device'), el('midi-in-channel'))

const LIMITS: Record<Slot, number> = { audio: 4, midi: 1 }
const SLOTS = ['audio', 'midi'] as const
// Files currently stored in each slot, kept in step by refresh.
const stored: Record<Slot, StoredFile[]> = { audio: [], midi: [] }

const filesEl = document.querySelector<HTMLDivElement>('#files')!
const isFull = (slot: Slot) => stored[slot].length >= LIMITS[slot]
const allFull = () => SLOTS.every(isFull)

function slotOf(file: File): Slot | undefined {
  return EXTENSIONS[file.name.split('.').pop()?.toLowerCase() ?? '']
}

function addToPlayer(slot: Slot, file: StoredFile) {
  if (slot === 'audio') void audio.add(file.name, file.blob).catch(() => alert(`Could not decode ${file.name}.`))
  else void midi.load(file.blob).catch(() => alert('Could not read that MIDI file.'))
}

// A volume slider for one file, remembered by file name and applied straight away.
function volumeControl(slot: Slot, fileName: string) {
  const key = `volume:${slot}:${fileName}`
  const apply = (volume: number) => {
    if (slot === 'audio') audio.setVolume(fileName, volume)
    else midiOutput.setVolume(volume)
  }
  const label = document.createElement('label')
  label.className = 'control'
  label.innerHTML = '<input type="range" min="0" max="1.25" step="0.01" value="1" aria-label="Volume" />'
  const slider = label.querySelector('input')!
  const update = () => {
    apply(slider.valueAsNumber)
    localStorage.setItem(key, slider.value)
  }
  const saved = localStorage.getItem(key)
  if (saved !== null) slider.value = saved
  slider.addEventListener('input', update)
  slider.addEventListener('dblclick', () => {
    slider.value = slider.defaultValue
    update()
  })
  update()
  return label
}

// Lists every stored file in the one Files box: audio first, then MIDI.
function render() {
  const files = SLOTS.flatMap((slot) => stored[slot].map((file) => ({ slot, file })))
  filesEl.classList.toggle('empty', files.length === 0)
  filesEl.classList.toggle('full', allFull())
  filesEl.replaceChildren()
  const title = document.createElement('h2')
  title.textContent = 'Files'
  filesEl.append(title)
  if (files.length === 0) {
    const none = document.createElement('span')
    none.textContent = 'No files'
    filesEl.append(none)
  }
  for (const { slot, file } of files) {
    const row = document.createElement('div')
    row.className = 'file'
    const name = document.createElement('span')
    name.textContent = file.name
    const clear = document.createElement('button')
    clear.type = 'button'
    clear.className = 'clear'
    clear.setAttribute('aria-label', `Remove ${file.name}`)
    clear.textContent = '×'
    clear.addEventListener('click', async () => {
      await deleteFile(slot, file.name)
      if (slot === 'audio') audio.remove(file.name)
      else void midi.load(undefined)
      await refresh(slot)
    })
    row.append(name, clear)
    filesEl.append(row, volumeControl(slot, file.name))
  }
}

async function refresh(slot: Slot) {
  stored[slot] = await loadFiles(slot)
  render()
}

// Sorts each file by type and adds it until its type is full; a file with a name already stored replaces it.
// Files of other types are ignored.
async function handleFiles(files: Iterable<File>) {
  for (const file of files) {
    const slot = slotOf(file)
    if (!slot) continue
    if (isFull(slot) && !stored[slot].some((f) => f.name === file.name)) continue
    await saveFile(slot, file)
    addToPlayer(slot, { name: file.name, blob: file })
    await refresh(slot)
  }
}

async function restore(slot: Slot) {
  for (const file of await loadFiles(slot)) addToPlayer(slot, file)
  await refresh(slot)
}

const input = document.querySelector<HTMLInputElement>('#file-input')!
input.accept = '.mp3,.wav,.mid,.midi'
input.multiple = true
input.addEventListener('change', async () => {
  await handleFiles(Array.from(input.files ?? []))
  input.value = ''
})

// Dropping a file outside the box would otherwise make the browser navigate to it.
document.addEventListener('dragover', (e) => e.preventDefault())
document.addEventListener('drop', (e) => e.preventDefault())

filesEl.addEventListener('dragover', (e) => {
  if (allFull()) {
    e.dataTransfer!.dropEffect = 'none'
    return
  }
  filesEl.classList.add('dragging')
})
filesEl.addEventListener('dragleave', (e) => {
  if (!filesEl.contains(e.relatedTarget as Node | null)) filesEl.classList.remove('dragging')
})
filesEl.addEventListener('drop', (e) => {
  filesEl.classList.remove('dragging')
  if (!allFull()) void handleFiles(Array.from(e.dataTransfer?.files ?? []))
})
// Clicking the box (away from its controls) browses for files, unless every type is full.
filesEl.addEventListener('click', (e) => {
  if (allFull() || (e.target as Element).closest('button, input, label')) return
  input.click()
})

// No '#' in the name: Vite's dev server fails to match it and falls back to index.html.
const DEFAULT_AUDIO = 'piano-f-sharp-minor.wav'
const SEEDED_KEY = 'seeded:default-audio:v2'

// On the very first visit, store the bundled sample as an audio file. The flag is set once it is saved,
// so a user who clears it never gets it back.
async function seedDefaultAudio() {
  if (localStorage.getItem(SEEDED_KEY) !== null) return
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}audio/${encodeURIComponent(DEFAULT_AUDIO)}`)
    // A missing file can come back as the HTML fallback page with a 200, so check it really is audio.
    if (!response.ok || !response.headers.get('content-type')?.startsWith('audio/')) return
    const blob = await response.blob()
    await saveFile('audio', new File([blob], DEFAULT_AUDIO, { type: blob.type }))
    localStorage.setItem(SEEDED_KEY, '1')
  } catch {
    // Leave the flag unset so the next load tries again.
  }
}

void seedDefaultAudio().then(() => restore('audio'))
void restore('midi')

const playButton = document.querySelector<HTMLButtonElement>('#play')!
let playing = false
function togglePlaying() {
  playing = !playing
  motor.setPlaying(playing)
  playButton.textContent = playing ? 'Pause' : 'Play'
}
playButton.addEventListener('click', togglePlaying)
document.querySelector<HTMLButtonElement>('#reset')!.addEventListener('click', () => {
  crank.reset()
  audio.reset()
  midi.reset()
})

// Buttons already activate on space natively, so leave those events alone.
document.addEventListener('keydown', (event) => {
  if (event.code !== 'Space' || event.repeat) return
  if (event.target instanceof HTMLButtonElement) return
  event.preventDefault()
  togglePlaying()
})

function bindSlider(id: string, apply: (value: number) => void) {
  const slider = document.querySelector<HTMLInputElement>(`#${id}`)!
  const output = document.querySelector<HTMLOutputElement>(`#${id}-value`)!
  const key = `slider:${id}`
  const update = () => {
    apply(slider.valueAsNumber)
    output.textContent = slider.valueAsNumber.toFixed(2)
    localStorage.setItem(key, slider.value)
  }
  const saved = localStorage.getItem(key)
  if (saved !== null) slider.value = saved
  slider.addEventListener('input', update)
  slider.addEventListener('dblclick', () => {
    slider.value = slider.defaultValue
    update()
  })
  makeValueEditable(slider, output, update)
  update()
}

bindSlider('speed', motor.setSpeed)
bindSlider('flutter', motor.setFlutter)
bindSlider('smoothing', (value) => {
  motor.setSmoothing(value)
  crank.setSmoothing(value)
})
