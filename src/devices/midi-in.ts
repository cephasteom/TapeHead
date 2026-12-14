import { midiAccess } from './midi-access.ts'

// The device choice that listens to every connected input at once.
export const ALL_DEVICES = '*'

export interface MidiInput {
  // Calls `handler` with each channel message from the chosen device (or every device) that is on the
  // chosen channel (or any channel).
  onMessage(handler: (data: Uint8Array) => void): void
  // An input's id, ALL_DEVICES for every input, or '' for none.
  setDevice(id: string): void
  // 0-15, or undefined for any channel.
  setChannel(channel: number | undefined): void
}

export function createMidiInput(): MidiInput {
  const handlers: ((data: Uint8Array) => void)[] = []
  let access: MIDIAccess | undefined
  let deviceId = ''
  let channel: number | undefined
  // Inputs currently wired to `receive`: one device, or every device.
  let listening: MIDIInput[] = []

  const receive = (event: MIDIMessageEvent) => {
    const data = event.data
    if (!data || data.length === 0) return
    // System messages (0xF0 and up) carry no channel, so a channel filter drops them.
    if (channel !== undefined && (data[0] >= 0xf0 || (data[0] & 0x0f) !== channel)) return
    for (const handler of handlers) handler(data)
  }

  const listen = () => {
    for (const input of listening) input.onmidimessage = null
    if (!access || deviceId === '') listening = []
    else if (deviceId === ALL_DEVICES) listening = Array.from(access.inputs.values())
    else listening = [access.inputs.get(deviceId)].filter((input) => input !== undefined)
    for (const input of listening) input.onmidimessage = receive
  }

  midiAccess().then((result) => {
    access = result
    listen()
  }, () => {})

  return {
    onMessage: (handler) => void handlers.push(handler),
    setDevice(id) {
      deviceId = id
      listen()
    },
    setChannel: (value) => (channel = value),
  }
}
