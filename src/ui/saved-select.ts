import { setting } from '../settings.ts'

export interface SavedSelect {
  // The stored value, or null if nothing has been chosen yet.
  stored(): string | null
  // Stores a value that may not be among the current options.
  store(value: string): void
  // Stores the select's current value for next time.
  save(): void
  // Selects the stored value if it is among the current options, and says whether it did.
  // The stored value is kept even when it is missing, so an unplugged device is picked again once it is back.
  restore(): boolean
}

// Remembers a select's value across visits under `key` (see settings.ts), for options that may only appear
// later (such as devices that are listed asynchronously).
export function savedSelect(select: HTMLSelectElement, key: string): SavedSelect {
  const stored = setting(key)
  return {
    stored: stored.get,
    store: stored.set,
    save() {
      stored.set(select.value)
    },
    restore() {
      const saved = stored.get()
      if (saved === null || !Array.from(select.options).some((option) => option.value === saved)) return false
      select.value = saved
      return true
    },
  }
}
