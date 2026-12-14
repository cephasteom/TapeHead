import { savedSelect } from './saved-select.ts'

export interface MidiOutput {
  // Starts a note on the currently selected device and channel; the returned function ends it
  // on that same device and channel, even if the selection has changed since.
  noteOn(pitch: number, velocity: number): () => void
  // Sends a control change (e.g. 64, the sustain pedal) on the selected device and channel.
  controlChange(controller: number, value: number): void
  // Scales the velocity of notes started from now on; 1 is unchanged.
  setVolume(volume: number): void
  // Scales velocity on top of the file's own volume; 1 is unchanged.
  setMasterVolume(volume: number): void
}

// Renders the device dropdown into `deviceContainer` and the channel dropdown into
// `channelContainer`, and sends notes to the selection. `keySuffix` keeps each deck's choices apart.
export function setupMidiOutput(
  deviceContainer: HTMLElement,
  channelContainer: HTMLElement,
  keySuffix = '',
): MidiOutput {
  deviceContainer.innerHTML = `
    <label class="control">
      <span>MIDI out</span>
      <select class="midi-device" disabled><option>No MIDI access</option></select>
    </label>
  `
  channelContainer.innerHTML = `
    <label class="control">
      <span>MIDI out channel</span>
      <select class="midi-channel">
        ${Array.from({ length: 16 }, (_, i) => `<option value="${i}">${i + 1}</option>`).join('')}
      </select>
    </label>
  `
  const deviceSelect = deviceContainer.querySelector<HTMLSelectElement>('.midi-device')!
  const channelSelect = channelContainer.querySelector<HTMLSelectElement>('.midi-channel')!
  const savedDevice = savedSelect(deviceSelect, `midi-out-device${keySuffix}`)
  const savedChannel = savedSelect(channelSelect, `midi-out-channel${keySuffix}`)
  savedChannel.restore()
  channelSelect.addEventListener('change', savedChannel.save)
  deviceSelect.addEventListener('change', savedDevice.save)
  let access: MIDIAccess | undefined
  let volume = 1
  let masterVolume = 1

  const selectedOutput = () => access?.outputs.get(deviceSelect.value)

  const refreshDevices = () => {
    if (!access) return
    const previous = deviceSelect.value
    deviceSelect.replaceChildren()
    for (const output of access.outputs.values()) {
      const option = new Option(output.name ?? output.id, output.id)
      deviceSelect.add(option)
    }
    deviceSelect.disabled = deviceSelect.options.length === 0
    if (deviceSelect.disabled) deviceSelect.add(new Option('No MIDI devices'))
    else if (!savedDevice.restore() && access.outputs.has(previous)) deviceSelect.value = previous
  }

  if (!navigator.requestMIDIAccess) {
    deviceSelect.options[0].text = 'MIDI not supported in this browser'
  } else {
    navigator
      .requestMIDIAccess()
      .then((result) => {
        access = result
        access.onstatechange = refreshDevices
        refreshDevices()
      })
      .catch(() => (deviceSelect.options[0].text = 'MIDI access denied'))
  }

  return {
    setVolume(next) {
      volume = next
    },
    setMasterVolume(next) {
      masterVolume = next
    },
    noteOn(pitch, velocity) {
      const output = selectedOutput()
      const channel = channelSelect.selectedIndex
      const scaled = Math.min(127, Math.round(velocity * volume * masterVolume * 127))
      // Velocity 0 would read as a note-off, so a note scaled down to nothing isn't sent at all.
      if (scaled < 1) return () => {}
      output?.send([0x90 | channel, pitch, scaled])
      return () => output?.send([0x80 | channel, pitch, 0])
    },
    controlChange(controller, value) {
      selectedOutput()?.send([0xb0 | channelSelect.selectedIndex, controller, value])
    },
  }
}
