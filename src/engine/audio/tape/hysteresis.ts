// The magnetisation of tape, following the Jiles-Atherton model of magnetic hysteresis, as in Jatin
// Chowdhury's "Real-time Physical Modelling for Analog Tape Machines" (DAFx 2019).
//
// The signal is the field H from the record head; the tape's magnetisation M follows it along an S-shaped
// curve that flattens towards saturation, and lags it on the way back (the hysteresis loop), more so the
// less AC bias the tape is recorded with. M is found by solving the model's differential equation with
// fourth-order Runge-Kutta, one step per (oversampled) sample.

export interface HysteresisSettings {
  // How close the magnetic curve's knee sits to the signal, 0 to 1: more saturates sooner and harder.
  saturation: number
  // AC bias, 0 to 1: full bias records cleanly; less leaves the tape lagging the signal, which is gritty
  // and loses quiet detail.
  bias: number
}

// Saturation magnetisation: everything else is scaled to it.
const MS = 1
// Coupling between magnetic domains; kept small, as larger values make the model unstable.
const ALPHA = 1.6e-3
// Width of the hysteresis loop (pinning), relative to the curve's knee `a`.
const PINNING = 0.5
// Below this |Q| the Langevin function and its slope use their series, as the exact forms cancel badly.
const SERIES_BELOW = 0.05
// Damping of the field's rate of change (alpha transform): the plain bilinear derivative rings at Nyquist.
const DERIVATIVE_DAMPING = 0.75
// The field's rate of change is flushed to 0 below this. Under a steady field it decays by -DERIVATIVE_DAMPING
// a step and, left alone, sticks at the smallest denormal number forever, which is slow to compute with.
const FLUSH_BELOW = 1e-20

export interface Hysteresis {
  // Sets the shape of the magnetic curve; cheap enough to call every sample.
  set(settings: HysteresisSettings): void
  // Magnetises the tape with field `h`, returning the magnetisation scaled so quiet signals pass at about
  // the level they came in.
  process(h: number): number
  reset(): void
}

// `sampleRate` is the rate `process` is called at.
export function createHysteresis(sampleRate: number): Hysteresis {
  const T = 1 / sampleRate
  // The curve's knee (domain wall density): smaller saturates at lower fields.
  let a = 1
  // Fraction of the magnetisation that is reversible: near 1 is well biased tape.
  let c = 1
  let k = 0.5
  // Small-signal gain of the curve, which `process` divides out.
  let normal = 1

  let m1 = 0
  let h1 = 0
  let hd1 = 0

  // dM/dt for magnetisation m in field h, changing at hd.
  const slope = (m: number, h: number, hd: number) => {
    const q = (h + ALPHA * m) / a
    let langevin: number
    let langevinSlope: number
    if (Math.abs(q) < SERIES_BELOW) {
      langevin = q / 3 - (q * q * q) / 45
      langevinSlope = 1 / 3 - (q * q) / 15
    } else {
      const coth = 1 / Math.tanh(q)
      langevin = coth - 1 / q
      langevinSlope = 1 / (q * q) - coth * coth + 1
    }
    const difference = MS * langevin - m
    const direction = hd >= 0 ? 1 : -1
    // Irreversible change only happens while the field pulls the magnetisation towards the curve.
    const moving = direction * difference > 0 ? 1 : 0
    const reversible = (c * MS * langevinSlope) / a
    // Its denominator, kept from reaching zero (where the model would blow up) on very well biased tape.
    const pinning = (1 - c) * k
    const resistance = direction * Math.max(pinning - ALPHA * Math.abs(difference), pinning / 2)
    const irreversible = (moving * (1 - c) * difference) / resistance
    return (hd * (irreversible + reversible)) / (1 - ALPHA * reversible)
  }

  return {
    set({ saturation, bias }) {
      a = MS / (0.01 + 6 * saturation)
      c = 0.1 + 0.89 * bias
      k = PINNING * a
      normal = (3 * a) / MS
    },
    process(h) {
      const hd = ((1 + DERIVATIVE_DAMPING) / T) * (h - h1) - DERIVATIVE_DAMPING * hd1
      const hMid = (h + h1) / 2
      const hdMid = (hd + hd1) / 2
      const k1 = T * slope(m1, h1, hd1)
      const k2 = T * slope(m1 + k1 / 2, hMid, hdMid)
      const k3 = T * slope(m1 + k2 / 2, hMid, hdMid)
      const k4 = T * slope(m1 + k3, h, hd)
      let m = m1 + k1 / 6 + k2 / 3 + k3 / 3 + k4 / 6
      // A step that misbehaves (which should not happen) starts again from rest rather than sticking.
      if (!Number.isFinite(m) || !Number.isFinite(hd)) {
        m1 = h1 = hd1 = 0
        return 0
      }
      m = Math.max(-MS, Math.min(MS, m))
      m1 = m
      h1 = h
      hd1 = Math.abs(hd) < FLUSH_BELOW ? 0 : hd
      return m * normal
    },
    reset() {
      m1 = 0
      h1 = 0
      hd1 = 0
    },
  }
}
