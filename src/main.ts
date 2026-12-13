import './style.css'
import { setupAudio } from './audio.ts'
import { setupAudioOutput } from './audio-output.ts'
import { setupCrank } from './crank.ts'
import { makeValueEditable } from './editable-value.ts'
import { setupMidi } from './midi.ts'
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
  <p>Play MIDI or audio like a barrel organ; grind by hand or by motor. Drag and drop MIDI, WAV and MP3 files into the boxes below.</p>
  <input id="file-input" type="file" hidden />
</section>
<section id="bottom-left" class="panel">
  <div class="slot-col">
    <div class="slot" data-slot="audio"></div>
    <div class="output" id="audio-output"></div>
  </div>
  <div class="slot-col">
    <div class="slot" data-slot="midi"></div>
    <div class="output" id="midi-output"></div>
  </div>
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
</div>
</section>
`

const crank = setupCrank(document.querySelector<HTMLElement>('#top-right')!)
const motor = setupMotor(crank)
const audio = setupAudio(crank)
const midiOutput = setupMidiOutput(document.querySelector<HTMLElement>('#midi-output')!)
const midi = setupMidi(crank, midiOutput)

setupAudioOutput(document.querySelector<HTMLElement>('#audio-output')!, audio)

const LABELS: Record<Slot, string> = { audio: 'Audio', midi: 'MIDI' }
const LIMITS: Record<Slot, number> = { audio: 4, midi: 1 }
const ACCEPT: Record<Slot, string> = { audio: '.mp3,.wav', midi: '.mid,.midi' }
// File names currently stored in each slot, kept in step by renderSlot.
const stored: Record<Slot, Set<string>> = { audio: new Set(), midi: new Set() }

const slotEl = (slot: Slot) => document.querySelector<HTMLDivElement>(`.slot[data-slot="${slot}"]`)!
const isFull = (slot: Slot) => stored[slot].size >= LIMITS[slot]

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

async function renderSlot(slot: Slot) {
  const el = slotEl(slot)
  const files = await loadFiles(slot)
  stored[slot] = new Set(files.map((file) => file.name))
  el.classList.toggle('empty', files.length === 0)
  el.classList.toggle('full', isFull(slot))
  el.replaceChildren()
  const title = document.createElement('h2')
  title.textContent = LABELS[slot]
  el.append(title)
  if (files.length === 0) {
    const none = document.createElement('span')
    none.textContent = 'No file'
    el.append(none)
  }
  for (const file of files) {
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
      await renderSlot(slot)
    })
    row.append(name, clear)
    el.append(row, volumeControl(slot, file.name))
  }
}

// Adds files of this slot's type until the slot is full; a file with a name already stored replaces it.
async function handleFiles(slot: Slot, files: Iterable<File>) {
  for (const file of files) {
    if (slotOf(file) !== slot) continue
    if (isFull(slot) && !stored[slot].has(file.name)) break
    await saveFile(slot, file)
    addToPlayer(slot, { name: file.name, blob: file })
    await renderSlot(slot)
  }
}

async function restore(slot: Slot) {
  for (const file of await loadFiles(slot)) addToPlayer(slot, file)
  await renderSlot(slot)
}

const input = document.querySelector<HTMLInputElement>('#file-input')!
let pickerSlot: Slot = 'audio'
input.addEventListener('change', async () => {
  await handleFiles(pickerSlot, Array.from(input.files ?? []))
  input.value = ''
})

// Dropping a file outside a slot would otherwise make the browser navigate to it.
document.addEventListener('dragover', (e) => e.preventDefault())
document.addEventListener('drop', (e) => e.preventDefault())

for (const slot of ['audio', 'midi'] as const) {
  const el = slotEl(slot)
  el.addEventListener('dragover', (e) => {
    if (isFull(slot)) {
      e.dataTransfer!.dropEffect = 'none'
      return
    }
    el.classList.add('dragging')
  })
  el.addEventListener('dragleave', (e) => {
    if (!el.contains(e.relatedTarget as Node | null)) el.classList.remove('dragging')
  })
  el.addEventListener('drop', (e) => {
    el.classList.remove('dragging')
    if (!isFull(slot)) void handleFiles(slot, Array.from(e.dataTransfer?.files ?? []))
  })
  // Clicking an open slot (away from its controls) browses for files of its type.
  el.addEventListener('click', (e) => {
    if (isFull(slot) || (e.target as Element).closest('button, input, label')) return
    pickerSlot = slot
    input.accept = ACCEPT[slot]
    input.multiple = LIMITS[slot] > 1
    input.click()
  })
}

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
