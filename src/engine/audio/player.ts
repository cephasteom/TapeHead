import workletUrl from './scrub-worklet.ts?worker&url'
import type { ScrubMessage, ScrubReply } from './scrub-worklet.ts'
import { tapeCharacter } from './tape/character.ts'

// The bands a deck's sound is split into; each can be switched off. Lo off cuts the lows, Hi off cuts the
// highs, and Mid off scoops a wide dip out of the middle.
export const BANDS = ['lo', 'mid', 'hi'] as const
export type Band = (typeof BANDS)[number]

export interface AudioPlayer {
  // Playback speed: 1 is normal, negative plays backwards. `glide` is the time constant (seconds) the rate
  // eases toward it with; left out, the worklet's default.
  setRate(rate: number, glide?: number): void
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
  // The loop set, in seconds of file, if any; asked of the worklet, so it counts every mark sent before.
  getLoop(): Promise<{ start: number; end: number } | undefined>
  // Sets the loop and moves the playhead to its start.
  setLoop(region: { start: number; end: number }): void
  // Switches output device ('' is the default) and returns how many channels it offers.
  setDevice(deviceId: string): Promise<number>
  // Sends the sound to output channel `first` (0-based) alone, mixed to mono, or with `stereo` to the pair
  // starting there (`first` and `first + 1`). Channels the device lacks fall back to the first pair.
  setChannel(first: number, stereo: boolean): void
  // Scales one file's level; 1 is unchanged. Applies to the file whenever it is added.
  setVolume(id: string, volume: number): void
  // Scales the level of every file together, on top of each file's own volume; 1 is unchanged.
  // Glides to the new level over about `fade` seconds rather than jumping, which would click.
  setMasterVolume(volume: number, fade?: number): void
  // How much tape sound, 0 (clean) to 1, moving through tape characters on the way (see tape/character.ts).
  setTape(amount: number): void
  // Lets a band through (on) or cuts it (off), sweeping the filter there rather than jumping, which would click.
  // `sweep` is the sweep's time constant in seconds; it is never shorter than the default, which avoids the click.
  setBand(band: Band, on: boolean, sweep?: number): void
}

// Seconds over which a level change from a slider (volume) is smoothed.
const SLIDER_FADE = 0.015

// The band filters. Lo off is a steep high-pass, Hi off a steep low-pass (each two 12dB/octave stages);
// on, they sweep out to the edges of hearing, where they pass everything. Mid off is a wide, deep dip.
const LO_CUT_HZ = 250
const LO_OPEN_HZ = 10
const HI_CUT_HZ = 2500
const MID_HZ = 1000
const MID_Q = 0.4
const MID_CUT_DB = -30
// Time constant (seconds) of the sweep when a band switches, at Smooth 0: quick, yet long enough not to click.
const BAND_SWEEP = 0.01
// A frequency ratio in cents.
const cents = (ratio: number) => 1200 * Math.log2(ratio)
// How far past half the sample rate Hi aims when it opens. The browser clamps the filter there, where it stops
// filtering at all; without it the sweep would only creep towards that point, leaving the filter's poles all but
// on the unit circle, where rounding errors ring and build up.
const HI_OPEN_OVERSHOOT_CENTS = 100

// Mixes the files on one playhead in an AudioWorklet (scrub-worklet.ts), played at whatever rate it is given.
export function createAudioPlayer(): AudioPlayer {
  let context: AudioContext | undefined
  let node: AudioWorkletNode | undefined
  let ready: Promise<void> | undefined
  // The latest file added under each id, so one that is slow to decode can't replace a later one.
  const wanted = new Map<string, Blob>()
  let output = { first: 0, stereo: true }
  const volumes = new Map<string, number>()
  let masterVolume = 1
  let tape = 0
  let master: GainNode | undefined
  const bands: Record<Band, boolean> = { lo: true, mid: true, hi: true }
  let filters: { lo: BiquadFilterNode[]; mid: BiquadFilterNode[]; hi: BiquadFilterNode[] } | undefined
  let routing: { splitter: ChannelSplitterNode; merger: ChannelMergerNode } | undefined
  // Waiting for the worklet's answers to 'get' loop messages, which come back in the order asked.
  const loopRequests: ((loop: ScrubReply['loop']) => void)[] = []

  // Where each band's filters sit when the band is on or off. Lo and Hi sweep the filters' detune (cents) around
  // their cut frequency rather than the frequency itself, so the sweep moves evenly in pitch and takes the same
  // time opening as closing; a sweep in hertz rushes through the highs and crawls through the lows. Mid sweeps
  // its gain in dB, which is even already.
  const applyBand = (band: Band, fade = BAND_SWEEP) => {
    if (!context || !filters) return
    const on = bands[band]
    for (const filter of filters[band]) {
      const param = band === 'mid' ? filter.gain : filter.detune
      const target =
        band === 'lo' ? (on ? cents(LO_OPEN_HZ / LO_CUT_HZ) : 0)
        : band === 'hi' ? (on ? cents(context.sampleRate / 2 / HI_CUT_HZ) + HI_OPEN_OVERSHOOT_CENTS : 0)
        : on ? 0 : MID_CUT_DB
      param.cancelScheduledValues(context.currentTime)
      param.setTargetAtTime(target, context.currentTime, fade)
    }
  }

  // The last node before the output routing: the worklet, then the master gain, then the band filters.
  let chainEnd: AudioNode | undefined
  const buildChain = (context: AudioContext, node: AudioWorkletNode, master: GainNode) => {
    const pair = (type: BiquadFilterType, frequency: number) =>
      [0, 1].map(() => new BiquadFilterNode(context, { type, frequency, Q: Math.SQRT1_2 }))
    filters = {
      lo: pair('highpass', LO_CUT_HZ),
      mid: [new BiquadFilterNode(context, { type: 'peaking', frequency: MID_HZ, Q: MID_Q })],
      hi: pair('lowpass', HI_CUT_HZ),
    }
    const chain: AudioNode[] = [node, master, ...filters.lo, ...filters.mid, ...filters.hi]
    for (let i = 1; i < chain.length; i++) chain[i - 1].connect(chain[i])
    chainEnd = chain[chain.length - 1]
    // Start where the bands already are, without sweeping in.
    for (const band of BANDS) applyBand(band, 0.001)
  }

  // Wires the end of the chain to the destination through a merger so it can land on any one channel.
  const route = () => {
    if (!context || !chainEnd) return
    chainEnd.disconnect()
    routing?.merger.disconnect()
    const count = Math.max(2, context.destination.maxChannelCount)
    context.destination.channelCount = count
    context.destination.channelInterpretation = 'discrete'
    const splitter = context.createChannelSplitter(2)
    const merger = context.createChannelMerger(count)
    chainEnd.connect(splitter)
    const fits = output.first + (output.stereo ? 1 : 0) < count
    const first = fits ? output.first : 0
    const stereo = fits ? output.stereo : true
    for (let i = 0; i < 2; i++) splitter.connect(merger, i, stereo ? first + i : first)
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
      await context.audioWorklet.addModule(workletUrl)
      node = new AudioWorkletNode(context, 'scrub', { outputChannelCount: [2] })
      node.port.onmessage = ({ data }: MessageEvent<ScrubReply>) => loopRequests.shift()?.(data.loop)
      send({ tape: tapeCharacter(tape) })
      master = new GainNode(context, { gain: masterVolume })
      buildChain(context, node, master)
      route()
    })())

  const send = (message: ScrubMessage, transfer: Transferable[] = []) => node?.port.postMessage(message, transfer)

  return {
    setRate: (rate, glide) => send({ rate, glide }),
    reset: () => send({ seek: 0 }),
    markLoopStart: () => send({ loop: 'start' }),
    markLoopEnd: () => send({ loop: 'end' }),
    clearLoop: () => send({ loop: 'clear' }),
    getLoop() {
      if (!node) return Promise.resolve(undefined)
      return new Promise((resolve) => {
        loopRequests.push(resolve)
        send({ loop: 'get' })
      })
    },
    setLoop: (region) => send({ loop: region }),
    async setDevice(deviceId) {
      await init()
      await (context as AudioContext & { setSinkId(id: string): Promise<void> }).setSinkId(deviceId)
      route()
      return context!.destination.maxChannelCount
    },
    setVolume(id, volume) {
      volumes.set(id, volume)
      send({ volume: id, gain: volume })
    },
    setMasterVolume(volume, fade = SLIDER_FADE) {
      masterVolume = volume
      if (!context || !master) return
      // setTargetAtTime glides from wherever the gain is now, even mid-fade; ~3 time constants reach the target.
      master.gain.cancelScheduledValues(context.currentTime)
      master.gain.setTargetAtTime(volume, context.currentTime, fade / 3)
    },
    setTape(amount) {
      tape = amount
      send({ tape: tapeCharacter(tape) })
    },
    setBand(band, on, sweep = BAND_SWEEP) {
      bands[band] = on
      applyBand(band, Math.max(BAND_SWEEP, sweep))
    },
    setChannel(first, stereo) {
      output = { first, stereo }
      route()
    },
    async add(id, blob) {
      wanted.set(id, blob)
      await init()
      const decoded = await context!.decodeAudioData(await blob.arrayBuffer())
      if (wanted.get(id) !== blob) return
      const channels = Array.from({ length: decoded.numberOfChannels }, (_, c) =>
        decoded.getChannelData(c),
      )
      send({ add: id, channels, gain: volumes.get(id) ?? 1 }, channels.map((channel) => channel.buffer))
    },
    remove(id) {
      wanted.delete(id)
      volumes.delete(id)
      send({ remove: id })
    },
  }
}
