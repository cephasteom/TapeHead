import { midiAccess } from './midi-access.ts'

export interface MidiOutput {
  // Starts a note on the current device and channel; the returned function ends it on that same device
  // and channel, even if the choice has changed since.
  noteOn(pitch: number, velocity: number): () => void
  // Sends a control change (e.g. 64, the sustain pedal) on the current device and channel.
  controlChange(controller: number, value: number): void
  // Scales the velocity of notes started from now on; 1 is unchanged.
  setVolume(volume: number): void
  // Scales velocity on top of the file's own volume; 1 is unchanged.
  setMasterVolume(volume: number): void
  // The output's id, or '' for none.
  setDevice(id: string): void
  // 0-15.
  setChannel(channel: number): void
}

// Sends notes to one MIDI output device and channel.
export function createMidiOutput(): MidiOutput {
  let access: MIDIAccess | undefined
  midiAccess().then((result) => (access = result), () => {})
  let deviceId = ''
  let channel = 0
  let volume = 1
  let masterVolume = 1

  const device = () => access?.outputs.get(deviceId)

  return {
    setDevice: (id) => (deviceId = id),
    setChannel: (value) => (channel = value),
    setVolume: (value) => (volume = value),
    setMasterVolume: (value) => (masterVolume = value),
    noteOn(pitch, velocity) {
      const output = device()
      const noteChannel = channel
      const scaled = Math.min(127, Math.round(velocity * volume * masterVolume * 127))
      // Velocity 0 would read as a note-off, so a note scaled down to nothing isn't sent at all.
      if (scaled < 1) return () => {}
      output?.send([0x90 | noteChannel, pitch, scaled])
      return () => output?.send([0x80 | noteChannel, pitch, 0])
    },
    controlChange(controller, value) {
      device()?.send([0xb0 | channel, controller, value])
    },
  }
}
