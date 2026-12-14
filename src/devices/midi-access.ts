let request: Promise<MIDIAccess> | undefined

// The page's one MIDI access, asked for on first use. Rejects when the browser has no Web MIDI.
export function midiAccess(): Promise<MIDIAccess> {
  if (!navigator.requestMIDIAccess) return Promise.reject(new Error('MIDI not supported in this browser'))
  return (request ??= navigator.requestMIDIAccess())
}

// Calls `onChange` once MIDI access is granted and again whenever a device comes or goes, or
// `onUnavailable` with a message to show when there is no MIDI.
export function watchMidiDevices(onChange: (access: MIDIAccess) => void, onUnavailable: (message: string) => void) {
  if (!navigator.requestMIDIAccess) {
    onUnavailable('MIDI not supported in this browser')
    return
  }
  midiAccess().then(
    (access) => {
      access.addEventListener('statechange', () => onChange(access))
      onChange(access)
    },
    () => onUnavailable('MIDI access denied'),
  )
}
