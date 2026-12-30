import { BANDS, createAudioPlayer, type AudioPlayer, type Band } from './audio/player.ts'
import { createLoopRegion } from './loop-region.ts'
import { createMidiPlayer, type MidiPlayer } from './midi/player.ts'
import { createMidiOutput, type MidiOutput } from '../devices/midi-out.ts'
import { BASE_REVOLUTIONS_PER_SECOND, createMotor, nextWind, type Wind } from './motor.ts'
import { trackSpoolSpeed } from './speed.ts'
import { smoothingSeconds } from './smoothing.ts'
import { createSpool, type Spool } from './spool.ts'

// A loop shorter than this (seconds of tape at speed 1) is taken as a slip and cleared instead.
const MIN_LOOP_SECONDS = 0.05
const MIN_LOOP_RADIANS = MIN_LOOP_SECONDS * BASE_REVOLUTIONS_PER_SECOND * 2 * Math.PI
// Time constant (seconds) of the audio's rate glide at Smooth 0 while the motor drives the spool, so play,
// pause, fast forward and rewind answer quickly. By hand the worklet's longer default glide stays, to hide the
// jitter in pointer speed.
const SNAPPY_RATE_GLIDE_SECONDS = 0.03
// Seconds over which mute and unmute fade the sound out and in, so they never click.
const MUTE_FADE = 0.03

// A set loop, on each playhead in its own units: spool travel, and seconds of the audio and of the MIDI file.
// The audio or MIDI has none if it had no file (or didn't move) while the loop was marked.
export interface DeckLoop {
  spool: { start: number; end: number }
  audio?: { start: number; end: number }
  midi?: { start: number; end: number }
}

export interface Deck {
  readonly spool: Spool
  readonly audio: AudioPlayer
  readonly midi: MidiPlayer
  readonly midiOutput: MidiOutput
  // Calls `listener` whenever the deck starts or stops playing or winding, its loop changes, it is muted or a
  // band is switched.
  onChange(listener: () => void): void
  // Once a frame: moves the spool and plays what it passes.
  tick(now: number, dt: number): void

  // Playing, and not fast forwarding or rewinding.
  isPlaying(): boolean
  // Plays or pauses, ending any fast forward or rewind.
  setPlaying(playing: boolean): void
  // What the Play button does: plays when paused or winding, pauses when playing.
  togglePlaying(): void
  // Fast forward (1, 2 for double speed), rewind (-1, -2) or neither (0).
  getWind(): Wind
  // Fast forwards or rewinds, holding to any loop; back to 0, the deck plays or stays paused as it was before.
  setWind(wind: Wind): void
  // What the fast forward (1) and rewind (-1) buttons do: wind that way, then double speed, then stop.
  stepWind(direction: -1 | 1): void
  // Sends the spool and every file back to the start, dropping any loop.
  reset(): void

  // Whether a loop's start is marked and its end not yet; whether a loop is set.
  isMarkingLoop(): boolean
  hasLoop(): boolean
  // Drops any loop (or one being marked) and marks a new loop's start here.
  markLoopStart(): void
  // Marks the end of the loop being marked, if any, and starts looping.
  markLoopEnd(): void
  // What the Loop button does: marks a start, or the end of the loop being marked.
  toggleLoop(): void
  clearLoop(): void
  // The loop set, if any.
  getLoop(): Promise<DeckLoop | undefined>
  // Sets a loop (as from getLoop) and sends the spool and every file to its start; undefined clears any loop.
  setLoop(loop: DeckLoop | undefined): void

  // Muted is every band cut: the deck is then silent, without touching its volume.
  isMuted(): boolean
  // Cuts every band (muting the deck), or lets every band through.
  setMuted(muted: boolean): void
  setVolume(volume: number): void
  // The mixer's Volume, which scales the deck's own.
  setMasterVolume(volume: number): void
  // Whether the deck is in use; a deck out of use is silent, whatever its volume.
  setInUse(inUse: boolean): void
  // Whether a band (see audio/player.ts) is let through; every band is, to start with.
  isBandOn(band: Band): boolean
  // Lets a band through or cuts it. Cutting the last band mutes the deck; letting one back in unmutes it.
  setBand(band: Band, on: boolean): void

  setSpeed(speed: number): void
  setFlutter(flutter: number): void
  setSmoothing(smoothing: number): void
  setBend(bend: number): void
  // How much tape sound, 0 (clean) to 1; see audio/tape/character.ts.
  setTape(amount: number): void
}

// One spool with its own motor, audio and MIDI players.
//
// Fast forward and rewind override play while on: turning one off goes back to playing or paused as before.
// Play while winding stops the winding and plays. Fast forward and rewind keep any loop, winding round it
// at their own speed and direction; back to start drops it (or one being marked), so the tape is free to move.
//
// Loop: the first press marks where the loop starts and the second where it ends. From then on the spool,
// audio and MIDI each hold to the stretch between the marks once inside it, wrapping round in either
// direction. Each marks its own position, as each keeps its own playhead. Clear drops the loop, and the
// tape plays on from wherever it is. A loop set whole (as a saved state recalls it) sends each to its start.
export function createDeck(): Deck {
  const spool = createSpool()
  const motor = createMotor(spool)
  const audio = createAudioPlayer()
  const midiOutput = createMidiOutput()
  const midi = createMidiPlayer(midiOutput)
  // In spool travel.
  const loop = createLoopRegion(MIN_LOOP_RADIANS)
  const trackSpeed = trackSpoolSpeed(spool, (speed) => {
    audio.setRate(speed, smoothing <= 0 && !spool.isDragging() ? SNAPPY_RATE_GLIDE_SECONDS : undefined)
    midi.setSpeed(speed)
  })

  const listeners: (() => void)[] = []
  const changed = () => listeners.forEach((listener) => listener())

  let playing = false
  let wind: Wind = 0
  let volume = 1
  let masterVolume = 1
  let inUse = true
  const bands: Record<Band, boolean> = { lo: true, mid: true, hi: true }
  // The Smooth slider also slows the band sweeps (and the mute fade that goes with them).
  let smoothing = 0
  const isMuted = () => BANDS.every((band) => !bands[band])

  const applyLevel = (fade?: number) => {
    const level = isMuted() || !inUse ? 0 : volume * masterVolume
    audio.setMasterVolume(level, fade)
    midiOutput.setMasterVolume(level)
  }

  // Switches bands, fading the level when that mutes or unmutes the deck, as the filters alone can't silence it.
  // Both take as long as Smooth says: the sweep's time constant is its smoothing time, and the fade (whose
  // length is about three time constants) lasts as long as the sweep.
  const setBands = (switched: Band[], on: boolean) => {
    const wasMuted = isMuted()
    const sweep = smoothingSeconds(smoothing)
    for (const band of switched) {
      bands[band] = on
      audio.setBand(band, on, sweep)
    }
    if (isMuted() !== wasMuted) applyLevel(Math.max(MUTE_FADE, 3 * sweep))
    changed()
  }

  const setPlaying = (value: boolean) => {
    playing = value
    wind = 0
    motor.setWind(0)
    motor.setPlaying(playing)
    changed()
  }
  const setWind = (value: Wind) => {
    wind = value
    motor.setWind(wind)
    changed()
  }

  const clearLoop = () => {
    loop.clear()
    audio.clearLoop()
    midi.clearLoop()
    changed()
  }
  const markLoopStart = () => {
    clearLoop()
    loop.markStart(spool.getTravel())
    audio.markLoopStart()
    midi.markLoopStart()
    changed()
  }
  const markLoopEnd = () => {
    if (!loop.isMarking()) return
    if (!loop.markEnd(spool.getTravel())) {
      clearLoop()
      return
    }
    audio.markLoopEnd()
    midi.markLoopEnd()
    changed()
  }

  const setLoop = (value: DeckLoop | undefined) => {
    clearLoop()
    if (!value) return
    loop.set(value.spool)
    // Once let go, holdLoop wraps a held spool in.
    if (!spool.isDragging()) spool.jump(value.spool.start - spool.getTravel())
    if (value.audio) audio.setLoop(value.audio)
    if (value.midi) midi.setLoop(value.midi)
    changed()
  }

  // The knob can't be jumped while held, so a spool dragged out of the loop wraps back in once let go.
  const holdLoop = () => {
    if (spool.isDragging()) return
    const travel = spool.getTravel()
    if (loop.isOutside(travel)) spool.jump(loop.wrap(travel) - travel)
  }

  return {
    spool,
    audio,
    midi,
    midiOutput,
    onChange: (listener) => void listeners.push(listener),
    tick(now, dt) {
      spool.tick(now, dt)
      motor.tick(now, dt)
      holdLoop()
      trackSpeed(now)
      midi.tick(dt)
    },

    isPlaying: () => playing && wind === 0,
    setPlaying,
    togglePlaying: () => setPlaying(wind !== 0 || !playing),
    getWind: () => wind,
    setWind,
    stepWind: (direction) => setWind(nextWind(wind, direction)),
    reset() {
      clearLoop()
      spool.reset()
      audio.reset()
      midi.reset()
    },

    isMarkingLoop: () => loop.isMarking(),
    hasLoop: () => loop.get() !== undefined,
    markLoopStart,
    markLoopEnd,
    toggleLoop: () => (loop.isMarking() ? markLoopEnd() : markLoopStart()),
    clearLoop,
    async getLoop() {
      const audioLoop = await audio.getLoop()
      const spoolLoop = loop.get()
      const midiLoop = midi.getLoop()
      if (!spoolLoop) return undefined
      return { spool: { ...spoolLoop }, audio: audioLoop, midi: midiLoop && { ...midiLoop } }
    },
    setLoop,

    isMuted,
    setMuted: (muted) => setBands([...BANDS], !muted),
    setVolume(value) {
      volume = value
      applyLevel()
    },
    setMasterVolume(value) {
      masterVolume = value
      applyLevel()
    },
    setInUse(value) {
      inUse = value
      applyLevel()
    },
    isBandOn: (band) => bands[band],
    setBand: (band, on) => setBands([band], on),

    setSpeed: motor.setSpeed,
    setFlutter: motor.setFlutter,
    setSmoothing(value) {
      smoothing = value
      motor.setSmoothing(value)
      spool.setSmoothing(value)
    },
    setBend: motor.setBend,
    setTape: audio.setTape,
  }
}
