import type { SavedSelect } from './saved-select.ts'

// A dropdown's choice: what it shows, and its value.
export type Choice = [text: string, value: string]

// Renders a labelled dropdown into `container` and returns it. With no choices it starts disabled,
// showing `placeholder`.
export function renderSelect(container: HTMLElement, label: string, className: string, choices: Choice[], placeholder = ''): HTMLSelectElement {
  container.innerHTML = `
    <label class="control">
      <span>${label}</span>
      <select class="${className}"></select>
    </label>
  `
  const select = container.querySelector('select')!
  for (const [text, value] of choices) select.add(new Option(text, value))
  if (choices.length === 0) {
    select.add(new Option(placeholder))
    select.disabled = true
  }
  return select
}

// Replaces a dropdown's choices, keeping its selection: the saved choice if it is offered, else the one it
// had if that is still offered, else the first. With no choices it is disabled and shows `placeholder`.
export function setChoices(select: HTMLSelectElement, saved: SavedSelect, choices: Choice[], placeholder = '') {
  const previous = select.value
  select.replaceChildren()
  for (const [text, value] of choices) select.add(new Option(text, value))
  select.disabled = choices.length === 0
  if (select.disabled) select.add(new Option(placeholder))
  else if (!saved.restore() && choices.some(([, value]) => value === previous)) select.value = previous
}

// Shows why a dropdown has nothing to offer, such as MIDI being unavailable.
export function showUnavailable(select: HTMLSelectElement, message: string) {
  select.options[0].text = message
  select.disabled = true
}

// MIDI channels 1-16, valued 0-15.
export const MIDI_CHANNELS: Choice[] = Array.from({ length: 16 }, (_, i) => [`${i + 1}`, `${i}`])
