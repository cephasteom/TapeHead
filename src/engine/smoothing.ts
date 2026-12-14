// Time constant (seconds) of the exponential smoothing at smoothing 1.
const MAX_SMOOTHING_SECONDS = 2

// Fraction of the remaining distance to cover this frame: 1 at smoothing 0 (snap), less above.
export function smoothingFactor(smoothing: number, dt: number): number {
  if (smoothing <= 0) return 1
  return 1 - Math.exp(-dt / (smoothing * MAX_SMOOTHING_SECONDS))
}
