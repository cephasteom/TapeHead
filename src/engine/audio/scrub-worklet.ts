// Runs on the audio thread, as an AudioWorklet; engine/audio/player.ts loads it and sends it messages.
//
// A looping variable-rate sample player that mixes any number of files on one shared playhead.
// A plain AudioBufferSourceNode can't play backwards, so this keeps its own playhead and reads each
// buffer with linear interpolation, looping each file at its own length.
// A loop holds the playhead between two marked positions once it is inside them (as engine/loop-region.ts
// does for the spool and MIDI). Over the last stretch before the loop's end it fades from the file there
// into the file just before the loop's start, so when it wraps the sound carries straight on without a
// click, in either direction. A loop marked while playing forwards ends right at the playhead, already past
// that stretch, so the first wrap fades over the stretch just after the end instead, then jumps.
// A loop set whole moves the playhead to its start, fading from where it was into there so it doesn't pop.
// The mix then goes through the reel's tape (tape/tape.ts), whose sound follows the playback speed.

import type { TapeParams } from './tape/character.ts'
import { createTape, FADE_BELOW_RATE, type Tape } from './tape/tape.ts'

// The AudioWorkletGlobalScope isn't in TypeScript's DOM library.
declare const sampleRate: number
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void

// Time constant (seconds) of the playback-rate smoothing done per sample, unless a rate message gives its own.
const RATE_SMOOTHING_SECONDS = 0.08
// Within this of its target the rate snaps to it, so a rate easing to 0 lands on 0 rather than creeping on
// through denormal numbers (which are slow, and would feed the tape a stream of them).
const RATE_SNAP = 1e-6
// The fastest the playhead goes, in samples per sample, whatever it is sent.
const MAX_RATE = 64
// Length (seconds of file) of the crossfade into a loop's start as the playhead nears its end.
const LOOP_CROSSFADE_SECONDS = 0.015
// Length (seconds) of the crossfade when a loop set whole moves the playhead.
const JUMP_CROSSFADE_SECONDS = 0.015

export type ScrubMessage =
  | { add: string; channels: Float32Array[]; gain: number }
  | { volume: string; gain: number }
  | { remove: string }
  | { seek: number }
  | { loop: 'start' | 'end' | 'clear' | 'get' }
  // Sets the loop (in seconds of file) and moves the playhead to its start.
  | { loop: { start: number; end: number } }
  | { rate: number; glide?: number }
  | { tape: TapeParams }

// The answer to a 'get' loop message: the loop in seconds of file, if one is set.
export type ScrubReply = { loop: { start: number; end: number } | undefined }

interface Track {
  channels: Float32Array[]
  gain: number
}

// The sample at fractional position `at`, wrapping round the file in either direction.
function read(source: Float32Array, at: number) {
  const size = source.length
  at = ((at % size) + size) % size
  const index = Math.floor(at)
  const next = index + 1 === size ? 0 : index + 1
  const fraction = at - index
  return source[index] * (1 - fraction) + source[next] * fraction
}

class ScrubProcessor extends AudioWorkletProcessor {
  tracks = new Map<string, Track>()
  list: Track[] = []
  length = 0
  position = 0
  rate = 0
  target = 0
  loop: { start: number; end: number } | undefined
  loopStart: number | undefined
  // Whether the playhead has been inside the loop since the last seek; only then does it hold it.
  engaged = false
  // Whether the loop's end was just marked at the playhead, so its first wrap fades past the end (see above).
  overrun = false
  // While a jump fades in: where the playhead was, carrying on at the same rate as it fades out, and how many
  // samples of the fade are left.
  jumpFrom = 0
  jumpLeft = 0
  smoothing = 1 - Math.exp(-1 / (RATE_SMOOTHING_SECONDS * sampleRate))
  // Created by the first tape message, which player.ts sends as soon as the worklet starts.
  tape: Tape | undefined
  // The playback rate at each sample of the block, for the tape.
  rates = new Float32Array(128)

  constructor() {
    super()
    this.port.onmessage = ({ data }: MessageEvent<ScrubMessage>) => this.receive(data)
  }

  receive(data: ScrubMessage) {
    if ('add' in data) {
      this.tracks.set(data.add, { channels: data.channels, gain: data.gain })
      this.update()
    } else if ('volume' in data) {
      const track = this.tracks.get(data.volume)
      if (track) track.gain = data.gain
    } else if ('remove' in data) {
      this.tracks.delete(data.remove)
      this.update()
    } else if ('seek' in data) {
      this.position = Math.min(data.seek, 1) * Math.max(0, this.length - 1)
      this.engaged = false
    } else if ('loop' in data) {
      if (typeof data.loop === 'object') {
        this.loop = { start: data.loop.start * sampleRate, end: data.loop.end * sampleRate }
        this.loopStart = undefined
        this.jumpFrom = this.position
        this.jumpLeft = Math.round(JUMP_CROSSFADE_SECONDS * sampleRate)
        this.position = this.loop.start
        this.engaged = true
        this.overrun = false
      } else if (data.loop === 'get') {
        const loop = this.loop && { start: this.loop.start / sampleRate, end: this.loop.end / sampleRate }
        this.port.postMessage({ loop } satisfies ScrubReply)
      } else if (data.loop === 'start') {
        this.loop = undefined
        this.loopStart = this.position
      } else if (data.loop === 'end') {
        if (this.loopStart === undefined) return
        const start = Math.min(this.loopStart, this.position)
        const end = Math.max(this.loopStart, this.position)
        this.loopStart = undefined
        if (end > start) {
          this.loop = { start, end }
          this.engaged = true
          this.overrun = true
        }
      } else {
        this.loop = undefined
        this.loopStart = undefined
      }
    } else if ('tape' in data) {
      if (this.tape) this.tape.set(data.tape)
      else this.tape = createTape(sampleRate, data.tape)
    } else {
      // A rate that isn't a number would leave the playhead lost for good, so it counts as stopped.
      this.target = Number.isFinite(data.rate) ? Math.max(-MAX_RATE, Math.min(MAX_RATE, data.rate)) : 0
      this.smoothing = 1 - Math.exp(-1 / ((data.glide ?? RATE_SMOOTHING_SECONDS) * sampleRate))
    }
  }

  // The playhead loops at the longest file; shorter files loop within it.
  update() {
    this.list = Array.from(this.tracks.values())
    this.length = Math.max(0, ...this.list.map((track) => track.channels[0].length))
    if (this.length === 0) this.position = 0
    else this.position %= this.length
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]) {
    const output = outputs[0]
    const length = this.length
    if (length === 0) return true
    const crossfade = LOOP_CROSSFADE_SECONDS * sampleRate
    if (this.rates.length !== output[0].length) this.rates = new Float32Array(output[0].length)
    for (let i = 0; i < output[0].length; i++) {
      this.rate += (this.target - this.rate) * this.smoothing
      if (Math.abs(this.target - this.rate) < RATE_SNAP) this.rate = this.target
      this.position += this.rate
      this.rates[i] = this.rate
      const loop = this.loop
      // Mix weights for the file at the playhead and at the same point a loop's length earlier.
      let here = 1
      let back = 0
      let span = 0
      if (loop) {
        span = loop.end - loop.start
        const fade = Math.min(crossfade, span / 2)
        const past = this.position - loop.end
        const inside = this.position >= loop.start && this.position < loop.end
        if (this.overrun && past >= 0 && past < fade) {
          // Past the end, the file carries on as it fades into the same point a loop's length earlier.
          const t = ((past / fade) * Math.PI) / 2
          here = Math.cos(t)
          back = Math.sin(t)
        } else if (this.engaged && !inside) {
          this.overrun = false
          this.position = loop.start + ((((this.position - loop.start) % span) + span) % span)
        } else if (inside) {
          this.engaged = true
          this.overrun = false
        }
        const left = loop.end - this.position
        if (back === 0 && this.engaged && fade > 0 && left >= 0 && left < fade) {
          // Equal power, so the level holds steady through the fade.
          const t = ((1 - left / fade) * Math.PI) / 2
          here = Math.cos(t)
          back = Math.sin(t)
        }
      }
      if (this.position >= length) this.position -= length
      else if (this.position < 0) this.position += length
      if (!Number.isFinite(this.position)) this.position = 0
      const gain = Math.min(1, Math.abs(this.rate) / FADE_BELOW_RATE)
      // Equal power between the old playhead and the new while a jump fades in.
      let into = 1
      let from = 0
      if (this.jumpLeft > 0) {
        this.jumpFrom += this.rate
        const t = ((1 - this.jumpLeft / (JUMP_CROSSFADE_SECONDS * sampleRate)) * Math.PI) / 2
        into = Math.sin(t)
        from = Math.cos(t)
        this.jumpLeft--
      }
      for (let c = 0; c < output.length; c++) output[c][i] = 0
      for (const { channels: data, gain: level } of this.list) {
        for (let c = 0; c < output.length; c++) {
          const source = data[Math.min(c, data.length - 1)]
          let value = read(source, this.position) * here
          if (back > 0) value += read(source, this.position - span) * back
          value *= into
          if (from > 0) value += read(source, this.jumpFrom) * from
          output[c][i] += value * gain * level
        }
      }
    }
    this.tape?.process(output, this.rates)
    return true
  }
}

registerProcessor('scrub', ScrubProcessor)
