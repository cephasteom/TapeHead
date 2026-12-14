import type { MidiInput } from '../devices/midi-in.ts'
import type { Mixer } from '../engine/mixer.ts'
import type { Slider } from '../ui/slider.ts'
import { CROSSFADE_CONTROLLER, faderOf, type Fader } from './mappings.ts'

// The speed fader snaps to the nearest eighth (0, ±1/8, ±1/4, ±3/8 ... ±2) when it lands near one, so
// exact musical speeds can be hit despite MIDI's coarse 128 steps.
const SPEED_SNAP_STEP = 1 / 8
// How close (in speed units) a fader value must be to snap; about one and a quarter MIDI steps.
const SPEED_SNAP_DISTANCE = 0.04

export function snapSpeed(speed: number) {
  const nearest = Math.round(speed / SPEED_SNAP_STEP) * SPEED_SNAP_STEP
  return Math.abs(nearest - speed) <= SPEED_SNAP_DISTANCE ? nearest : speed
}

// The crossfader snaps to the centre within about a MIDI step of it, as 128 steps have no exact middle.
export function crossfadeFromMidi(value: number) {
  const mapped = (value / 127) * 2 - 1
  return Math.abs(mapped) < 0.02 ? 0 : mapped
}

// Moves a slider to a MIDI controller value, 0-127 spread across its range.
function faderFromMidi(slider: Slider, fader: Fader, value: number) {
  const min = Number(slider.input.min)
  const mapped = min + (value / 127) * (Number(slider.input.max) - min)
  return fader === 'speed' ? snapSpeed(mapped) : mapped
}

// Runs the MIDI mapping (see mappings.ts). Controllers move the on-screen sliders, so their readouts and
// saved values follow.
export function setupMidiMap(input: MidiInput, mixer: Mixer, crossfade: Slider, faders: Record<Fader, Slider>[]) {
  input.onMessage((data) => {
    if (data.length < 3) return
    // Pitch bend down adds friction to every spool (full bend holds them still); bend up speeds them slightly.
    // The wheel springs back to centre on release, which lifts either.
    if ((data[0] & 0xf0) === 0xe0) {
      const bend = ((data[2] << 7) | data[1]) - 8192
      mixer.setBend(bend / (bend < 0 ? 8192 : 8191))
      return
    }
    const [status, controller, value] = data
    if ((status & 0xf0) !== 0xb0) return
    if (controller === CROSSFADE_CONTROLLER) {
      crossfade.set(crossfadeFromMidi(value))
      return
    }
    const target = faderOf(controller)
    const slider = target && faders[target.deck]?.[target.fader]
    if (target && slider) slider.set(faderFromMidi(slider, target.fader, value))
  })
}
