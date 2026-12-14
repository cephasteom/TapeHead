import workletUrl from './scrub-worklet.ts?worker&url'
import type { ScrubMessage } from './scrub-worklet.ts'
import { tapeCharacter } from './tape/character.ts'

export interface AudioPlayer {
  // Playback speed: 1 is normal, negative plays backwards.
  setRate(rate: number): void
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
  // Glides to the new level over about `fade` seconds rather than jumping, which would click.
  setMasterVolume(volume: number, fade?: number): void
  // How much tape sound, 0 (clean) to 1, moving through tape characters on the way (see tape/character.ts).
  setTape(amount: number): void
}

// Seconds over which a level change from a slider (volume, crossfader) is smoothed.
const SLIDER_FADE = 0.015

// Mixes the files on one playhead in an AudioWorklet (scrub-worklet.ts), played at whatever rate it is given.
export function createAudioPlayer(): AudioPlayer {
  let context: AudioContext | undefined
  let node: AudioWorkletNode | undefined
  let ready: Promise<void> | undefined
  const wanted = new Set<string>()
  let channel: number | undefined
  const volumes = new Map<string, number>()
  let masterVolume = 1
  let tape = 0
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
      await context.audioWorklet.addModule(workletUrl)
      node = new AudioWorkletNode(context, 'scrub', { outputChannelCount: [2] })
      send({ tape: tapeCharacter(tape) })
      master = new GainNode(context, { gain: masterVolume })
      route()
    })())

  const send = (message: ScrubMessage, transfer: Transferable[] = []) => node?.port.postMessage(message, transfer)

  return {
    setRate: (rate) => send({ rate }),
    reset: () => send({ seek: 0 }),
    markLoopStart: () => send({ loop: 'start' }),
    markLoopEnd: () => send({ loop: 'end' }),
    clearLoop: () => send({ loop: 'clear' }),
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
      send({ add: id, channels, gain: volumes.get(id) ?? 1 }, channels.map((channel) => channel.buffer))
    },
    remove(id) {
      wanted.delete(id)
      volumes.delete(id)
      send({ remove: id })
    },
  }
}
