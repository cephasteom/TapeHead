import { setupAudio, type AudioPlayer } from './audio.ts'
import { setupSpool } from './spool.ts'
import { makeValueEditable } from './editable-value.ts'
import { icon, showMuteButton, showPlayIcon, showWindButton } from './icons.ts'
import { setupMidi } from './midi.ts'
import { setupMidiOutput } from './midi-output.ts'
import { BASE_REVOLUTIONS_PER_SECOND, nextWind, setupMotor, type Wind } from './motor.ts'
import { deleteFile, loadFiles, saveFile, type Slot, type StoredFile } from './storage.ts'

const EXTENSIONS: Record<string, Slot> = {
  mp3: 'audio',
  wav: 'audio',
  mid: 'midi',
  midi: 'midi',
}

const LIMITS: Record<Slot, number> = { audio: 4, midi: 1 }
const SLOTS = ['audio', 'midi'] as const

// The Controls faders, in the order their MIDI controllers run.
export const FADERS = ['speed', 'flutter', 'smoothing', 'volume'] as const
export type Fader = (typeof FADERS)[number]

// The speed fader snaps to the nearest eighth (0, ±1/8, ±1/4, ±3/8 ... ±2) when it lands near one, so
// exact musical speeds can be hit despite MIDI's coarse 128 steps.
const SPEED_SNAP_STEP = 1 / 8
// How close (in speed units) a fader value must be to snap; about one and a quarter MIDI steps.
const SPEED_SNAP_DISTANCE = 0.04

// A loop shorter than this (seconds of tape at speed 1) is taken as a slip and cleared instead.
const MIN_LOOP_SECONDS = 0.05
const MIN_LOOP_RADIANS = MIN_LOOP_SECONDS * BASE_REVOLUTIONS_PER_SECOND * 2 * Math.PI

function snapSpeed(speed: number) {
  const nearest = Math.round(speed / SPEED_SNAP_STEP) * SPEED_SNAP_STEP
  return Math.abs(nearest - speed) <= SPEED_SNAP_DISTANCE ? nearest : speed
}

function slotOf(file: File): Slot | undefined {
  return EXTENSIONS[file.name.split('.').pop()?.toLowerCase() ?? '']
}

export interface Deck {
  audio: AudioPlayer
  // Where the audio channel dropdown goes; the audio device is chosen once for every deck.
  audioChannelContainer: HTMLElement
  // Playing, and not fast forwarding or rewinding.
  isPlaying(): boolean
  // Plays or pauses, ending any fast forward or rewind.
  setPlaying(playing: boolean): void
  // Fast forward (1, 2 for double speed), rewind (-1, -2) or neither (0).
  getWind(): Wind
  // Fast forwards or rewinds, holding to any loop; back to 0, the deck plays or stays paused as it was before.
  setWind(wind: Wind): void
  // Sends the spool and every file back to the start, dropping any loop.
  reset(): void
  // Whether a loop's start is marked and its end not yet; whether a loop is set.
  isMarkingLoop(): boolean
  hasLoop(): boolean
  // Drops any loop (or one being marked) and marks a new loop's start here.
  markLoopStart(): void
  // Marks the end of the loop being marked, if any, and starts looping.
  markLoopEnd(): void
  clearLoop(): void
  setBend(bend: number): void
  // Moves a Controls fader to a MIDI controller value, 0-127 spread across its range.
  setFader(fader: Fader, value: number): void
  // Loads this deck's stored files into its players.
  restore(): Promise<void>
  // Closes whichever of Files, Controls and Routing is open.
  closePanels(): void
  // Scales this deck's level on top of its Volume fader; the master crossfader sets it.
  setCrossfadeGain(gain: number): void
  isMuted(): boolean
  // Silences the deck without touching its Volume fader.
  setMuted(muted: boolean): void
}

// One spool with its own motor, files, controls and routing, rendered into `container`.
// `index` (0-based) keeps its elements, saved settings and stored files apart from the other decks';
// the first deck uses the keys there were before there were several, so nothing saved is lost.
// `onTransportChange` is called whenever the deck starts or stops playing or winding, or its loop changes.
export function setupDeck(container: HTMLElement, index: number, onTransportChange: () => void = () => {}): Deck {
  const id = `deck${index + 1}`
  const suffix = index === 0 ? '' : `:${index + 1}`
  const prefix = index === 0 ? '' : `${id}:`

  container.innerHTML = `
<div class="spool-area"></div>
<div class="deck-controls">
  <div class="transport">
    <button class="to-start" type="button" aria-label="Back to start" data-tip="Back to start">${icon('to-start')}</button>
    <button class="rewind" type="button" aria-label="Rewind" data-tip="Rewind" aria-pressed="false">${icon('rewind')}</button>
    <button class="play" type="button" aria-label="Play" data-tip="Play">${icon('play')}</button>
    <button class="fast-forward" type="button" aria-label="Fast forward" data-tip="Fast forward" aria-pressed="false">${icon('fast-forward')}</button>
    <button class="mute" type="button" aria-label="Mute" data-tip="Mute" aria-pressed="false">${icon('sound')}</button>
  </div>
  <div class="transport loop-controls">
    <button class="loop" type="button" aria-pressed="false" data-tip="Loop">Loop</button>
    <button class="clear-loop" type="button" data-tip="Clear loop" disabled>Clear</button>
  </div>
  <div class="toggles">
    <button type="button" class="toggle" aria-controls="${id}-files-panel">Files</button>
    <button type="button" class="toggle" aria-controls="${id}-controls-panel">Controls</button>
    <button type="button" class="toggle" aria-controls="${id}-routing-panel">Routing</button>
  </div>
  <div class="toggle-panel" id="${id}-files-panel">
  <div class="settings-body">
    <input class="file-input" type="file" accept=".mp3,.wav,.mid,.midi" multiple hidden />
    <div class="slot files"></div>
  </div>
  </div>
  <div class="toggle-panel" id="${id}-controls-panel">
  <div class="settings-body">
  <label class="control">
    <span>Speed <output class="speed-value">1.00</output></span>
    <input class="speed" type="range" min="-2" max="2" step="0.01" value="1" />
  </label>
  <label class="control">
    <span>Flutter <output class="flutter-value">0.00</output></span>
    <input class="flutter" type="range" min="0" max="1" step="0.01" value="0.2" />
  </label>
  <label class="control">
    <span>Smooth <output class="smoothing-value">0.00</output></span>
    <input class="smoothing" type="range" min="0" max="1" step="0.01" value="0.2" />
  </label>
  <label class="control">
    <span>Volume <output class="volume-value">1.00</output></span>
    <input class="volume" type="range" min="0" max="1.25" step="0.01" value="1" />
  </label>
  </div>
  </div>
  <div class="toggle-panel" id="${id}-routing-panel">
  <div class="settings-body">
  <div class="channels">
    <div class="audio-out-channel"></div>
    <div class="midi-out-device"></div>
    <div class="midi-out-channel"></div>
  </div>
  </div>
  </div>
</div>
`
  const el = <T extends HTMLElement = HTMLElement>(selector: string) => container.querySelector<T>(selector)!

  // Files, Controls and Routing share one space: opening one closes the others, and clicking the open one closes it.
  // The open panel is remembered ('' for none); Files starts open.
  const toggles = Array.from(container.querySelectorAll<HTMLButtonElement>('.toggle'))
  const openPanelKey = `open-panel${suffix}`
  const showPanel = (panel: string) => {
    for (const toggle of toggles) {
      const name = toggle.getAttribute('aria-controls')!.slice(id.length + 1)
      const open = name === panel
      toggle.setAttribute('aria-expanded', String(open))
      const element = el(`#${id}-${name}`)
      element.classList.toggle('open', open)
      element.inert = !open
    }
    localStorage.setItem(openPanelKey, panel)
  }
  for (const toggle of toggles) {
    toggle.addEventListener('click', () => {
      const name = toggle.getAttribute('aria-controls')!.slice(id.length + 1)
      showPanel(toggle.getAttribute('aria-expanded') === 'true' ? '' : name)
    })
  }
  showPanel(localStorage.getItem(openPanelKey) ?? 'files-panel')

  const spool = setupSpool(el('.spool-area'))
  const motor = setupMotor(spool)
  const audio = setupAudio(spool)
  const midiOutput = setupMidiOutput(el('.midi-out-device'), el('.midi-out-channel'), suffix)
  const midi = setupMidi(spool, midiOutput)

  // Files currently stored in each slot, kept in step by refresh.
  const stored: Record<Slot, StoredFile[]> = { audio: [], midi: [] }
  const filesEl = el<HTMLDivElement>('.files')
  const input = el<HTMLInputElement>('.file-input')
  const isFull = (slot: Slot) => stored[slot].length >= LIMITS[slot]
  const allFull = () => SLOTS.every(isFull)

  const addToPlayer = (slot: Slot, file: StoredFile) => {
    if (slot === 'audio') void audio.add(file.name, file.blob).catch(() => alert(`Could not decode ${file.name}.`))
    else void midi.load(file.blob).catch(() => alert('Could not read that MIDI file.'))
  }

  // A volume slider for one file, remembered by file name and applied straight away.
  const volumeControl = (slot: Slot, fileName: string) => {
    const key = `volume:${prefix}${slot}:${fileName}`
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

  // Lists every stored file in the Files box: audio first, then MIDI.
  const render = () => {
    const files = SLOTS.flatMap((slot) => stored[slot].map((file) => ({ slot, file })))
    filesEl.classList.toggle('empty', files.length === 0)
    filesEl.classList.toggle('full', allFull())
    filesEl.replaceChildren()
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
        await deleteFile(prefix, slot, file.name)
        if (slot === 'audio') audio.remove(file.name)
        else void midi.load(undefined)
        await refresh(slot)
      })
      row.append(name, clear)
      filesEl.append(row, volumeControl(slot, file.name))
    }
  }

  const refresh = async (slot: Slot) => {
    stored[slot] = await loadFiles(prefix, slot)
    render()
  }

  // Sorts each file by type and adds it until its type is full; a file with a name already stored replaces it.
  // Files of other types are ignored.
  const handleFiles = async (files: Iterable<File>) => {
    for (const file of files) {
      const slot = slotOf(file)
      if (!slot) continue
      if (isFull(slot) && !stored[slot].some((f) => f.name === file.name)) continue
      await saveFile(prefix, slot, file)
      addToPlayer(slot, { name: file.name, blob: file })
      await refresh(slot)
    }
  }

  input.addEventListener('change', async () => {
    await handleFiles(Array.from(input.files ?? []))
    input.value = ''
  })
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

  // Fast forward and rewind override play while on: turning one off goes back to playing or paused as before.
  // Play while winding stops the winding and plays. Fast forward and rewind keep any loop, winding round it
  // at their own speed and direction; back to start drops it (or one being marked), so the tape is free to move.
  const playButton = el<HTMLButtonElement>('.play')
  const rewindButton = el<HTMLButtonElement>('.rewind')
  const forwardButton = el<HTMLButtonElement>('.fast-forward')
  let playing = false
  let wind: Wind = 0
  const showTransport = () => {
    showPlayIcon(playButton, playing && wind === 0)
    showWindButton(rewindButton, -wind)
    showWindButton(forwardButton, wind)
    onTransportChange()
  }
  const setWind = (value: Wind) => {
    wind = value
    motor.setWind(wind)
    showTransport()
  }
  const setPlaying = (value: boolean) => {
    playing = value
    wind = 0
    motor.setWind(0)
    motor.setPlaying(playing)
    showTransport()
  }
  playButton.addEventListener('click', () => setPlaying(wind !== 0 || !playing))
  rewindButton.addEventListener('click', () => setWind(nextWind(wind, -1)))
  forwardButton.addEventListener('click', () => setWind(nextWind(wind, 1)))
  const reset = () => {
    clearLoop()
    engaged = false
    spool.reset()
    audio.reset()
    midi.reset()
  }
  el('.to-start').addEventListener('click', reset)

  // Loop: pressing it on marks where the loop starts and pressing it off marks where it ends. From then
  // on the spool, audio and MIDI each hold to the stretch between the marks once inside it, wrapping
  // round in either direction. Each marks its own position, as each keeps its own playhead.
  // Clear drops the loop, and the tape plays on from wherever it is.
  const loopButton = el<HTMLButtonElement>('.loop')
  const clearLoopButton = el<HTMLButtonElement>('.clear-loop')
  // Spool travel at the loop's marks, while marking and once set.
  let loopStart: number | undefined
  let loop: { start: number; end: number } | undefined
  // Whether the spool has been inside the loop since the last reset; only then does it hold it.
  let engaged = false
  const showLoop = () => {
    const marking = loopStart !== undefined
    loopButton.setAttribute('aria-pressed', String(marking))
    loopButton.classList.toggle('set', loop !== undefined)
    clearLoopButton.disabled = !marking && loop === undefined
    onTransportChange()
  }
  const clearLoop = () => {
    loopStart = undefined
    loop = undefined
    audio.clearLoop()
    midi.clearLoop()
    showLoop()
  }
  const markLoopStart = () => {
    clearLoop()
    loopStart = spool.getTravel()
    audio.markLoopStart()
    midi.markLoopStart()
    showLoop()
  }
  const markLoopEnd = () => {
    if (loopStart === undefined) return
    const end = spool.getTravel()
    if (Math.abs(end - loopStart) < MIN_LOOP_RADIANS) {
      clearLoop()
      return
    }
    loop = { start: Math.min(loopStart, end), end: Math.max(loopStart, end) }
    loopStart = undefined
    engaged = true
    audio.markLoopEnd()
    midi.markLoopEnd()
    showLoop()
  }
  loopButton.addEventListener('click', () => (loopStart === undefined ? markLoopStart() : markLoopEnd()))
  clearLoopButton.addEventListener('click', clearLoop)
  // The knob can't be jumped while held, so a spool dragged out of the loop wraps back in once let go.
  const holdLoop = () => {
    if (loop && !spool.isDragging()) {
      const travel = spool.getTravel()
      const inside = travel >= loop.start && travel < loop.end
      if (engaged && !inside) {
        const span = loop.end - loop.start
        spool.jump(loop.start + ((((travel - loop.start) % span) + span) % span) - travel)
      } else if (inside) {
        engaged = true
      }
    }
    requestAnimationFrame(holdLoop)
  }
  requestAnimationFrame(holdLoop)

  const bindSlider = (name: Fader, apply: (value: number) => void) => {
    const slider = el<HTMLInputElement>(`.${name}`)
    const output = el<HTMLOutputElement>(`.${name}-value`)
    const key = `slider:${name}${suffix}`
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
    spool.setSmoothing(value)
  })
  let volume = 1
  let crossfadeGain = 1
  let muted = false
  const applyVolume = () => {
    const level = muted ? 0 : volume * crossfadeGain
    audio.setMasterVolume(level)
    midiOutput.setMasterVolume(level)
  }
  const muteButton = el<HTMLButtonElement>('.mute')
  const setMuted = (value: boolean) => {
    muted = value
    showMuteButton(muteButton, muted)
    applyVolume()
    onTransportChange()
  }
  muteButton.addEventListener('click', () => setMuted(!muted))
  bindSlider('volume', (value) => {
    volume = value
    applyVolume()
  })

  return {
    audio,
    audioChannelContainer: el('.audio-out-channel'),
    isPlaying: () => playing && wind === 0,
    setPlaying,
    getWind: () => wind,
    setWind,
    reset,
    isMarkingLoop: () => loopStart !== undefined,
    hasLoop: () => loop !== undefined,
    markLoopStart,
    markLoopEnd,
    clearLoop,
    setBend: motor.setBend,
    setFader(fader, value) {
      const slider = el<HTMLInputElement>(`.${fader}`)
      const min = Number(slider.min)
      const mapped = min + (value / 127) * (Number(slider.max) - min)
      slider.value = String(fader === 'speed' ? snapSpeed(mapped) : mapped)
      // Goes through the slider's own handler, so the readout and saved value update too.
      slider.dispatchEvent(new Event('input'))
    },
    closePanels: () => showPanel(''),
    setCrossfadeGain(gain) {
      crossfadeGain = gain
      applyVolume()
    },
    isMuted: () => muted,
    setMuted,
    async restore() {
      for (const slot of SLOTS) {
        for (const file of await loadFiles(prefix, slot)) addToPlayer(slot, file)
        await refresh(slot)
      }
    },
  }
}
