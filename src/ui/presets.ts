import { FADERS, type Fader } from '../controls/mappings.ts'
import type { DeckFiles, HashedFile } from '../deck-files.ts'
import { BANDS } from '../engine/audio/player.ts'
import type { Deck } from '../engine/deck.ts'
import type { Mixer } from '../engine/mixer.ts'
import { deletePreset, listPresets, loadPreset, savePreset, type Owner, type Preset } from '../preset-storage.ts'
import { keys, setting } from '../settings.ts'
import { icon } from './icons.ts'
import type { RouteSelects } from './routing.ts'
import type { Slider } from './slider.ts'

const NUMBERS = [1, 2, 3, 4, 5, 6, 7]

export interface PresetButtons {
  // Goes back to recalling if Save was pressed and no number chosen yet.
  cancelSave(): void
}

// One reel's state as a preset holds it: its files and their volumes, faders, bands, routing and loop, but not
// whether it is playing.
export interface ReelState {
  // The reel's state now, and the contents of the files it refers to.
  capture(): Promise<{ preset: Preset; contents: HashedFile[] }>
  // Puts the reel in `preset`'s state, with `blobs` holding its files' contents by hash.
  apply(preset: Preset, blobs: Map<string, Blob>): Promise<void>
}

export function createReelState(
  index: number,
  deck: Deck,
  files: DeckFiles,
  faders: Record<Fader, Slider>,
  routing: { audio: RouteSelects; midi: RouteSelects },
): ReelState {
  const volumeOf = (slot: Preset['files'][number]['slot'], name: string) => setting(keys.fileVolume(index, slot, name))

  return {
    async capture() {
      const settings = {
        faders: Object.fromEntries(FADERS.map((name) => [name, faders[name].input.valueAsNumber])) as Preset['faders'],
        bands: Object.fromEntries(BANDS.map((band) => [band, deck.isBandOn(band)])) as Preset['bands'],
        routing: { audio: routing.audio.get(), midi: routing.midi.get() },
        loop: await deck.getLoop(),
      }
      const contents = await files.snapshot()
      const refs = contents.map(({ slot, name, hash }) => ({ slot, name, hash, volume: volumeOf(slot, name).get() ?? '1' }))
      return { preset: { ...settings, files: refs }, contents }
    },
    async apply(preset, blobs) {
      // The list of files picks each one's volume up from its setting when redrawn.
      for (const { slot, name, volume } of preset.files) volumeOf(slot, name).set(volume)
      routing.audio.set(preset.routing.audio)
      routing.midi.set(preset.routing.midi)
      for (const name of FADERS) faders[name].set(preset.faders[name])
      // Bands come in before others are cut, so the deck isn't muted in between.
      for (const band of BANDS) if (preset.bands[band]) deck.setBand(band, true)
      for (const band of BANDS) if (!preset.bands[band]) deck.setBand(band, false)
      const contents = preset.files.flatMap(({ slot, name, hash }) => {
        const blob = blobs.get(hash)
        return blob ? [{ slot, name, hash, blob }] : []
      })
      await files.replace(contents)
      // Once the files are in, so loading them doesn't move the playheads off the loop.
      deck.setLoop(preset.loop)
    },
  }
}

// The row of Save and 1-7 buttons. Pressing Save and then a number saves `owner`'s state there; a number alone
// recalls its state, and with Shift deletes it. The number last saved to or recalled reads as active. `what` names what is saved, for tooltips.
function mountPresetButtons(
  container: HTMLElement,
  owner: Owner,
  what: string,
  store: (number: number) => Promise<void>,
  recall: (number: number) => Promise<void>,
): PresetButtons {
  container.innerHTML = `
    <button type="button" class="save-preset" aria-label="Save ${what}" aria-pressed="false">${icon('save')}</button>
    ${NUMBERS.map((number, i) => `<button type="button" class="preset" style="--i: ${i}">${number}</button>`).join('')}
  `
  const save = container.querySelector<HTMLButtonElement>('.save-preset')!
  const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('.preset'))
  let saved = new Set<number>()
  // Whether Save was pressed, and the next number saves.
  let saving = false
  // The number last saved to or recalled, if not since deleted.
  let active: number | undefined

  const show = () => {
    container.classList.toggle('saving', saving)
    save.setAttribute('aria-pressed', String(saving))
    save.dataset.tip = saving ? 'Cancel saving' : `Save ${what}: press, then choose a number`
    buttons.forEach((button, i) => {
      const number = NUMBERS[i]
      const filled = saved.has(number)
      const label = saving ? `Save to ${number}` : filled ? `Recall ${number}` : `Nothing saved to ${number}`
      button.disabled = !saving && !filled
      button.classList.toggle('saved', filled)
      button.classList.toggle('active', filled && number === active)
      button.setAttribute('aria-label', label)
      button.dataset.tip = filled ? `${label} (Shift-click to delete)` : label
    })
  }
  const setSaving = (value: boolean) => {
    saving = value
    show()
  }

  // Presses are dealt with one after another, each finishing before the next starts.
  let queue = Promise.resolve()
  const run = (action: () => Promise<void>, failure: string) => {
    queue = queue
      .then(action)
      .catch(() => alert(failure))
      // Read back rather than assumed, as another tab may have changed them too.
      .then(async () => {
        saved = new Set(await listPresets(owner))
        show()
      })
      .catch(() => {})
  }

  save.addEventListener('click', () => setSaving(!saving))
  buttons.forEach((button, i) => {
    const number = NUMBERS[i]
    button.addEventListener('click', (event) => {
      if (event.shiftKey) {
        if (saved.has(number)) {
          run(async () => {
            await deletePreset(owner, number)
            if (active === number) active = undefined
          }, `Could not delete ${number}.`)
        }
      } else if (saving) {
        setSaving(false)
        run(async () => {
          await store(number)
          active = number
        }, `Could not save to ${number}. There may not be enough storage space.`)
      } else {
        run(async () => {
          await recall(number)
          active = number
        }, `Could not recall ${number}.`)
      }
    })
  })

  show()
  run(async () => {}, '')

  return { cancelSave: () => setSaving(false) }
}

// A deck's saved states, of that reel alone.
export function mountPresets(container: HTMLElement, index: number, reel: ReelState): PresetButtons {
  return mountPresetButtons(
    container,
    index,
    'this reel',
    async (number) => {
      const { preset, contents } = await reel.capture()
      await savePreset(index, number, preset, contents)
    },
    async (number) => {
      const found = await loadPreset(index, number)
      if (found) await reel.apply(found.preset, found.blobs)
    },
  )
}

// The master's saved states: the master Volume, how many reels are in use, and each one's state. Recalling one puts
// that many reels back in use (as many as the window allows show) and each in its saved state.
export function mountMasterPresets(
  container: HTMLElement,
  mixer: Mixer,
  reels: ReelState[],
  volume: Slider,
  setDeckCount: (count: number) => void,
): PresetButtons {
  return mountPresetButtons(
    container,
    'master',
    'every reel',
    async (number) => {
      const captured = await Promise.all(reels.slice(0, mixer.decks.length).map((reel) => reel.capture()))
      const preset = { volume: volume.input.valueAsNumber, decks: captured.map((reel) => reel.preset) }
      await savePreset('master', number, preset, captured.flatMap((reel) => reel.contents))
    },
    async (number) => {
      const found = await loadPreset('master', number)
      if (!found) return
      const { preset, blobs } = found
      volume.set(preset.volume)
      setDeckCount(preset.decks.length)
      await Promise.all(preset.decks.map((deck, i) => reels[i].apply(deck, blobs)))
    },
  )
}
