import type { AudioPlayer } from './audio.ts'

// Renders the audio device and channel dropdowns into `container` and applies them to `audio`.
export function setupAudioOutput(container: HTMLElement, audio: AudioPlayer) {
  container.innerHTML = `
    <label class="control">
      <span>Device</span>
      <select class="audio-device"><option value="">Default</option></select>
    </label>
    <label class="control">
      <span>Channel</span>
      <select class="audio-channel"><option value="">Stereo</option></select>
    </label>
  `
  const deviceSelect = container.querySelector<HTMLSelectElement>('.audio-device')!
  const channelSelect = container.querySelector<HTMLSelectElement>('.audio-channel')!

  const refreshChannels = (count: number) => {
    channelSelect.replaceChildren(new Option('Stereo', ''))
    for (let i = 0; i < count && count > 2; i++) channelSelect.add(new Option(`${i + 1}`, `${i}`))
    channelSelect.disabled = count <= 2
    audio.setChannel(undefined)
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
    deviceSelect.value = devices.some((d) => d.deviceId === previous) ? previous : ''
  }

  if (!navigator.mediaDevices?.enumerateDevices || !('setSinkId' in AudioContext.prototype)) {
    deviceSelect.options[0].text = 'Not supported in this browser'
    deviceSelect.disabled = true
    channelSelect.disabled = true
    return
  }

  deviceSelect.addEventListener('change', () => {
    audio
      .setDevice(deviceSelect.value)
      .then(refreshChannels)
      .catch(() => {
        alert('Could not switch to that audio device.')
        deviceSelect.value = ''
      })
  })
  channelSelect.addEventListener('change', () =>
    audio.setChannel(channelSelect.value === '' ? undefined : Number(channelSelect.value)),
  )
  navigator.mediaDevices.addEventListener('devicechange', () => void refreshDevices())
  void refreshDevices()
  audio.setDevice('').then(refreshChannels, () => {})
}
