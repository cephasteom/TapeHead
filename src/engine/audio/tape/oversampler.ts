// 4x oversampling for the tape model (tape.ts), so the harmonics its saturation adds above the audible
// band are filtered away instead of folding back down as harsh aliasing.
//
// Each 2x step is a linear-phase halfband FIR (Kaiser-windowed sinc), run polyphase: half its taps are zero
// and the centre one is 0.5, so each output costs only the nonzero taps. Being linear phase, the whole
// round trip is a pure delay of LATENCY samples, which the dry signal is delayed by to stay in line.

// Taps of each stage: halfbands have 4n+3 taps. The first stage, at 2x, has the steep job of keeping the
// audible band (to about 20 kHz at 48 kHz) and removing all above half the sample rate; the second, at 4x,
// only has to clear a wide gap.
const STAGE1_TAPS = 95
const STAGE2_TAPS = 31
// Kaiser window shape: about 90 dB of stopband attenuation.
const KAISER_BETA = 8.96

const stage1Delay = (STAGE1_TAPS - 1) / 2
const stage2Delay = (STAGE2_TAPS - 1) / 2

// Delay of the round trip in samples at the base rate. Each stage up and down delays by its centre tap,
// at its own rate; the second stage's two halves add up to half a base sample short of a whole one, so the
// round trip adds one sample at 2x to come out whole.
export const LATENCY = stage1Delay + (stage2Delay + 1) / 2

// Zeroth-order modified Bessel function of the first kind, for the Kaiser window.
function besselI0(x: number) {
  let sum = 1
  let term = 1
  for (let k = 1; k < 50; k++) {
    term *= (x / (2 * k)) ** 2
    sum += term
    if (term < sum * 1e-17) break
  }
  return sum
}

// A halfband lowpass of `length` taps (4n+3), with a gain of 1 at DC.
export function halfbandTaps(length: number) {
  const centre = (length - 1) / 2
  const taps = new Float64Array(length)
  let sum = 0
  for (let n = 0; n < length; n++) {
    const m = n - centre
    if (m === 0 || m % 2 === 0) continue
    const ratio = m / centre
    const window = besselI0(KAISER_BETA * Math.sqrt(1 - ratio * ratio)) / besselI0(KAISER_BETA)
    taps[n] = (Math.sin((Math.PI * m) / 2) / (Math.PI * m)) * window
    sum += taps[n]
  }
  // The centre tap is 0.5 and the others share the other half.
  for (let n = 0; n < length; n++) taps[n] *= 0.5 / sum
  taps[centre] = 0.5
  return taps
}

// A history of the latest samples, read back newest first without wrapping: every sample is written
// twice, `size` apart, so `size` samples always sit in a row ending at `newest`.
function createHistory(size: number) {
  const data = new Float64Array(size * 2)
  let index = 0
  return {
    data,
    push(value: number) {
      index = index === 0 ? size - 1 : index - 1
      data[index] = value
      data[index + size] = value
    },
    // Where the newest sample is; the one `n` back is at newest + n.
    newest: () => index,
    clear: () => data.fill(0),
  }
}

// The even-numbered taps, the only nonzero ones on one polyphase branch.
function evenTaps(taps: Float64Array) {
  const even = new Float64Array((taps.length + 1) / 2)
  for (let i = 0; i < even.length; i++) even[i] = taps[2 * i]
  return even
}

// Doubles the rate: each input sample becomes two.
function createUpsampler(length: number) {
  const taps = evenTaps(halfbandTaps(length))
  // The odd branch is just the centre tap, 0.5, doubled to make up for the zeros put between samples.
  const centreBack = ((length - 1) / 2 - 1) / 2
  const history = createHistory(taps.length)
  return {
    process(input: number, output: Float64Array, offset: number) {
      history.push(input)
      const data = history.data
      const newest = history.newest()
      let even = 0
      for (let i = 0; i < taps.length; i++) even += taps[i] * data[newest + i]
      output[offset] = 2 * even
      output[offset + 1] = data[newest + centreBack]
    },
    clear: history.clear,
  }
}

// Halves the rate: each pair of input samples becomes one.
function createDownsampler(length: number) {
  const taps = evenTaps(halfbandTaps(length))
  // The centre tap reaches the odd-numbered samples this far back, counting the pair being added.
  const centreBack = ((length - 1) / 2 + 1) / 2
  const evens = createHistory(taps.length)
  const odds = createHistory(centreBack + 1)
  return {
    process(input: Float64Array, offset: number) {
      evens.push(input[offset])
      const data = evens.data
      const newest = evens.newest()
      let sum = 0
      for (let i = 0; i < taps.length; i++) sum += taps[i] * data[newest + i]
      sum += 0.5 * odds.data[odds.newest() + centreBack - 1]
      odds.push(input[offset + 1])
      return sum
    },
    clear() {
      evens.clear()
      odds.clear()
    },
  }
}

// Runs `shape` at 4x the rate on each sample given to `process`, returning the result at the base rate.
export function createOversampler(shape: (sample: number) => number) {
  const up1 = createUpsampler(STAGE1_TAPS)
  const up2 = createUpsampler(STAGE2_TAPS)
  const down2 = createDownsampler(STAGE2_TAPS)
  const down1 = createDownsampler(STAGE1_TAPS)
  const twice = new Float64Array(2)
  const fourTimes = new Float64Array(2)
  const shaped = new Float64Array(2)
  const back = new Float64Array(2)
  // One sample of delay at 2x, to bring the round trip to a whole number of base samples.
  let held = 0

  return {
    process(input: number) {
      up1.process(input, twice, 0)
      for (let half = 0; half < 2; half++) {
        up2.process(twice[half], fourTimes, 0)
        shaped[0] = shape(fourTimes[0])
        shaped[1] = shape(fourTimes[1])
        back[half] = held
        held = down2.process(shaped, 0)
      }
      return down1.process(back, 0)
    },
    clear() {
      up1.clear()
      up2.clear()
      down2.clear()
      down1.clear()
      held = 0
    },
  }
}
