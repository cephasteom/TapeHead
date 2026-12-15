import type { DeckFiles } from '../deck-files.ts'
import type { Deck } from '../engine/deck.ts'
import { keys } from '../settings.ts'
import type { Slot } from '../storage.ts'
import { bindSlider } from './slider.ts'

// The Files box: lists a deck's files, each with its own volume, and takes more when dropped anywhere on
// `dropZone` (the whole deck) or, when the box is clicked, from the file picker.
export function mountFileList(
  filesEl: HTMLElement,
  dropZone: HTMLElement,
  input: HTMLInputElement,
  files: DeckFiles,
  deck: Deck,
  index: number,
) {
  // A volume slider for one file, remembered by file name.
  const volumeControl = (slot: Slot, fileName: string) => {
    const label = document.createElement('label')
    label.className = 'control'
    label.innerHTML = '<input type="range" min="0" max="1.25" step="0.01" value="1" aria-label="Volume" />'
    bindSlider(label.querySelector('input')!, undefined, keys.fileVolume(index, slot, fileName), (volume) => {
      if (slot === 'audio') deck.audio.setVolume(fileName, volume)
      else deck.midiOutput.setVolume(volume)
    })
    return label
  }

  const render = () => {
    const list = files.list()
    filesEl.classList.toggle('empty', list.length === 0)
    filesEl.classList.toggle('full', files.isFull())
    filesEl.replaceChildren()
    if (list.length === 0) {
      const none = document.createElement('span')
      none.textContent = 'No files'
      filesEl.append(none)
    }
    for (const { slot, file } of list) {
      const row = document.createElement('div')
      row.className = 'file'
      const name = document.createElement('span')
      name.textContent = file.name
      const clear = document.createElement('button')
      clear.type = 'button'
      clear.className = 'clear'
      clear.setAttribute('aria-label', `Remove ${file.name}`)
      clear.textContent = '×'
      clear.addEventListener('click', () => void files.remove(slot, file.name))
      row.append(name, clear)
      filesEl.append(row, volumeControl(slot, file.name))
    }
  }
  // Drawn once the stored files are first loaded.
  files.onChange(render)

  input.addEventListener('change', async () => {
    await files.add(Array.from(input.files ?? []))
    input.value = ''
  })
  // Both the deck and its Files box light up while files are dragged over the deck.
  const setDragging = (dragging: boolean) => {
    dropZone.classList.toggle('dragging', dragging)
    filesEl.classList.toggle('dragging', dragging)
  }
  dropZone.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types.includes('Files')) return
    if (files.isFull()) {
      e.dataTransfer.dropEffect = 'none'
      return
    }
    e.dataTransfer.dropEffect = 'copy'
    setDragging(true)
  })
  dropZone.addEventListener('dragleave', (e) => {
    if (!dropZone.contains(e.relatedTarget as Node | null)) setDragging(false)
  })
  dropZone.addEventListener('drop', (e) => {
    setDragging(false)
    if (!files.isFull()) void files.add(Array.from(e.dataTransfer?.files ?? []))
  })
  // Clicking the box (away from its controls) browses for files, unless every type is full.
  filesEl.addEventListener('click', (e) => {
    if (files.isFull() || (e.target as Element).closest('button, input, label')) return
    input.click()
  })
}
