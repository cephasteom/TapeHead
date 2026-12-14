// Filters for the tape model (tape.ts). Runs on the audio thread, so there are no allocations per sample.

// A state-variable filter in the trapezoidal (TPT) form described by Andrew Simper (Cytomic).
// It stays stable and quiet while its settings change from block to block, as they do when the playback
// speed moves the tape's losses about. Set it with one of the shapes below and call `process` per sample.
export interface Svf {
  lowpass(frequency: number, q: number): void
  // A peak (or dip, for negative gain) centred on `frequency`.
  bell(frequency: number, q: number, gainDb: number): void
  // Boosts (or cuts) everything above about `frequency`. A shelf of -gain exactly undoes one of +gain.
  highShelf(frequency: number, q: number, gainDb: number): void
  process(input: number): number
  reset(): void
}

// Keeps a filter's frequency safely inside the sample rate.
const MAX_FREQUENCY_RATIO = 0.49

export function createSvf(sampleRate: number): Svf {
  let ic1 = 0
  let ic2 = 0
  let a1 = 1
  let a2 = 0
  let a3 = 0
  let m0 = 1
  let m1 = 0
  let m2 = 0

  const warp = (frequency: number) => Math.tan((Math.PI * Math.min(frequency, sampleRate * MAX_FREQUENCY_RATIO)) / sampleRate)
  const set = (g: number, k: number) => {
    a1 = 1 / (1 + g * (g + k))
    a2 = g * a1
    a3 = g * a2
  }

  return {
    lowpass(frequency, q) {
      set(warp(frequency), 1 / q)
      m0 = 0
      m1 = 0
      m2 = 1
    },
    bell(frequency, q, gainDb) {
      const a = 10 ** (gainDb / 40)
      const k = 1 / (q * a)
      set(warp(frequency), k)
      m0 = 1
      m1 = k * (a * a - 1)
      m2 = 0
    },
    highShelf(frequency, q, gainDb) {
      const a = 10 ** (gainDb / 40)
      const k = 1 / q
      set(warp(frequency) * Math.sqrt(a), k)
      m0 = a * a
      m1 = k * (1 - a) * a
      m2 = 1 - a * a
    },
    process(v0) {
      const v3 = v0 - ic2
      const v1 = a1 * ic1 + a2 * v3
      const v2 = ic2 + a2 * ic1 + a3 * v3
      ic1 = 2 * v1 - ic1
      ic2 = 2 * v2 - ic2
      // Flushes tiny values left as a sound dies away, which would otherwise slow the CPU (denormals).
      if (Math.abs(ic1) < 1e-30) ic1 = 0
      if (Math.abs(ic2) < 1e-30) ic2 = 0
      return m0 * v0 + m1 * v1 + m2 * v2
    },
    reset() {
      ic1 = 0
      ic2 = 0
    },
  }
}

// Removes any constant offset, below about `cutoff` Hz.
export function createDcBlocker(sampleRate: number, cutoff = 8) {
  const r = 1 - (2 * Math.PI * cutoff) / sampleRate
  let x1 = 0
  let y1 = 0
  return {
    process(x: number) {
      let y = x - x1 + r * y1
      if (Math.abs(y) < 1e-30) y = 0
      x1 = x
      y1 = y
      return y
    },
    reset() {
      x1 = 0
      y1 = 0
    },
  }
}
