import { setting } from '../settings.ts'
import { makeValueEditable } from './editable-value.ts'

export interface Slider {
  readonly input: HTMLInputElement
  // Moves the slider as if dragged there: the readout, saved value and `apply` all follow.
  set(value: number): void
}

// Wires a range input to `apply`, remembering its value under `key` (see settings.ts) and applying the
// saved value straight away. Double-clicking the slider resets it. With an `output`, that shows the value
// and can be double-clicked to type one in.
export function bindSlider(input: HTMLInputElement, output: HTMLOutputElement | undefined, key: string, apply: (value: number) => void): Slider {
  const stored = setting(key)
  const update = () => {
    apply(input.valueAsNumber)
    if (output) output.textContent = input.valueAsNumber.toFixed(2)
    stored.set(input.value)
  }
  const saved = stored.get()
  if (saved !== null) input.value = saved
  input.addEventListener('input', update)
  input.addEventListener('dblclick', () => {
    input.value = input.defaultValue
    update()
  })
  if (output) makeValueEditable(input, output, update)
  update()
  return {
    input,
    set(value) {
      // The input rounds the value to its step and keeps it within its range.
      input.value = String(value)
      update()
    },
  }
}
