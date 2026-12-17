import type { AudioPlayer } from '../engine/audio/player.ts'
import { watchMidiDevices } from '../devices/midi-access.ts'
import { ALL_DEVICES, type MidiInput } from '../devices/midi-in.ts'
import type { MidiOutput } from '../devices/midi-out.ts'
import { keys, setting } from '../settings.ts'
import { MIDI_CHANNELS, renderSelect, setChoices, showUnavailable, type Choice } from './device-select.ts'
import { savedSelect, type SavedSelect } from './saved-select.ts'

// The Routing dropdowns: which device and channel each player sends to, and which MIDI input drives the
// controls. Every choice is remembered.

// A deck's chosen device and channel for one kind of output, as the dropdowns' values.
export interface Route {
  device: string
  channel: string
}

export interface RouteSelects {
  // The choices, even if the device is unplugged; '' for a device never chosen.
  get(): Route
  // Makes the choices as if picked from the dropdowns, quietly using the first device while the chosen one is missing.
  set(route: Route): void
}

const routeOf = (savedDevice: SavedSelect, savedChannel: SavedSelect): Route => ({
  device: savedDevice.stored() ?? '',
  channel: savedChannel.stored() ?? '',
})

// Before each deck had its own audio device there was one for them all, saved under what is now the first deck's
// key. A deck with no choice of its own yet takes that one, and saves it, so that the first deck's later changes
// don't carry over to it.
function inheritAudioDevice(deck: number) {
  const own = setting(keys.select('audio-device', deck))
  if (own.get() === null) own.set(setting(keys.select('audio-device', 0)).get() ?? '')
}

// Renders a deck's audio out device dropdown into `deviceContainer` and channel dropdown into
// `channelContainer`, remembering the choices and passing them to `audio`.
export function mountAudioOutputSelects(audio: AudioPlayer, deviceContainer: HTMLElement, channelContainer: HTMLElement, deck: number): RouteSelects {
  inheritAudioDevice(deck)
  const deviceSelect = renderSelect(deviceContainer, 'Audio out', 'audio-device', [['Default', '']])
  const channelSelect = renderSelect(channelContainer, 'Channel', 'audio-channel', [['1-2', '']])
  channelSelect.ariaLabel = 'Audio out channel'
  const savedDevice = savedSelect(deviceSelect, keys.select('audio-device', deck))
  const savedChannel = savedSelect(channelSelect, keys.select('audio-channel', deck))
  // The device the audio is actually playing through, once it has been set.
  let applied: string | undefined

  // '' is the pair 1-2, 'p<n>' the pair starting at channel n (0-based), and '<n>' channel n alone.
  // ('' and '<n>' are the values saved before pairs were offered, so they keep their meaning.)
  const applyChannel = () => {
    const value = channelSelect.value
    if (value === '') audio.setChannel(0, true)
    else if (value.startsWith('p')) audio.setChannel(Number(value.slice(1)), true)
    else audio.setChannel(Number(value), false)
  }
  // The channel choices depend on the device, so rebuild them and pick the saved one if it still fits,
  // else 1-2. Each channel alone comes first, then the stereo pairs.
  const refreshChannels = (count: number) => {
    const choices: Choice[] = []
    if (count > 2) {
      for (let i = 0; i < count; i++) choices.push([`${i + 1}`, `${i}`])
      for (let i = 0; i + 1 < count; i += 2) choices.push([`${i + 1}-${i + 2}`, i === 0 ? '' : `p${i}`])
    } else choices.push(['1-2', ''])
    const previous = channelSelect.value
    setChoices(channelSelect, savedChannel, choices)
    if (!savedChannel.restore() && !choices.some(([, value]) => value === previous)) channelSelect.value = ''
    channelSelect.disabled = count <= 2
    applyChannel()
  }

  // Switches to the selected device. `quiet` skips the alert for switches the user didn't ask for.
  const applyDevice = async (quiet: boolean): Promise<void> => {
    const deviceId = deviceSelect.value
    applied = deviceId
    try {
      refreshChannels(await audio.setDevice(deviceId))
    } catch {
      if (!quiet) alert('Could not switch to that audio device.')
      deviceSelect.value = ''
      if (!quiet) savedDevice.save()
      if (deviceId !== '') await applyDevice(true)
    }
  }

  const refreshDevices = async () => {
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter(
      (device) => device.kind === 'audiooutput' && device.deviceId !== 'default',
    )
    setChoices(deviceSelect, savedDevice, [
      ['Default', ''],
      ...devices.map((device, i): Choice => [device.label || `Output ${i + 1}`, device.deviceId]),
    ])
    if (deviceSelect.value !== applied) await applyDevice(true)
  }

  const supported = navigator.mediaDevices?.enumerateDevices !== undefined && 'setSinkId' in AudioContext.prototype
  const selects: RouteSelects = {
    get: () => routeOf(savedDevice, savedChannel),
    set({ device, channel }) {
      savedDevice.store(device)
      savedChannel.store(channel)
      if (!supported) return
      if (!savedDevice.restore()) deviceSelect.value = ''
      // Falls back to 1-2 rather than the channel chosen before, if the device lacks the one given.
      channelSelect.value = ''
      void applyDevice(true)
    },
  }
  if (!supported) {
    showUnavailable(deviceSelect, 'Not supported in this browser')
    channelSelect.disabled = true
    return selects
  }

  channelSelect.addEventListener('change', () => {
    savedChannel.save()
    applyChannel()
  })
  deviceSelect.addEventListener('change', () => {
    savedDevice.save()
    void applyDevice(false)
  })
  navigator.mediaDevices.addEventListener('devicechange', () => void refreshDevices())
  void refreshDevices()
  return selects
}

// Renders the MIDI in device and channel dropdowns, remembering the choices and passing them to `input`.
export function mountMidiInputSelects(input: MidiInput, deviceContainer: HTMLElement, channelContainer: HTMLElement) {
  const deviceSelect = renderSelect(deviceContainer, 'MIDI in', 'midi-in-device', [], 'No MIDI access')
  const channelSelect = renderSelect(channelContainer, 'Channel', 'midi-in-channel', [['All', ''], ...MIDI_CHANNELS])
  channelSelect.ariaLabel = 'MIDI in channel'
  const savedDevice = savedSelect(deviceSelect, keys.select('midi-in-device'))
  const savedChannel = savedSelect(channelSelect, keys.select('midi-in-channel'))

  const applyDevice = () => input.setDevice(deviceSelect.disabled ? '' : deviceSelect.value)
  const applyChannel = () => input.setChannel(channelSelect.value === '' ? undefined : Number(channelSelect.value))
  savedChannel.restore()
  applyChannel()
  channelSelect.addEventListener('change', () => {
    savedChannel.save()
    applyChannel()
  })
  deviceSelect.addEventListener('change', () => {
    savedDevice.save()
    applyDevice()
  })

  watchMidiDevices(
    (access) => {
      const devices = Array.from(access.inputs.values(), (device): [string, string] => [device.name ?? device.id, device.id])
      // "All" leads the list, so it is also the choice when nothing has been picked yet.
      setChoices(deviceSelect, savedDevice, devices.length ? [['All', ALL_DEVICES], ...devices] : [], 'No MIDI devices')
      applyDevice()
    },
    (message) => showUnavailable(deviceSelect, message),
  )
}

// Renders a deck's MIDI out device dropdown into `deviceContainer` and channel dropdown into
// `channelContainer`, remembering the choices and passing them to `output`.
export function mountMidiOutputSelects(output: MidiOutput, deviceContainer: HTMLElement, channelContainer: HTMLElement, deck: number): RouteSelects {
  const deviceSelect = renderSelect(deviceContainer, 'MIDI out', 'midi-device', [], 'No MIDI access')
  const channelSelect = renderSelect(channelContainer, 'Channel', 'midi-channel', MIDI_CHANNELS)
  channelSelect.ariaLabel = 'MIDI out channel'
  const savedDevice = savedSelect(deviceSelect, keys.select('midi-out-device', deck))
  const savedChannel = savedSelect(channelSelect, keys.select('midi-out-channel', deck))

  const applyDevice = () => output.setDevice(deviceSelect.disabled ? '' : deviceSelect.value)
  const applyChannel = () => output.setChannel(Number(channelSelect.value))
  savedChannel.restore()
  applyChannel()
  channelSelect.addEventListener('change', () => {
    savedChannel.save()
    applyChannel()
  })
  deviceSelect.addEventListener('change', () => {
    savedDevice.save()
    applyDevice()
  })

  watchMidiDevices(
    (access) => {
      const choices = Array.from(access.outputs.values(), (device): [string, string] => [device.name ?? device.id, device.id])
      setChoices(deviceSelect, savedDevice, choices, 'No MIDI devices')
      applyDevice()
    },
    (message) => showUnavailable(deviceSelect, message),
  )

  return {
    get: () => routeOf(savedDevice, savedChannel),
    set({ device, channel }) {
      savedDevice.store(device)
      savedChannel.store(channel)
      if (!savedDevice.restore()) deviceSelect.selectedIndex = 0
      if (!savedChannel.restore()) channelSelect.selectedIndex = 0
      applyDevice()
      applyChannel()
    },
  }
}
