import { describe, expect, it } from 'vitest'
import { CHARACTERS, tapeCharacter, type TapeParams } from './character.ts'
import { createSvf } from './filters.ts'
import { createOversampler, LATENCY } from './oversampler.ts'
import { createTape } from './tape.ts'

const SAMPLE_RATE = 48000
const BLOCK = 128

const db = (x: number) => 20 * Math.log10(x)
function rms(samples: Float32Array | Float64Array, from = 0) {
  let sum = 0
  for (let i = from; i < samples.length; i++) sum += samples[i] * samples[i]
  return Math.sqrt(sum / (samples.length - from))
}
function sine(frequency: number, levelDb: number, length: number) {
  const amplitude = 10 ** (levelDb / 20)
  return Float32Array.from({ length }, (_, i) => amplitude * Math.sin((2 * Math.PI * frequency * i) / SAMPLE_RATE))
}
// Pink-ish noise at `levelDb` RMS, from a fixed seed.
function noise(levelDb: number, length: number) {
  let random = 12345
  let b0 = 0
  let b1 = 0
  let b2 = 0
  const out = new Float32Array(length)
  for (let i = 0; i < length; i++) {
    random ^= random << 13
    random ^= random >>> 17
    random ^= random << 5
    const white = (random >>> 0) / 2147483648 - 1
    b0 = 0.99765 * b0 + white * 0.099046
    b1 = 0.963 * b1 + white * 0.2965164
    b2 = 0.57 * b2 + white * 1.0526913
    out[i] = b0 + b1 + b2 + white * 0.1848
  }
  const scale = 10 ** (levelDb / 20) / rms(out)
  return out.map((x) => x * scale)
}
// Amplitude of `frequency` in `samples` (a single-bin DFT).
function amplitude(samples: Float32Array, frequency: number, from: number) {
  let re = 0
  let im = 0
  for (let i = from; i < samples.length; i++) {
    const phase = (2 * Math.PI * frequency * i) / SAMPLE_RATE
    re += samples[i] * Math.cos(phase)
    im += samples[i] * Math.sin(phase)
  }
  return (2 * Math.hypot(re, im)) / (samples.length - from)
}

// Runs `input` (mono) through a tape set to `params`, block by block as the worklet would.
function runTape(params: TapeParams, input: Float32Array, rate = 1) {
  const tape = createTape(SAMPLE_RATE, params)
  const output = new Float32Array(input.length)
  const rates = new Float32Array(BLOCK).fill(rate)
  for (let at = 0; at < input.length; at += BLOCK) {
    const block = input.slice(at, at + BLOCK)
    tape.process([block], rates)
    output.set(block, at)
  }
  return output
}
const quiet = (params: TapeParams) => ({ ...params, hiss: -300 })

describe('tapeCharacter', () => {
  it('is clean at 0 and lands on each character', () => {
    expect(tapeCharacter(0).mix).toBe(0)
    for (const character of CHARACTERS) {
      const params = tapeCharacter(character.at)
      for (const key of Object.keys(params) as (keyof TapeParams)[]) expect(params[key]).toBeCloseTo(character.params[key], 6)
    }
    expect(tapeCharacter(-1)).toEqual(tapeCharacter(0))
    expect(tapeCharacter(2)).toEqual(tapeCharacter(1))
  })
  it('changes smoothly along the slider', () => {
    for (let amount = 0; amount < 1; amount += 0.001) {
      const a = tapeCharacter(amount)
      const b = tapeCharacter(amount + 0.001)
      expect(Math.abs(b.drive - a.drive)).toBeLessThan(0.2)
      expect(Math.abs(b.mix - a.mix)).toBeLessThan(0.02)
      expect(Math.abs(Math.log(b.tone / a.tone))).toBeLessThan(0.02)
    }
  })
})

describe('oversampler', () => {
  it('delays by exactly its latency', () => {
    const oversampler = createOversampler((x) => x)
    const out = Array.from({ length: 200 }, (_, i) => oversampler.process(i === 0 ? 1 : 0))
    const peak = out.reduce((best, value, i) => (Math.abs(value) > Math.abs(out[best]) ? i : best), 0)
    expect(peak).toBe(LATENCY)
  })
  it('passes the audible band unchanged', () => {
    for (const frequency of [100, 1000, 10000, 18000]) {
      const oversampler = createOversampler((x) => x)
      const input = sine(frequency, 0, 9600)
      const out = Float32Array.from(input, (x) => oversampler.process(x))
      expect(Math.abs(db(amplitude(out, frequency, 4800)))).toBeLessThan(0.1)
    }
  })
  it('filters out harmonics above the audible band instead of folding them back', () => {
    // A cubic gives a 15 kHz sine a 3rd harmonic at 45 kHz, which would fold to 3 kHz without oversampling.
    const oversampler = createOversampler((x) => x - (x * x * x) / 3)
    const out = Float32Array.from(sine(15000, 0, 19200), (x) => oversampler.process(x))
    const fundamental = amplitude(out, 15000, 9600)
    expect(db(amplitude(out, 3000, 9600) / fundamental)).toBeLessThan(-80)
  })
})

describe('svf', () => {
  it('rolls off at its frequency', () => {
    for (const cutoff of [1000, 4000]) {
      const filter = createSvf(SAMPLE_RATE)
      filter.lowpass(cutoff, Math.SQRT1_2)
      const out = sine(cutoff, 0, 9600).map((x) => filter.process(x))
      expect(db(amplitude(out, cutoff, 4800))).toBeCloseTo(-3, 0)
    }
  })
  it('undoes a shelf with its opposite', () => {
    const up = createSvf(SAMPLE_RATE)
    const down = createSvf(SAMPLE_RATE)
    up.highShelf(2500, Math.SQRT1_2, 6)
    down.highShelf(2500, Math.SQRT1_2, -6)
    const input = noise(-12, 4800)
    const out = input.map((x) => down.process(up.process(x)))
    for (let i = 0; i < input.length; i++) expect(out[i]).toBeCloseTo(input[i], 6)
  })
})

describe('tape', () => {
  it('is the clean sound, delayed, when off', () => {
    const input = noise(-18, 4800)
    const out = runTape(tapeCharacter(0), input)
    for (let i = LATENCY; i < input.length; i++) expect(out[i]).toBeCloseTo(input[i - LATENCY], 6)
  })
  it('keeps about the same loudness all along the slider', () => {
    const input = noise(-18, SAMPLE_RATE)
    const clean = rms(input, SAMPLE_RATE / 2)
    for (let amount = 0; amount <= 1.0001; amount += 0.05) {
      const out = runTape(quiet(tapeCharacter(amount)), input)
      expect(Math.abs(db(rms(out, SAMPLE_RATE / 2) / clean))).toBeLessThan(1.5)
    }
  })
  it('distorts more towards the top of the slider', () => {
    const distortion = CHARACTERS.slice(1).map(({ params }) => {
      const out = runTape(quiet(params), sine(1000, -12, SAMPLE_RATE))
      const from = SAMPLE_RATE / 2
      return amplitude(out, 3000, from) / amplitude(out, 1000, from)
    })
    expect(distortion[0]).toBeLessThan(0.005)
    expect(distortion[distortion.length - 1]).toBeGreaterThan(0.05)
    expect(distortion[distortion.length - 1]).toBeGreaterThan(distortion[1])
  })
  it('stays finite and bounded when overloaded, stopped or reversed', () => {
    const params = quiet(tapeCharacter(1))
    for (const rate of [1, 0, -1.5]) {
      const out = runTape(params, sine(200, 24, 9600), rate)
      for (const value of out) {
        expect(Number.isFinite(value)).toBe(true)
        expect(Math.abs(value)).toBeLessThan(20)
      }
    }
  })
  it('darkens as the tape slows', () => {
    const params = quiet(tapeCharacter(0.55))
    const treble = (rate: number) => {
      const out = runTape(params, sine(6000, -30, 9600), rate)
      return amplitude(out, 6000, 4800)
    }
    expect(db(treble(0.5) / treble(1))).toBeLessThan(-6)
  })
  it('hisses only while the tape moves', () => {
    const silence = new Float32Array(SAMPLE_RATE / 2)
    const moving = rms(runTape(tapeCharacter(1), silence, 1), SAMPLE_RATE / 4)
    const stopped = rms(runTape(tapeCharacter(1), silence, 0), SAMPLE_RATE / 4)
    expect(db(moving)).toBeGreaterThan(-70)
    expect(db(moving)).toBeLessThan(-40)
    expect(stopped).toBe(0)
  })
})
