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
import { mountAudioOutputSelects, mountMidiInputSelects } from './ui/routing.ts'
import { setupTooltips } from './ui/tooltip.ts'

// Wires the app together: engine/ plays the decks, ui/ draws them, controls/ maps keys and MIDI onto them.

const DECK_COUNT = 3

const app = document.querySelector<HTMLDivElement>('#app')!
app.innerHTML = `
<section id="left" class="panel">
  <small class="byline">// Cephas Teom</small>
  <h1>TapeHead</h1>
  <p>Play MIDI or audio on a tape deck, winding the reels by hand or by motor.</p>
  <p>Create tape loops on the fly, on all reels or individually.</p>
  <p>To begin, drag and drop MIDI, WAV or MP3 files onto a reel, then adjust the tape's behaviour and colour in the Controls section.</p>
  <p>Hover over a button or slider to show its key/MIDI mapping.</p>
</section>
<section id="bottom-left" class="panel"></section>
${'<section class="panel deck"></section>'.repeat(DECK_COUNT)}
`
// The layout gives each deck a column (see styles/base.css).
app.style.setProperty('--deck-count', String(DECK_COUNT))

const decks = Array.from({ length: DECK_COUNT }, () => createDeck())
const mixer = createMixer(decks)
// Decks move before anything is drawn in a frame.
for (const deck of decks) onFrame(deck.tick)

const files = decks.map((deck, i) => createDeckFiles(i, deck))
const deckViews = Array.from(app.querySelectorAll<HTMLElement>('.deck'), (container, i) =>
  mountDeckView(container, decks[i], files[i], i),
)
const master = mountMasterView(app.querySelector('#bottom-left')!, mixer)

mountAudioOutputSelects(
  master.audioDeviceContainer,
  decks.map((deck, i) => ({ audio: deck.audio, channelContainer: deckViews[i].audioChannelContainer, deck: i })),
)
const midiInput = createMidiInput()
mountMidiInputSelects(midiInput, master.midiInDeviceContainer, master.midiInChannelContainer)
setupMidiMap(midiInput, mixer, master.crossfade, deckViews.map((view) => view.faders))

// Escape lets go of focus and collapses every expandable area.
setupKeyboard(
  decks,
  mixer,
  () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    document.querySelectorAll('details').forEach((details) => (details.open = false))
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
