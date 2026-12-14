import type { AudioPlayer } from './audio.ts'
import { savedSelect } from './saved-select.ts'

export interface AudioRoute {
  audio: AudioPlayer
  // Where this player's channel dropdown goes.
  channelContainer: HTMLElement
  // Keeps each player's saved channel apart; '' for the first.
  keySuffix: string
}

// Renders one audio device dropdown into `deviceContainer`, shared by every player, and a channel
// dropdown for each player into its own container.
export function setupAudioOutput(deviceContainer: HTMLElement, routes: AudioRoute[]) {
  deviceContainer.innerHTML = `
    <label class="control">
      <span>Audio out</span>
      <select class="audio-device"><option value="">Default</option></select>
    </label>
  `
  const deviceSelect = deviceContainer.querySelector<HTMLSelectElement>('.audio-device')!
  const savedDevice = savedSelect(deviceSelect, 'audio-device')
  // The device the audio is actually playing through, once it has been set.
  let applied: string | undefined

  const channels = routes.map(({ audio, channelContainer, keySuffix }) => {
    channelContainer.innerHTML = `
      <label class="control">
        <span>Audio channel</span>
        <select class="audio-channel"><option value="">Stereo</option></select>
      </label>
    `
    const select = channelContainer.querySelector<HTMLSelectElement>('.audio-channel')!
    const saved = savedSelect(select, `audio-channel${keySuffix}`)
    const apply = () => audio.setChannel(select.value === '' ? undefined : Number(select.value))
    select.addEventListener('change', () => {
      saved.save()
      apply()
    })
    // The channel choices depend on the device, so rebuild them and pick the saved one if it still fits.
    const refresh = (count: number) => {
      select.replaceChildren(new Option('Stereo', ''))
      for (let i = 0; i < count && count > 2; i++) select.add(new Option(`${i + 1}`, `${i}`))
      select.disabled = count <= 2
      saved.restore()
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
    const previous = deviceSelect.value
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter(
      (device) => device.kind === 'audiooutput' && device.deviceId !== 'default',
    )
    deviceSelect.replaceChildren(new Option('Default', ''))
    devices.forEach((device, i) =>
      deviceSelect.add(new Option(device.label || `Output ${i + 1}`, device.deviceId)),
    )
    if (!savedDevice.restore()) deviceSelect.value = devices.some((d) => d.deviceId === previous) ? previous : ''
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
