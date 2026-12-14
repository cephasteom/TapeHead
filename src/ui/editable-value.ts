// Double-clicking a slider's value makes it editable in place; Enter or blur commits, Escape cancels.
export function makeValueEditable(slider: HTMLInputElement, output: HTMLOutputElement, update: () => void) {
  output.addEventListener('dblclick', (event) => {
    event.stopPropagation()
    if (output.isContentEditable) return
    let cancelled = false
    const finish = () => {
      output.removeEventListener('blur', finish)
      output.removeEventListener('keydown', onKey)
      output.removeEventListener('click', keepFocus)
      output.contentEditable = 'false'
      const value = parseFloat(output.textContent ?? '')
      if (!cancelled && !Number.isNaN(value)) {
        slider.value = String(Math.min(Math.max(value, Number(slider.min)), Number(slider.max)))
      }
      update()
    }
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation()
      if (e.key === 'Enter' || e.key === 'Escape') {
        e.preventDefault()
        cancelled = e.key === 'Escape'
        output.blur()
      }
    }
    // Inside a label, a click would otherwise move focus to the slider.
    const keepFocus = (e: Event) => e.preventDefault()
    output.addEventListener('blur', finish)
    output.addEventListener('keydown', onKey)
    output.addEventListener('click', keepFocus)
    output.contentEditable = 'plaintext-only'
    output.focus()
    getSelection()?.selectAllChildren(output)
  })
}
