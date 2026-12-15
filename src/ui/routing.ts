import type { AudioPlayer } from '../engine/audio/player.ts'
import { watchMidiDevices } from '../devices/midi-access.ts'
import { ALL_DEVICES, type MidiInput } from '../devices/midi-in.ts'
import type { MidiOutput } from '../devices/midi-out.ts'
import { keys } from '../settings.ts'
import { MIDI_CHANNELS, renderSelect, setChoices, showUnavailable, type Choice } from './device-select.ts'
import { savedSelect } from './saved-select.ts'

// The Routing dropdowns: which device and channel each player sends to, and which MIDI input drives the
// controls. Every choice is remembered.

export interface AudioRoute {
  audio: AudioPlayer
  // Where this player's channel dropdown goes.
  channelContainer: HTMLElement
  // The deck the player belongs to, counted from 0.
  deck: number
}

// Renders one audio device dropdown into `deviceContainer`, shared by every player, and a channel
// dropdown for each player into its own container.
export function mountAudioOutputSelects(deviceContainer: HTMLElement, routes: AudioRoute[]) {
  const deviceSelect = renderSelect(deviceContainer, 'Audio out', 'audio-device', [['Default', '']])
  const savedDevice = savedSelect(deviceSelect, keys.select('audio-device'))
  // The device the audio is actually playing through, once it has been set.
  let applied: string | undefined

  const channels = routes.map(({ audio, channelContainer, deck }) => {
    const select = renderSelect(channelContainer, 'Audio channel', 'audio-channel', [['1-2', '']])
    const saved = savedSelect(select, keys.select('audio-channel', deck))
    // '' is the pair 1-2, 'p<n>' the pair starting at channel n (0-based), and '<n>' channel n alone.
    // ('' and '<n>' are the values saved before pairs were offered, so they keep their meaning.)
    const apply = () => {
      const value = select.value
      if (value === '') audio.setChannel(0, true)
      else if (value.startsWith('p')) audio.setChannel(Number(value.slice(1)), true)
      else audio.setChannel(Number(value), false)
    }
    select.addEventListener('change', () => {
      saved.save()
      apply()
    })
    // The channel choices depend on the device, so rebuild them and pick the saved one if it still fits,
    // else 1-2. Each channel alone comes first, then the stereo pairs.
    const refresh = (count: number) => {
      const choices: Choice[] = []
      if (count > 2) {
        for (let i = 0; i < count; i++) choices.push([`${i + 1}`, `${i}`])
        for (let i = 0; i + 1 < count; i += 2) choices.push([`${i + 1}-${i + 2}`, i === 0 ? '' : `p${i}`])
      } else choices.push(['1-2', ''])
      const previous = select.value
      setChoices(select, saved, choices)
      if (!saved.restore() && !choices.some(([, value]) => value === previous)) select.value = ''
      select.disabled = count <= 2
      apply()
    }
    return { audio, select, refresh }
  })

  // Switches every player to the selected device. `quiet` skips the alert for switches the user didn't ask for.
  const applyDevice = (quiet: boolean): Promise<void> => {
    const deviceId = deviceSelect.value
    applied = deviceId
    return Promise.all(channels.map(({ audio }) => audio.setDevice(deviceId)))
      .then((counts) => counts.forEach((count, i) => channels[i].refresh(count)))
      .catch(() => {
        if (!quiet) alert('Could not switch to that audio device.')
        deviceSelect.value = ''
        if (!quiet) savedDevice.save()
        if (deviceId !== '') return applyDevice(true)
      })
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

  if (!navigator.mediaDevices?.enumerateDevices || !('setSinkId' in AudioContext.prototype)) {
    deviceSelect.options[0].text = 'Not supported in this browser'
    deviceSelect.disabled = true
    for (const { select } of channels) select.disabled = true
    return
  }

  deviceSelect.addEventListener('change', () => {
    savedDevice.save()
    void applyDevice(false)
  })
  navigator.mediaDevices.addEventListener('devicechange', () => void refreshDevices())
  void refreshDevices()
}

// Renders the MIDI in device and channel dropdowns, remembering the choices and passing them to `input`.
export function mountMidiInputSelects(input: MidiInput, deviceContainer: HTMLElement, channelContainer: HTMLElement) {
  const deviceSelect = renderSelect(deviceContainer, 'MIDI in', 'midi-in-device', [], 'No MIDI access')
  const channelSelect = renderSelect(channelContainer, 'MIDI in channel', 'midi-in-channel', [['All', ''], ...MIDI_CHANNELS])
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
export function mountMidiOutputSelects(output: MidiOutput, deviceContainer: HTMLElement, channelContainer: HTMLElement, deck: number) {
  const deviceSelect = renderSelect(deviceContainer, 'MIDI out', 'midi-device', [], 'No MIDI access')
  const channelSelect = renderSelect(channelContainer, 'MIDI out channel', 'midi-channel', MIDI_CHANNELS)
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
}
