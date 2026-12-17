import { COMMANDS, runMasterCommand, type Command } from '../controls/commands.ts'
import { controllerLabel, MASTER_SPEED_CONTROLLER, MASTER_VOLUME_CONTROLLER, masterKeyLabel } from '../controls/mappings.ts'
import { BANDS } from '../engine/audio/player.ts'
import type { Mixer } from '../engine/mixer.ts'
import { keys, setting } from '../settings.ts'
import { mountPanelToggles } from './panel-toggles.ts'
import { icon, showBandButton, showMuteButton, showPlayIcon, showWindButton } from './icons.ts'
import { bindSlider, type Slider } from './slider.ts'

export interface MasterView {
  // The master Volume slider, so a MIDI controller can move it.
  volume: Slider
  // The master Speed slider, likewise.
  speed: Slider
  // Where the Routing dropdowns go.
  audioDeviceContainer: HTMLElement
  midiInDeviceContainer: HTMLElement
  midiInChannelContainer: HTMLElement
  // Closes Controls or Routing, whichever is open.
  closePanels(): void
}

// Renders the master controls into `container`: transport and loop buttons that act on every deck, and the
// Controls (master Volume and Speed) and Routing sections.
export function mountMasterView(container: HTMLElement, mixer: Mixer): MasterView {
  const map = (command: Command) => `data-mapping="${masterKeyLabel(command)}"`
  container.innerHTML = `
  <div class="transport">
    <button id="master-to-start" type="button" aria-label="Back to start" data-tip="Back to start" ${map('to-start')}>${icon('to-start')}</button>
    <button id="master-rewind" type="button" aria-label="Rewind" data-tip="Rewind" aria-pressed="false" ${map('rewind')}>${icon('rewind')}</button>
    <button id="master-play" type="button" aria-label="Play" data-tip="Play" ${map('play')}>${icon('play')}</button>
    <button id="master-fast-forward" type="button" aria-label="Fast forward" data-tip="Fast forward" aria-pressed="false" ${map('fast-forward')}>${icon('fast-forward')}</button>
  </div>
  <div class="transport band-controls">
    <button id="master-mute" class="mute" type="button" aria-label="Mute" data-tip="Mute every reel" aria-pressed="false" ${map('mute')}>${icon('sound')}</button>
    <button id="master-lo" class="band" type="button" aria-pressed="true" ${map('lo')}>Lo</button>
    <button id="master-mid" class="band" type="button" aria-pressed="true" ${map('mid')}>Mid</button>
    <button id="master-hi" class="band" type="button" aria-pressed="true" ${map('hi')}>Hi</button>
  </div>
  <div class="transport loop-controls">
    <button id="master-loop" class="loop" type="button" aria-pressed="false" data-tip="Loop every reel" ${map('loop')}>Loop</button>
    <button id="master-clear-loop" type="button" data-tip="Clear every loop" ${map('clear-loop')} disabled>Clear</button>
  </div>
  <div class="toggles">
    <button type="button" class="toggle" aria-controls="master-controls-panel">Controls</button>
    <button type="button" class="toggle" aria-controls="master-routing-panel">Routing</button>
  </div>
  <div class="toggle-panel" id="master-controls-panel">
  <div class="settings-body">
  <label class="control">
    <span>Volume <output class="master-volume-value">1.00</output></span>
    <input id="master-volume" type="range" min="0" max="1.25" step="0.01" value="1" data-tip="Volume of every reel" data-mapping="${controllerLabel(MASTER_VOLUME_CONTROLLER)}" />
  </label>
  <label class="control">
    <span>Speed <output class="master-speed-value">1.00</output></span>
    <input id="master-speed" type="range" min="-2" max="2" step="0.01" value="1" data-tip="Scales the speed of every reel" data-mapping="${controllerLabel(MASTER_SPEED_CONTROLLER)}" />
  </label>
  </div>
  </div>
  <div class="toggle-panel" id="master-routing-panel">
  <div class="settings-body">
  <div class="devices">
    <div id="audio-device"></div>
    <div id="midi-in-device"></div>
    <div id="midi-in-channel"></div>
  </div>
  </div>
  </div>
`
  const el = <T extends HTMLElement = HTMLElement>(id: string) => container.querySelector<T>(`#${id}`)!

  for (const command of COMMANDS) el(`master-${command}`).addEventListener('click', () => runMasterCommand(mixer, command))
  // Each button reads as on when every deck agrees; Play reads Pause while any deck plays.
  const showState = () => {
    showPlayIcon(el('master-play'), mixer.isAnyPlaying())
    showWindButton(el('master-rewind'), -mixer.getWind())
    showWindButton(el('master-fast-forward'), mixer.getWind())
    const loop = el('master-loop')
    loop.setAttribute('aria-pressed', String(mixer.isMarkingLoop()))
    loop.classList.toggle('set', mixer.hasLoop())
    el<HTMLButtonElement>('master-clear-loop').disabled = !mixer.hasAnyLoop()
    const mute = el('master-mute')
    showMuteButton(mute, mixer.isMuted())
    mute.dataset.tip = mixer.isMuted() ? 'Unmute every reel' : 'Mute every reel'
    for (const band of BANDS) showBandButton(el(`master-${band}`), band, mixer.isBandOn(band), ' on every reel')
  }
  mixer.onChange(showState)
  showState()

  const volume = bindSlider(
    el<HTMLInputElement>('master-volume'),
    container.querySelector<HTMLOutputElement>('.master-volume-value')!,
    keys.slider('master-volume'),
    mixer.setVolume,
  )
  const speed = bindSlider(
    el<HTMLInputElement>('master-speed'),
    container.querySelector<HTMLOutputElement>('.master-speed-value')!,
    keys.slider('master-speed'),
    mixer.setSpeed,
  )

  // Controls and Routing share one space, as a deck's panels do. Both start closed, unless Routing was left
  // expanded back when it was a section of its own.
  const routingWasOpen = setting(keys.deviceSettingsOpen).get() === '1'
  const panels = mountPanelToggles(container, 'master', setting(keys.masterOpenPanel), routingWasOpen ? 'routing-panel' : '')

  return {
    volume,
    speed,
    audioDeviceContainer: el('audio-device'),
    midiInDeviceContainer: el('midi-in-device'),
    midiInChannelContainer: el('midi-in-channel'),
    closePanels: panels.close,
  }
}
