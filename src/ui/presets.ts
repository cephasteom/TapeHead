import { FADERS, type Fader } from '../controls/mappings.ts'
import type { DeckFiles } from '../deck-files.ts'
import { BANDS } from '../engine/audio/player.ts'
import type { Deck } from '../engine/deck.ts'
import { deletePreset, listPresets, loadPreset, savePreset, type Preset } from '../preset-storage.ts'
import { keys, setting } from '../settings.ts'
import { icon } from './icons.ts'
import type { RouteSelects } from './routing.ts'
import type { Slider } from './slider.ts'

const NUMBERS = [1, 2, 3, 4]

export interface PresetButtons {
  // Goes back to recalling if Save was pressed and no number chosen yet.
  cancelSave(): void
}

// The row of Save and 1-4 buttons in a deck's top left. Pressing Save and then a number saves the deck's state
// there: its files and their volumes, faders, bands, routing and loop, but not whether it is playing. A number
// alone recalls its state, and with Shift deletes it.
export function mountPresets(
  container: HTMLElement,
  index: number,
  deck: Deck,
  files: DeckFiles,
  faders: Record<Fader, Slider>,
  routing: { audio: RouteSelects; midi: RouteSelects },
): PresetButtons {
  container.innerHTML = `
    <button type="button" class="save-preset" aria-label="Save this reel" aria-pressed="false">${icon('save')}</button>
    ${NUMBERS.map((number) => `<button type="button" class="preset">${number}</button>`).join('')}
  `
  const save = container.querySelector<HTMLButtonElement>('.save-preset')!
  const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('.preset'))
  let saved = new Set<number>()
  // Whether Save was pressed, and the next number saves.
  let saving = false

  const show = () => {
    container.classList.toggle('saving', saving)
    save.setAttribute('aria-pressed', String(saving))
    save.dataset.tip = saving ? 'Cancel saving' : 'Save this reel: press, then choose a number'
    buttons.forEach((button, i) => {
      const number = NUMBERS[i]
      const filled = saved.has(number)
      const label = saving ? `Save to ${number}` : filled ? `Recall ${number}` : `Nothing saved to ${number}`
      button.disabled = !saving && !filled
      button.classList.toggle('saved', filled)
      button.setAttribute('aria-label', label)
      button.dataset.tip = filled ? `${label} (Shift-click to delete)` : label
    })
  }
  const setSaving = (value: boolean) => {
    saving = value
    show()
  }

  const volumeOf = (slot: Preset['files'][number]['slot'], name: string) => setting(keys.fileVolume(index, slot, name))

  const store = async (number: number) => {
    const settings = {
      faders: Object.fromEntries(FADERS.map((name) => [name, faders[name].input.valueAsNumber])) as Preset['faders'],
      bands: Object.fromEntries(BANDS.map((band) => [band, deck.isBandOn(band)])) as Preset['bands'],
      routing: { audio: routing.audio.get(), midi: routing.midi.get() },
      loop: await deck.getLoop(),
    }
    const contents = await files.snapshot()
    const refs = contents.map(({ slot, name, hash }) => ({ slot, name, hash, volume: volumeOf(slot, name).get() ?? '1' }))
    await savePreset(index, number, { ...settings, files: refs }, contents)
  }

  const recall = async (number: number) => {
    const found = await loadPreset(index, number)
    if (!found) return
    const { preset } = found
    // The list of files picks each one's volume up from its setting when redrawn.
    for (const { slot, name, volume } of preset.files) volumeOf(slot, name).set(volume)
    routing.audio.set(preset.routing.audio)
    routing.midi.set(preset.routing.midi)
    for (const name of FADERS) faders[name].set(preset.faders[name])
    // Bands come in before others are cut, so the deck isn't muted in between.
    for (const band of BANDS) if (preset.bands[band]) deck.setBand(band, true)
    for (const band of BANDS) if (!preset.bands[band]) deck.setBand(band, false)
    await files.replace(found.files)
    // Once the files are in, so loading them doesn't move the playheads off the loop.
    deck.setLoop(preset.loop)
  }

  // Presses are dealt with one after another, each finishing before the next starts.
  let queue = Promise.resolve()
  const run = (action: () => Promise<void>, failure: string) => {
    queue = queue
      .then(action)
      .catch(() => alert(failure))
      // Read back rather than assumed, as another tab may have changed them too.
      .then(async () => {
        saved = new Set(await listPresets(index))
        show()
      })
      .catch(() => {})
  }

  save.addEventListener('click', () => setSaving(!saving))
  buttons.forEach((button, i) => {
    const number = NUMBERS[i]
    button.addEventListener('click', (event) => {
      if (event.shiftKey) {
        if (saved.has(number)) run(() => deletePreset(index, number), `Could not delete ${number}.`)
      } else if (saving) {
        setSaving(false)
        run(() => store(number), `Could not save to ${number}. There may not be enough storage space.`)
      } else run(() => recall(number), `Could not recall ${number}.`)
    })
  })

  show()
  run(async () => {}, '')

  return { cancelSave: () => setSaving(false) }
}
