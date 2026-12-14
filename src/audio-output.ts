import type { AudioPlayer } from './audio.ts'
import { savedSelect } from './saved-select.ts'

// Renders the audio device dropdown into `deviceContainer` and the channel dropdown into
// `channelContainer`, and applies them to `audio`.
export function setupAudioOutput(deviceContainer: HTMLElement, channelContainer: HTMLElement, audio: AudioPlayer) {
  deviceContainer.innerHTML = `
    <label class="control">
      <span>Audio out</span>
      <select class="audio-device"><option value="">Default</option></select>
    </label>
  `
  channelContainer.innerHTML = `
    <label class="control">
      <span>Audio channel</span>
      <select class="audio-channel"><option value="">Stereo</option></select>
    </label>
  `
  const deviceSelect = deviceContainer.querySelector<HTMLSelectElement>('.audio-device')!
  const channelSelect = channelContainer.querySelector<HTMLSelectElement>('.audio-channel')!

  const savedDevice = savedSelect(deviceSelect, 'audio-device')
  const savedChannel = savedSelect(channelSelect, 'audio-channel')
  // The device the audio is actually playing through, once it has been set.
  let applied: string | undefined

  const applyChannel = () =>
    audio.setChannel(channelSelect.value === '' ? undefined : Number(channelSelect.value))

  // The channel choices depend on the device, so rebuild them and pick the saved one if it still fits.
  const refreshChannels = (count: number) => {
    channelSelect.replaceChildren(new Option('Stereo', ''))
    for (let i = 0; i < count && count > 2; i++) channelSelect.add(new Option(`${i + 1}`, `${i}`))
    channelSelect.disabled = count <= 2
    savedChannel.restore()
    applyChannel()
  }

  // Switches to the selected device. `quiet` skips the alert for switches the user didn't ask for.
  const applyDevice = (quiet: boolean) => {
    const deviceId = deviceSelect.value
    applied = deviceId
    return audio
      .setDevice(deviceId)
      .then(refreshChannels)
      .catch(() => {
        if (!quiet) alert('Could not switch to that audio device.')
        deviceSelect.value = ''
        if (!quiet) savedDevice.save()
        if (deviceId !== '') void applyDevice(true)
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
    channelSelect.disabled = true
    return
  }

  deviceSelect.addEventListener('change', () => {
    savedDevice.save()
    void applyDevice(false)
  })
  channelSelect.addEventListener('change', () => {
    savedChannel.save()
    applyChannel()
  })
  navigator.mediaDevices.addEventListener('devicechange', () => void refreshDevices())
  void refreshDevices()
}
