import { savedSelect } from './saved-select.ts'

// The device option that listens to every connected input at once.
const ALL_DEVICES = '*'

export interface MidiInput {
  // Calls `handler` with each channel message from the selected device (or every device, when "All"
  // is selected) that matches the selected channel (or any channel, when "All" is selected).
  onMessage(handler: (data: Uint8Array) => void): void
}

// Renders the device dropdown into `deviceContainer` and the channel dropdown into
// `channelContainer`, and listens to the selected device, or to all of them.
export function setupMidiInput(deviceContainer: HTMLElement, channelContainer: HTMLElement): MidiInput {
  deviceContainer.innerHTML = `
    <label class="control">
      <span>MIDI in</span>
      <select class="midi-in-device" disabled><option>No MIDI access</option></select>
    </label>
  `
  channelContainer.innerHTML = `
    <label class="control">
      <span>MIDI in channel</span>
      <select class="midi-in-channel">
        <option value="">All</option>
        ${Array.from({ length: 16 }, (_, i) => `<option value="${i}">${i + 1}</option>`).join('')}
      </select>
    </label>
  `
  const deviceSelect = deviceContainer.querySelector<HTMLSelectElement>('.midi-in-device')!
  const channelSelect = channelContainer.querySelector<HTMLSelectElement>('.midi-in-channel')!
  const savedDevice = savedSelect(deviceSelect, 'midi-in-device')
  const savedChannel = savedSelect(channelSelect, 'midi-in-channel')
  savedChannel.restore()
  channelSelect.addEventListener('change', savedChannel.save)
  const handlers: ((data: Uint8Array) => void)[] = []
  let access: MIDIAccess | undefined
  // Inputs currently wired to `receive`: one device, or every device when "All" is selected.
  let listening: MIDIInput[] = []

  const receive = (event: MIDIMessageEvent) => {
    const data = event.data
    if (!data || data.length === 0) return
    // System messages (0xF0 and up) carry no channel, so a channel filter drops them.
    if (channelSelect.value !== '' && (data[0] >= 0xf0 || (data[0] & 0x0f) !== Number(channelSelect.value))) return
    for (const handler of handlers) handler(data)
  }

  const listen = () => {
    for (const input of listening) input.onmidimessage = null
    if (!access || deviceSelect.disabled) listening = []
    else if (deviceSelect.value === ALL_DEVICES) listening = Array.from(access.inputs.values())
    else listening = [access.inputs.get(deviceSelect.value)].filter((input) => input !== undefined)
    for (const input of listening) input.onmidimessage = receive
  }

  const refreshDevices = () => {
    if (!access) return
    const previous = deviceSelect.value
    deviceSelect.replaceChildren()
    for (const input of access.inputs.values()) deviceSelect.add(new Option(input.name ?? input.id, input.id))
    deviceSelect.disabled = deviceSelect.options.length === 0
    // "All" leads the list, so it is also the choice when nothing has been picked yet.
    if (!deviceSelect.disabled) deviceSelect.add(new Option('All', ALL_DEVICES), 0)
    if (deviceSelect.disabled) deviceSelect.add(new Option('No MIDI devices'))
    else if (!savedDevice.restore() && (previous === ALL_DEVICES || access.inputs.has(previous))) deviceSelect.value = previous
    listen()
  }

  if (!navigator.requestMIDIAccess) {
    deviceSelect.options[0].text = 'MIDI not supported in this browser'
  } else {
    navigator
      .requestMIDIAccess()
      .then((result) => {
        access = result
        access.addEventListener('statechange', refreshDevices)
        refreshDevices()
      })
      .catch(() => (deviceSelect.options[0].text = 'MIDI access denied'))
  }
  deviceSelect.addEventListener('change', () => {
    savedDevice.save()
    listen()
  })

  return {
    onMessage(handler) {
      handlers.push(handler)
    },
  }
}
