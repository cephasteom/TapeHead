import './style.css'
import { setupAudio, type AudioPlayer } from './audio.ts'
import { setupAudioOutput } from './audio-output.ts'
import { setupCrank } from './crank.ts'
import { makeValueEditable } from './editable-value.ts'
import { setupMidi,type MidiPlayer } from './midi.ts'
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
  <h1>Organ Grinder</h1>
  <p>Play MIDI or audio files like a barrel organ; grind by hand or use the motor.</p>
  <label id="upload">
    <input id="file-input" type="file" accept=".mp3,.wav,.mid,.midi" multiple />
    <span>Choose or drop an MP3, WAV or MIDI file</span>
  </label>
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
    <input id="flutter" type="range" min="0" max="1" step="0.01" value="0" />
  </label>
  <label class="control">
    <span>Smoothing <output id="smoothing-value">0.00</output></span>
    <input id="smoothing" type="range" min="0" max="1" step="0.01" value="0" />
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
  label.innerHTML = '<span>Volume <output>1.00</output></span><input type="range" min="0" max="1.25" step="0.01" value="1" />'
  const slider = label.querySelector('input')!
  const output = label.querySelector('output')!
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
  return label
}

async function renderSlot(slot: Slot) {
  const el = document.querySelector<HTMLDivElement>(`.slot[data-slot="${slot}"]`)!
  const files = await loadFiles(slot)
  el.classList.toggle('empty', files.length === 0)
  el.replaceChildren()
  const title = document.createElement('strong')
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

async function handleFiles(files: Iterable<File>) {
  for (const file of files) {
    const slot = slotOf(file)
    if (slot) {
      await saveFile(slot, file)
      addToPlayer(slot, { name: file.name, blob: file })
      await renderSlot(slot)
    }
  }
}

async function restore(slot: Slot) {
  for (const file of await loadFiles(slot)) addToPlayer(slot, file)
  await renderSlot(slot)
}

const input = document.querySelector<HTMLInputElement>('#file-input')!
input.addEventListener('change', async () => {
  await handleFiles(Array.from(input.files ?? []))
  input.value = ''
})

const upload = document.querySelector<HTMLLabelElement>('#upload')!
upload.addEventListener('dragover', (e) => {
  e.preventDefault()
  upload.classList.add('dragging')
})
upload.addEventListener('dragleave', () => upload.classList.remove('dragging'))
upload.addEventListener('drop', (e) => {
  e.preventDefault()
  upload.classList.remove('dragging')
  void handleFiles(Array.from(e.dataTransfer?.files ?? []))
})

void restore('audio')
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
