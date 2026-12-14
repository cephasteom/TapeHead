import type { Spool } from './spool.ts'
import { trackSpoolSpeed } from './speed.ts'

// Time constant (seconds) of the playback-rate smoothing done per sample in the worklet.
const RATE_SMOOTHING_SECONDS = 0.08
// Below this speed the output fades to silence rather than holding a single sample.
const FADE_BELOW_RATE = 0.05
// Length (seconds of file) of the crossfade into a loop's start as the playhead nears its end.
const LOOP_CROSSFADE_SECONDS = 0.015

// A looping variable-rate sample player that mixes any number of files on one shared playhead.
// A plain AudioBufferSourceNode can't play backwards, so the worklet keeps its own playhead and
// reads each buffer with linear interpolation, looping each file at its own length.
// A loop holds the playhead between two marked positions once it is inside them. Over the last stretch
// before the loop's end it fades from the file there into the file just before the loop's start, so when
// it wraps the sound carries straight on without a click, in either direction.
const WORKLET_SOURCE = `
// The sample at fractional position \`at\`, wrapping round the file in either direction.
function read(source, at) {
  const size = source.length
  at = ((at % size) + size) % size
  const index = Math.floor(at)
  const next = index + 1 === size ? 0 : index + 1
  const fraction = at - index
  return source[index] * (1 - fraction) + source[next] * fraction
}

class ScrubProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.tracks = new Map()
    this.list = []
    this.length = 0
    this.position = 0
    this.rate = 0
    this.target = 0
    this.loop = undefined
    this.loopStart = undefined
    // Whether the playhead has been inside the loop since the last seek; only then does it hold it.
    this.engaged = false
    this.smoothing = 1 - Math.exp(-1 / (${RATE_SMOOTHING_SECONDS} * sampleRate))
    this.port.onmessage = ({ data }) => {
      if (data.add) {
        this.tracks.set(data.add, { channels: data.channels, gain: data.gain })
        this.update()
      } else if (data.volume) {
        const track = this.tracks.get(data.volume)
        if (track) track.gain = data.gain
      } else if (data.remove) {
        this.tracks.delete(data.remove)
        this.update()
      } else if (data.seek !== undefined) {
        this.position = Math.min(data.seek, 1) * Math.max(0, this.length - 1)
        this.engaged = false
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
        }
      } else if (data.loop === 'clear') {
        this.loop = undefined
        this.loopStart = undefined
      } else {
        this.target = data.rate
      }
    }
  }

  // The playhead loops at the longest file; shorter files loop within it.
  update() {
    this.list = Array.from(this.tracks.values())
    this.length = Math.max(0, ...this.list.map((track) => track.channels[0].length))
    if (this.length === 0) this.position = 0
    else this.position %= this.length
  }

  process(_inputs, outputs) {
    const output = outputs[0]
    const length = this.length
    if (length === 0) return true
    const crossfade = ${LOOP_CROSSFADE_SECONDS} * sampleRate
    for (let i = 0; i < output[0].length; i++) {
      this.rate += (this.target - this.rate) * this.smoothing
      this.position += this.rate
      const loop = this.loop
      // Mix weights for the file at the playhead and at the same point a loop's length earlier.
      let here = 1
      let back = 0
      let span = 0
      if (loop) {
        span = loop.end - loop.start
        const inside = this.position >= loop.start && this.position < loop.end
        if (this.engaged && !inside) {
          this.position = loop.start + (((this.position - loop.start) % span) + span) % span
        } else if (inside) {
          this.engaged = true
        }
        const fade = Math.min(crossfade, span / 2)
        const left = loop.end - this.position
        if (this.engaged && fade > 0 && left < fade) {
          // Equal power, so the level holds steady through the fade.
          const t = (1 - left / fade) * Math.PI / 2
          here = Math.cos(t)
          back = Math.sin(t)
        }
      }
      if (this.position >= length) this.position -= length
      else if (this.position < 0) this.position += length
      const gain = Math.min(1, Math.abs(this.rate) / ${FADE_BELOW_RATE})
      for (let c = 0; c < output.length; c++) output[c][i] = 0
      for (const { channels: data, gain: level } of this.list) {
        for (let c = 0; c < output.length; c++) {
          const source = data[Math.min(c, data.length - 1)]
          let value = read(source, this.position) * here
          if (back > 0) value += read(source, this.position - span) * back
          output[c][i] += value * gain * level
        }
      }
    }
    return true
  }
}
registerProcessor('scrub', ScrubProcessor)
`

export interface AudioPlayer {
  // Adds a file to the mix under `id`, replacing any file already added with that id.
  add(id: string, blob: Blob): Promise<void>
  remove(id: string): void
  // Moves every file back to its start.
  reset(): void
  // Marks where a loop starts, at the playhead now; any loop already set is dropped.
  markLoopStart(): void
  // Marks where the loop ends, at the playhead now, and starts looping between the two marks.
  markLoopEnd(): void
  clearLoop(): void
  // Switches output device ('' is the default) and returns how many channels it offers.
  setDevice(deviceId: string): Promise<number>
  // Sends the sound to one output channel (0-based), or to the first two as stereo when undefined.
  setChannel(channel: number | undefined): void
  // Scales one file's level; 1 is unchanged. Applies to the file whenever it is added.
  setVolume(id: string, volume: number): void
  // Scales the level of every file together, on top of each file's own volume; 1 is unchanged.
  setMasterVolume(volume: number): void
}

// Plays the audio at whatever speed the spool is turning, whether by hand or by the motor.
export function setupAudio(spool: Spool): AudioPlayer {
  let context: AudioContext | undefined
  let node: AudioWorkletNode | undefined
  let ready: Promise<void> | undefined
  const wanted = new Set<string>()
  let channel: number | undefined
  const volumes = new Map<string, number>()
  let masterVolume = 1
  let master: GainNode | undefined
  let routing: { splitter: ChannelSplitterNode; merger: ChannelMergerNode } | undefined

  // Wires the worklet to the destination through a merger so it can land on any one channel.
  const route = () => {
    if (!context || !node || !master) return
    node.disconnect()
    master.disconnect()
    routing?.merger.disconnect()
    const count = Math.max(2, context.destination.maxChannelCount)
    context.destination.channelCount = count
    context.destination.channelInterpretation = 'discrete'
    const splitter = context.createChannelSplitter(2)
    const merger = context.createChannelMerger(count)
    node.connect(master)
    master.connect(splitter)
    for (let i = 0; i < 2; i++) {
      splitter.connect(merger, i, channel === undefined ? i : Math.min(channel, count - 1))
    }
    merger.connect(context.destination)
    routing = { splitter, merger }
  }

  // Browsers keep the context suspended until a user gesture.
  const resume = () => void context?.resume()
  document.addEventListener('pointerdown', resume)
  document.addEventListener('keydown', resume)

  const init = () =>
    (ready ??= (async () => {
      context = new AudioContext()
      const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'text/javascript' }))
      try {
        await context.audioWorklet.addModule(url)
      } finally {
        URL.revokeObjectURL(url)
      }
      node = new AudioWorkletNode(context, 'scrub', { outputChannelCount: [2] })
      master = new GainNode(context, { gain: masterVolume })
      route()
    })())

  trackSpoolSpeed(spool, (rate) => node?.port.postMessage({ rate }))

  return {
    reset: () => node?.port.postMessage({ seek: 0 }),
    markLoopStart: () => node?.port.postMessage({ loop: 'start' }),
    markLoopEnd: () => node?.port.postMessage({ loop: 'end' }),
    clearLoop: () => node?.port.postMessage({ loop: 'clear' }),
    async setDevice(deviceId) {
      await init()
      await (context as AudioContext & { setSinkId(id: string): Promise<void> }).setSinkId(deviceId)
      route()
      return context!.destination.maxChannelCount
    },
    setVolume(id, volume) {
      volumes.set(id, volume)
      node?.port.postMessage({ volume: id, gain: volume })
    },
    setMasterVolume(volume) {
      masterVolume = volume
      if (master) master.gain.value = volume
    },
    setChannel(next) {
      channel = next
      route()
    },
    async add(id, blob) {
      wanted.add(id)
      await init()
      const decoded = await context!.decodeAudioData(await blob.arrayBuffer())
      if (!wanted.has(id)) return
      const channels = Array.from({ length: decoded.numberOfChannels }, (_, c) =>
        decoded.getChannelData(c),
      )
      node!.port.postMessage(
        { add: id, channels, gain: volumes.get(id) ?? 1 },
        channels.map((channel) => channel.buffer),
      )
    },
    remove(id) {
      wanted.delete(id)
      volumes.delete(id)
      node?.port.postMessage({ remove: id })
    },
  }
}
