import { describe, expect, it } from 'vitest'
import { keys } from '../settings.ts'
import { deckKeyLabel, faderController, faderOf, masterKeyLabel, panelKeyLabel } from './mappings.ts'
import { crossfadeFromMidi } from './midi-map.ts'

describe('mappings', () => {
  it('maps Volume to CC1-3 and the other faders from CC4, deck by deck', () => {
    expect(faderController(0, 'volume')).toBe(1)
    expect(faderController(1, 'volume')).toBe(2)
    expect(faderController(2, 'volume')).toBe(3)
    expect(faderOf(1)).toEqual({ deck: 0, fader: 'volume' })
    expect(faderOf(2)).toEqual({ deck: 1, fader: 'volume' })
    expect(faderOf(3)).toEqual({ deck: 2, fader: 'volume' })
    expect(faderController(0, 'tape')).toBe(4)
    expect(faderController(0, 'smoothing')).toBe(7)
    expect(faderController(1, 'tape')).toBe(8)
    expect(faderController(1, 'speed')).toBe(9)
    expect(faderOf(5)).toEqual({ deck: 0, fader: 'speed' })
    expect(faderOf(11)).toEqual({ deck: 1, fader: 'smoothing' })
    expect(faderController(2, 'tape')).toBe(12)
    expect(faderOf(15)).toEqual({ deck: 2, fader: 'smoothing' })
    expect(faderOf(16)).toBeUndefined()
  })
  it('labels the keys', () => {
    expect(deckKeyLabel('play', 0)).toBe('Key: 3')
    expect(deckKeyLabel('play', 1)).toBe('Key: 7')
    expect(deckKeyLabel('play', 2)).toBe('Key: -')
    expect(deckKeyLabel('fast-forward', 2)).toBe('Key: =')
    expect(deckKeyLabel('mute', 0)).toBe('Key: Q')
    expect(deckKeyLabel('hi', 1)).toBe('Key: I')
    expect(deckKeyLabel('hi', 2)).toBe('Key: ]')
    expect(deckKeyLabel('loop', 1)).toBe('Key: G')
    expect(deckKeyLabel('clear-loop', 2)).toBe('Key: ;')
    expect(masterKeyLabel('play')).toBe('Keys: Space, Shift+3')
    expect(masterKeyLabel('mute')).toBe('Key: Shift+Q')
    expect(masterKeyLabel('clear-loop')).toBe('Key: Shift+S')
    expect(panelKeyLabel('files', 0)).toBe('Key: Z')
    expect(panelKeyLabel('routing', 1)).toBe('Key: M')
    expect(panelKeyLabel('routing', 2)).toBe('Key: /')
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
    expect(keys.slider('tape', 0)).toBe('slider:tape')
    expect(keys.slider('tape', 1)).toBe('slider:tape:2')
    expect(keys.slider('crossfade')).toBe('slider:crossfade')
    expect(keys.openPanel(0)).toBe('open-panel')
    expect(keys.openPanel(1)).toBe('open-panel:2')
    expect(keys.select('midi-out-device', 0)).toBe('select:midi-out-device')
    expect(keys.select('audio-channel', 1)).toBe('select:audio-channel:2')
    expect(keys.select('midi-in-device')).toBe('select:midi-in-device')
    expect(keys.fileVolume(0, 'audio', 'a.wav')).toBe('volume:audio:a.wav')
    expect(keys.fileVolume(1, 'midi', 'b.mid')).toBe('volume:deck2:midi:b.mid')
    expect(keys.slider('speed', 2)).toBe('slider:speed:3')
    expect(keys.fileVolume(2, 'audio', 'c.wav')).toBe('volume:deck3:audio:c.wav')
  })
})
