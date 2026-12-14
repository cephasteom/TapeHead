import { describe, expect, it } from 'vitest'
import { keys } from '../settings.ts'
import { deckKeyLabel, faderController, faderOf, masterKeyLabel } from './mappings.ts'
import { crossfadeFromMidi } from './midi-map.ts'

describe('mappings', () => {
  it('numbers the fader controllers from CC4, deck by deck', () => {
    expect(faderController(0, 'speed')).toBe(4)
    expect(faderController(0, 'volume')).toBe(7)
    expect(faderController(1, 'speed')).toBe(8)
    expect(faderOf(11)).toEqual({ deck: 1, fader: 'volume' })
    expect(faderOf(3)).toBeUndefined()
  })
  it('labels the keys', () => {
    expect(deckKeyLabel('play', 0)).toBe('Key: E')
    expect(deckKeyLabel('clear-loop', 1)).toBe('Key: J')
    expect(masterKeyLabel('play')).toBe('Keys: Space, Shift+E, Shift+I')
    expect(masterKeyLabel('mute')).toBe('Keys: Shift+T, Shift+P')
  })
  it('snaps the crossfader to the centre', () => {
    expect(crossfadeFromMidi(64)).toBe(0)
    expect(crossfadeFromMidi(0)).toBe(-1)
    expect(crossfadeFromMidi(127)).toBe(1)
  })
})

// These must match what earlier versions stored, or visitors lose their settings.
describe('setting keys', () => {
  it('keeps the first deck unmarked', () => {
    expect(keys.slider('speed', 0)).toBe('slider:speed')
    expect(keys.slider('speed', 1)).toBe('slider:speed:2')
    expect(keys.slider('crossfade')).toBe('slider:crossfade')
    expect(keys.openPanel(0)).toBe('open-panel')
    expect(keys.openPanel(1)).toBe('open-panel:2')
    expect(keys.select('midi-out-device', 0)).toBe('select:midi-out-device')
    expect(keys.select('audio-channel', 1)).toBe('select:audio-channel:2')
    expect(keys.select('midi-in-device')).toBe('select:midi-in-device')
    expect(keys.fileVolume(0, 'audio', 'a.wav')).toBe('volume:audio:a.wav')
    expect(keys.fileVolume(1, 'midi', 'b.mid')).toBe('volume:deck2:midi:b.mid')
  })
})
