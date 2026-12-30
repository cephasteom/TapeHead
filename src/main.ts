import './styles/index.css'
import { setupKeyboard } from './controls/keyboard.ts'
import { setupMidiMap } from './controls/midi-map.ts'
import { createDeckFiles } from './deck-files.ts'
import { seedDefaultAudio } from './default-audio.ts'
import { createMidiInput } from './devices/midi-in.ts'
import { onFrame } from './engine/clock.ts'
import { createDeck } from './engine/deck.ts'
import { createMixer } from './engine/mixer.ts'
import { mountDeckView } from './ui/deck-view.ts'
import { mountMasterView } from './ui/master-view.ts'
import { mountDeckCountButtons } from './ui/deck-count.ts'
import { mountMidiInputSelects } from './ui/routing.ts'
import { setupTooltips } from './ui/tooltip.ts'

// Wires the app together: engine/ plays the decks, ui/ draws them, controls/ maps keys and MIDI onto them.

// Decks made, at most this many in use at once; how many are in use is chosen on the page (see ui/deck-count.ts).
const MAX_DECKS = 6

const app = document.querySelector<HTMLDivElement>('#app')!
app.innerHTML = `
<section id="left" class="panel">
  <small class="byline">\\\\ CephasTeom</small>
  <h1>TapeHead</h1>
  <p>Play MIDI or audio on a tape deck and create loops on the fly.</p>
  <p>To begin, drag and drop MIDI, WAV or MP3 files onto a reel, then adjust the tape's behaviour and colour using the controls.</p>
</section>
<section id="bottom-left" class="panel"></section>
${'<section class="panel deck"></section>'.repeat(MAX_DECKS)}
`

const decks = Array.from({ length: MAX_DECKS }, () => createDeck())
const mixer = createMixer(decks)
// Decks move before anything is drawn in a frame.
for (const deck of decks) onFrame(deck.tick)

const files = decks.map((deck, i) => createDeckFiles(i, deck))
const deckContainers = Array.from(app.querySelectorAll<HTMLElement>('.deck'))
const deckViews = deckContainers.map((container, i) => mountDeckView(container, decks[i], files[i], i))
const setDeckCount = mountDeckCountButtons(app, deckContainers, mixer)
const master = mountMasterView(
  app.querySelector('#bottom-left')!,
  mixer,
  deckViews.map((view) => view.reel),
  setDeckCount,
)

const midiInput = createMidiInput()
mountMidiInputSelects(midiInput, master.midiInDeviceContainer, master.midiInChannelContainer)
setupMidiMap(midiInput, mixer, deckViews.map((view) => view.faders), master.volume)

// Escape lets go of focus and collapses every expandable area.
setupKeyboard(
  mixer,
  () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    master.closePanels()
    for (const view of deckViews) view.closePanels()
  },
  (deck, panel) => deckViews[deck].togglePanel(panel),
)

// Dropping a file outside a deck would otherwise make the browser navigate to it.
document.addEventListener('dragover', (e) => e.preventDefault())
document.addEventListener('drop', (e) => e.preventDefault())

// Each deck loads its stored files once its default sample (first visit only) is stored.
files.forEach((deckFiles, i) => void seedDefaultAudio(i).then(() => deckFiles.restore()))

setupTooltips()

// Production only: the service worker (written by vite.config.ts) caches the built app so it loads offline.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`)
}
