import { runDeckCommand, COMMANDS } from '../controls/commands.ts'
import { controllerLabel, deckKeyLabel, faderController, panelKeyLabel, type Fader, type Panel } from '../controls/mappings.ts'
import type { DeckFiles } from '../deck-files.ts'
import { BANDS } from '../engine/audio/player.ts'
import type { Deck } from '../engine/deck.ts'
import { keys, setting } from '../settings.ts'
import { mountFileList } from './file-list.ts'
import { icon, showBandButton, showMuteButton, showPlayIcon, showWindButton } from './icons.ts'
import { mountMidiOutputSelects } from './routing.ts'
import { bindSlider, type Slider } from './slider.ts'
import { mountSpoolView } from './spool-view.ts'

export interface DeckView {
  // The Controls sliders, so MIDI controllers can move them.
  faders: Record<Fader, Slider>
  // Where the audio channel dropdown goes; the audio device is chosen once for every deck.
  audioChannelContainer: HTMLElement
  // Closes whichever of Files, Controls and Routing is open.
  closePanels(): void
  // Opens one of them, or closes it if it is already open, as clicking its button does.
  togglePanel(panel: Panel): void
}

// Renders one deck into `container`: its spool, transport, and the Files, Controls and Routing panels.
// `index` (from 0) keeps its element ids and saved settings apart from the other decks'.
export function mountDeckView(container: HTMLElement, deck: Deck, files: DeckFiles, index: number): DeckView {
  const id = `deck${index + 1}`
  const map = (command: (typeof COMMANDS)[number]) => `data-mapping="${deckKeyLabel(command, index)}"`
  const faderMap = (fader: Fader) => `data-mapping="${controllerLabel(faderController(index, fader))}"`

  container.innerHTML = `
<div class="spool-area"></div>
<div class="deck-controls">
  <div class="transport">
    <button class="to-start" type="button" aria-label="Back to start" data-tip="Back to start" ${map('to-start')}>${icon('to-start')}</button>
    <button class="rewind" type="button" aria-label="Rewind" data-tip="Rewind" aria-pressed="false" ${map('rewind')}>${icon('rewind')}</button>
    <button class="play" type="button" aria-label="Play" data-tip="Play" ${map('play')}>${icon('play')}</button>
    <button class="fast-forward" type="button" aria-label="Fast forward" data-tip="Fast forward" aria-pressed="false" ${map('fast-forward')}>${icon('fast-forward')}</button>
  </div>
  <div class="transport band-controls">
    <button class="mute" type="button" aria-label="Mute" data-tip="Mute" aria-pressed="false" ${map('mute')}>${icon('sound')}</button>
    <button class="lo band" type="button" aria-pressed="true" ${map('lo')}>Lo</button>
    <button class="mid band" type="button" aria-pressed="true" ${map('mid')}>Mid</button>
    <button class="hi band" type="button" aria-pressed="true" ${map('hi')}>Hi</button>
  </div>
  <div class="transport loop-controls">
    <button class="loop" type="button" aria-pressed="false" data-tip="Loop" ${map('loop')}>Loop</button>
    <button class="clear-loop" type="button" data-tip="Clear loop" ${map('clear-loop')} disabled>Clear</button>
  </div>
  <div class="toggles">
    <button type="button" class="toggle" aria-controls="${id}-files-panel" data-mapping="${panelKeyLabel('files', index)}">Files</button>
    <button type="button" class="toggle" aria-controls="${id}-controls-panel" data-mapping="${panelKeyLabel('controls', index)}">Controls</button>
    <button type="button" class="toggle" aria-controls="${id}-routing-panel" data-mapping="${panelKeyLabel('routing', index)}">Routing</button>
  </div>
  <div class="toggle-panel" id="${id}-files-panel">
  <div class="settings-body">
    <input class="file-input" type="file" accept=".mp3,.wav,.mid,.midi" multiple hidden />
    <div class="slot files"></div>
  </div>
  </div>
  <div class="toggle-panel" id="${id}-controls-panel">
  <div class="settings-body">
  <label class="control">
    <span>Volume <output class="volume-value">1.00</output></span>
    <input class="volume" type="range" min="0" max="1.25" step="0.01" value="1" ${faderMap('volume')} />
  </label>
  <label class="control">
    <span>Tape <output class="tape-value">0.00</output></span>
    <input class="tape" type="range" min="0" max="1" step="0.01" value="0" ${faderMap('tape')} />
  </label>
  <label class="control">
    <span>Speed <output class="speed-value">1.00</output></span>
    <input class="speed" type="range" min="-2" max="2" step="0.01" value="1" ${faderMap('speed')} />
  </label>
  <label class="control">
    <span>Flutter <output class="flutter-value">0.00</output></span>
    <input class="flutter" type="range" min="0" max="1" step="0.01" value="0.2" ${faderMap('flutter')} />
  </label>
  <label class="control">
    <span>Smooth <output class="smoothing-value">0.00</output></span>
    <input class="smoothing" type="range" min="0" max="1" step="0.01" value="0.2" ${faderMap('smoothing')} />
  </label>
  </div>
  </div>
  <div class="toggle-panel" id="${id}-routing-panel">
  <div class="settings-body">
  <div class="channels">
    <div class="audio-out-channel"></div>
    <div class="midi-out-device"></div>
    <div class="midi-out-channel"></div>
  </div>
  </div>
  </div>
</div>
`
  const el = <T extends HTMLElement = HTMLElement>(selector: string) => container.querySelector<T>(selector)!

  mountSpoolView(el('.spool-area'), deck.spool)

  // Files, Controls and Routing share one space: opening one closes the others, and clicking the open one
  // closes it. The open panel is remembered ('' for none); Files starts open.
  const toggles = Array.from(container.querySelectorAll<HTMLButtonElement>('.toggle'))
  const panelOf = (toggle: HTMLButtonElement) => toggle.getAttribute('aria-controls')!.slice(id.length + 1)
  const openPanel = setting(keys.openPanel(index))
  const showPanel = (panel: string) => {
    for (const toggle of toggles) {
      const name = panelOf(toggle)
      const open = name === panel
      toggle.setAttribute('aria-expanded', String(open))
      const element = el(`#${id}-${name}`)
      element.classList.toggle('open', open)
      element.inert = !open
    }
    openPanel.set(panel)
  }
  const toggle = (toggle: HTMLButtonElement) =>
    showPanel(toggle.getAttribute('aria-expanded') === 'true' ? '' : panelOf(toggle))
  for (const button of toggles) button.addEventListener('click', () => toggle(button))
  showPanel(openPanel.get() ?? 'files-panel')

  // Transport: each button runs its command; the buttons then show the deck's state.
  for (const command of COMMANDS) el(`.${command}`).addEventListener('click', () => runDeckCommand(deck, command))
  const showState = () => {
    showPlayIcon(el('.play'), deck.isPlaying())
    showWindButton(el('.rewind'), -deck.getWind())
    showWindButton(el('.fast-forward'), deck.getWind())
    const loop = el('.loop')
    loop.setAttribute('aria-pressed', String(deck.isMarkingLoop()))
    loop.classList.toggle('set', deck.hasLoop())
    el<HTMLButtonElement>('.clear-loop').disabled = !deck.isMarkingLoop() && !deck.hasLoop()
    showMuteButton(el('.mute'), deck.isMuted())
    for (const band of BANDS) showBandButton(el(`.${band}`), band, deck.isBandOn(band))
  }
  deck.onChange(showState)
  showState()

  mountFileList(el('.files'), container, el<HTMLInputElement>('.file-input'), files, deck, index)

  const fader = (name: Fader, apply: (value: number) => void) =>
    bindSlider(el<HTMLInputElement>(`.${name}`), el<HTMLOutputElement>(`.${name}-value`), keys.slider(name, index), apply)
  const faders: Record<Fader, Slider> = {
    speed: fader('speed', deck.setSpeed),
    flutter: fader('flutter', deck.setFlutter),
    smoothing: fader('smoothing', deck.setSmoothing),
    volume: fader('volume', deck.setVolume),
    tape: fader('tape', deck.setTape),
  }

  mountMidiOutputSelects(deck.midiOutput, el('.midi-out-device'), el('.midi-out-channel'), index)

  return {
    faders,
    audioChannelContainer: el('.audio-out-channel'),
    closePanels: () => showPanel(''),
    togglePanel: (panel) => toggle(el<HTMLButtonElement>(`.toggle[aria-controls="${id}-${panel}-panel"]`)),
  }
}
