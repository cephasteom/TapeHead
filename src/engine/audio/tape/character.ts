// The Tape slider: one control, 0 to 1, that moves through a series of tape characters on its way up,
// each a different mix of drive, saturation, bias, tone, head bump and hiss. Between characters it eases
// out of one and into the next, so each character is a sweet spot the slider settles near.

export interface TapeParams {
  // Level into the tape, in dB.
  drive: number
  // How soon the tape saturates, 0 to 1 (see hysteresis.ts).
  saturation: number
  // AC bias, 0 to 1 (see hysteresis.ts).
  bias: number
  // Treble loss: the frequency (Hz) the playback rolls off above at normal speed. It moves with the speed.
  tone: number
  // The low-frequency rise of the playback head, in dB; its frequency moves with the speed.
  headBump: number
  // Tape noise, in dBFS.
  hiss: number
  // Level after the tape, in dB, so the slider changes the sound more than the loudness.
  makeup: number
  // How much of the tape is heard against the clean sound, 0 to 1.
  mix: number
}

interface Character {
  name: string
  at: number
  params: TapeParams
}

// Makeup values are measured, not chosen: see tape.test.ts, which checks the level holds across the slider.
export const CHARACTERS: Character[] = [
  {
    name: 'Off',
    at: 0,
    params: { drive: 0, saturation: 0.1, bias: 1, tone: 22000, headBump: 0, hiss: -120, makeup: 0, mix: 0 },
  },
  {
    name: 'Mastering tape',
    at: 0.15,
    params: { drive: -2, saturation: 0.25, bias: 0.95, tone: 20000, headBump: 1, hiss: -86, makeup: 0.65, mix: 1 },
  },
  {
    name: 'Hot studio tape',
    at: 0.35,
    params: { drive: 4, saturation: 0.45, bias: 0.85, tone: 16000, headBump: 2.5, hiss: -78, makeup: 1.2, mix: 1 },
  },
  {
    name: 'Cassette',
    at: 0.55,
    params: { drive: 2, saturation: 0.5, bias: 0.7, tone: 9000, headBump: 3.5, hiss: -62, makeup: 1.3, mix: 1 },
  },
  {
    name: 'Underbiased',
    at: 0.75,
    params: { drive: 8, saturation: 0.6, bias: 0.3, tone: 12000, headBump: 2, hiss: -70, makeup: 3.05, mix: 1 },
  },
  {
    name: 'Worn out',
    at: 1,
    params: { drive: 14, saturation: 0.9, bias: 0.45, tone: 5500, headBump: 4.5, hiss: -60, makeup: 8.3, mix: 1 },
  },
]

const KEYS = Object.keys(CHARACTERS[0].params) as (keyof TapeParams)[]

// Eases from 0 to 1 with no slope at either end, so the slider lingers at each character.
const smoothstep = (t: number) => t * t * (3 - 2 * t)

// The tape's settings at `amount` (0 to 1) along the slider.
export function tapeCharacter(amount: number): TapeParams {
  amount = Math.min(1, Math.max(0, amount))
  let next = 1
  while (next < CHARACTERS.length - 1 && CHARACTERS[next].at < amount) next++
  const from = CHARACTERS[next - 1]
  const to = CHARACTERS[next]
  const t = smoothstep((amount - from.at) / (to.at - from.at))
  const params = {} as TapeParams
  for (const key of KEYS) {
    const a = from.params[key]
    const b = to.params[key]
    // Frequencies are heard in ratios, so tone eases between them on a log scale.
    params[key] = key === 'tone' ? a * (b / a) ** t : a + (b - a) * t
  }
  return params
}
