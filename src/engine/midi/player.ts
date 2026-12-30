import type { MidiOutput } from '../../devices/midi-out.ts'
import { createLoopRegion } from '../loop-region.ts'
import { parseMidi, type MidiSong, type Note } from './file.ts'

// Where a controller sits before the file first sets it. Only the pedals have a natural resting
// value; for the rest, nothing is sent until the file says something.
const RESTING_CONTROLLERS = [64, 65, 66, 67, 68, 69]

export interface MidiPlayer {
  load(blob: Blob | undefined): Promise<void>
  // Playback speed: 1 is normal, negative plays backwards, 0 stops (ending any notes).
  setSpeed(speed: number): void
  // Once a frame: moves the playhead `dt` seconds' worth at the current speed, playing the notes it passes.
  tick(dt: number): void
  // Moves back to the start of the file, sending all notes off and sustain pedal off first.
  reset(): void
  // Marks where a loop starts, at the playhead now; any loop already set is dropped.
  markLoopStart(): void
  // Marks where the loop ends, at the playhead now, and starts looping between the two marks.
  markLoopEnd(): void
  clearLoop(): void
  // The loop set, in seconds of the file, if any.
  getLoop(): { start: number; end: number } | undefined
  // Sets the loop and moves the playhead to its start.
  setLoop(region: { start: number; end: number }): void
}

interface Voice {
  pitch: number
  end(): void
  // How much more of the file the playhead must cover before the note ends.
  remaining: number
}

// Scrubs through the notes at whatever speed it is given, sending them to the MIDI output. Notes start
// when the playhead passes them, in either direction. Pitch is fixed; a note lasts as long as the playhead
// takes to cover its length, so faster turning means shorter notes.
export function createMidiPlayer(output: MidiOutput): MidiPlayer {
  let song: MidiSong | undefined
  let loadToken = 0
  let position = 0
  let speed = 0
  let voices: Voice[] = []
  const loop = createLoopRegion()

  const release = (voice: Voice) => voice.end()

  // Controllers are state rather than events, so after every move each one is set to whatever the
  // file has at the playhead. That also gives the right value when scrubbing backwards or seeking.
  const sentControllers = new Map<number, number>()
  const sendControllers = () => {
    for (const [controller, changes] of song?.controllers ?? []) {
      const index = firstIndex(changes, (change) => change.time > position) - 1
      const value = index >= 0 ? changes[index].value : RESTING_CONTROLLERS.includes(controller) ? 0 : undefined
      if (value === undefined || sentControllers.get(controller) === value) continue
      sentControllers.set(controller, value)
      output.controlChange(controller, value)
    }
  }

  const releaseAll = () => {
    voices.forEach(release)
    voices = []
  }

  const strike = (note: Note) => {
    // A note that's still sounding must end before the same pitch is struck again.
    const again = voices.find((voice) => voice.pitch === note.pitch)
    if (again) {
      release(again)
      voices = voices.filter((voice) => voice !== again)
    }
    voices.push({
      pitch: note.pitch,
      end: output.noteOn(note.pitch, note.velocity),
      remaining: note.duration,
    })
  }

  // First index of a time-sorted list at which `reached` holds.
  const firstIndex = <T>(items: T[], reached: (item: T) => boolean) => {
    let lo = 0
    let hi = items.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (reached(items[mid])) hi = mid
      else lo = mid + 1
    }
    return lo
  }

  const strikeBetween = (from: number, to: number) => {
    const { notes } = song!
    for (let i = firstIndex(notes, (note) => note.start >= from); i < notes.length && notes[i].start < to; i++) strike(notes[i])
  }

  const tick = (dt: number) => {
    if (song && song.duration > 0 && speed !== 0) {
      const { duration } = song
      const delta = speed * dt
      const next = position + delta
      const wraps = loop.isOutside(next)
      // Each range is a stretch of the file the playhead just covered; looping can split it in two.
      if (wraps) {
        const { start, end } = loop.get()!
        const span = end - start
        if (next >= end) {
          strikeBetween(position, end)
          position = start + ((next - end) % span)
          strikeBetween(start, position)
        } else {
          strikeBetween(start, position)
          position = end - ((start - next) % span)
          strikeBetween(position, end)
        }
      } else if (next >= duration) {
        strikeBetween(position, duration)
        strikeBetween(0, next % duration)
      } else if (next < 0) {
        strikeBetween(0, position)
        strikeBetween(duration + (next % duration), duration)
      } else {
        strikeBetween(Math.min(position, next), Math.max(position, next))
      }
      if (!wraps) position = ((next % duration) + duration) % duration
      voices = voices.filter((voice) => {
        voice.remaining -= Math.abs(delta)
        if (voice.remaining > 0) return true
        release(voice)
        return false
      })
      sendControllers()
    }
  }

  return {
    tick,
    setSpeed(value) {
      speed = value
      if (value === 0) releaseAll()
    },
    reset() {
      releaseAll()
      // Back to a clean slate on the output, whatever was sounding before: all notes off (123) and the
      // sustain pedal up. The file's own controllers at the start are then sent again below.
      output.controlChange(123, 0)
      output.controlChange(64, 0)
      sentControllers.set(64, 0)
      position = 0
      loop.disengage()
      if (song) sendControllers()
    },
    markLoopStart: () => loop.markStart(position),
    markLoopEnd: () => void loop.markEnd(position),
    clearLoop: () => loop.clear(),
    getLoop: () => loop.get(),
    setLoop(region) {
      releaseAll()
      loop.set(region)
      position = region.start
      if (song) sendControllers()
    },
    async load(blob) {
      const token = ++loadToken
      releaseAll()
      // Don't leave a pedal held down from the previous file.
      for (const controller of RESTING_CONTROLLERS) {
        if ((sentControllers.get(controller) ?? 0) !== 0) output.controlChange(controller, 0)
      }
      sentControllers.clear()
      song = undefined
      position = 0
      if (!blob) return
      const parsed = parseMidi(await blob.arrayBuffer())
      if (token !== loadToken) return
      song = parsed
      sendControllers()
    },
  }
}
