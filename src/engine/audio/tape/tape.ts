// A reel's tape: what recording the sound onto magnetic tape and playing it back does to it. Runs on the
// audio thread inside scrub-worklet.ts, after the files are mixed; nothing here allocates per sample.
//
// Each channel goes:
//   drive → record pre-emphasis → [4x oversampled: magnetic hysteresis] → hiss → de-emphasis
//   → playback losses (treble loss, head bump) → DC blocker → makeup, mixed against the clean sound.
// Pre-emphasis lifts the treble before the tape and de-emphasis puts it back after, so treble saturates
// first, as on a real machine, and the hiss comes out darker.
// The playback losses depend on the tape's wavelength, which is speed over frequency, so their frequencies
// move with the playback speed: tape slowed by hand sounds darker and its bass bump drops. The hiss is on
// the tape too, so it is darkened the same way and stops when the reel does.

import type { TapeParams } from './character.ts'
import { createDcBlocker, createSvf } from './filters.ts'
import { createHysteresis } from './hysteresis.ts'
import { createOversampler, LATENCY } from './oversampler.ts'

// Below this speed the sound (and the hiss with it) fades to silence rather than holding a single sample.
export const FADE_BELOW_RATE = 0.05

// Time constant (seconds) of the glide when the settings change, so moving the slider never crackles.
const SETTINGS_SMOOTHING_SECONDS = 0.03
// Record pre-emphasis (and the playback de-emphasis that undoes it).
const EMPHASIS_FREQUENCY = 2500
const EMPHASIS_DB = 6
const EMPHASIS_Q = Math.SQRT1_2
// Treble loss: a gentle 12 dB/octave rolloff.
const LOSS_Q = 0.6
// The head bump's frequency at normal speed, and how broad it is.
const HEAD_BUMP_FREQUENCY = 80
const HEAD_BUMP_Q = 1.2
// Near standstill the losses stop following the speed down here.
const MIN_LOSS_FREQUENCY = 150
const MIN_HEAD_BUMP_FREQUENCY = 15
// Scales the pink noise generator to about unit RMS, so `hiss` reads as dBFS.
const PINK_SCALE = 0.6
// Below this the tape is faded out entirely, and is no longer computed.
const SILENT_MIX = 1e-4

const fromDb = (db: number) => 10 ** (db / 20)

// The settings that glide, as the processing uses them (gains rather than dB).
interface Settings {
  drive: number
  saturation: number
  bias: number
  tone: number
  headBump: number
  hiss: number
  makeup: number
  mix: number
}

const settingsOf = (params: TapeParams): Settings => ({
  drive: fromDb(params.drive),
  saturation: params.saturation,
  bias: params.bias,
  tone: params.tone,
  headBump: params.headBump,
  hiss: fromDb(params.hiss),
  makeup: fromDb(params.makeup),
  mix: params.mix,
})

function createChannel(sampleRate: number, seed: number) {
  const hysteresis = createHysteresis(sampleRate * 4)
  const oversampler = createOversampler(hysteresis.process)
  const preEmphasis = createSvf(sampleRate)
  const deEmphasis = createSvf(sampleRate)
  preEmphasis.highShelf(EMPHASIS_FREQUENCY, EMPHASIS_Q, EMPHASIS_DB)
  deEmphasis.highShelf(EMPHASIS_FREQUENCY, EMPHASIS_Q, -EMPHASIS_DB)
  const loss = createSvf(sampleRate)
  const bump = createSvf(sampleRate)
  const dcBlocker = createDcBlocker(sampleRate)
  // The clean sound, held back by as long as the oversampling takes.
  const dry = new Float64Array(LATENCY)
  let dryIndex = 0
  // Noise: a xorshift generator, through Paul Kellet's pinking filter.
  let random = seed
  let p0 = 0
  let p1 = 0
  let p2 = 0
  const pink = () => {
    random ^= random << 13
    random ^= random >>> 17
    random ^= random << 5
    const white = (random >>> 0) / 2147483648 - 1
    p0 = 0.99765 * p0 + white * 0.099046
    p1 = 0.963 * p1 + white * 0.2965164
    p2 = 0.57 * p2 + white * 1.0526913
    return (p0 + p1 + p2 + white * 0.1848) * PINK_SCALE
  }

  return {
    hysteresis,
    loss,
    bump,
    delay(input: number) {
      const output = dry[dryIndex]
      dry[dryIndex] = input
      dryIndex = dryIndex + 1 === LATENCY ? 0 : dryIndex + 1
      return output
    },
    // The sound off the tape, for one sample in; `noise` is the hiss level (gain) at this moment.
    tape(input: number, s: Settings, noise: number) {
      hysteresis.set(s)
      const magnetised = oversampler.process(preEmphasis.process(input * s.drive)) / s.drive
      let output = deEmphasis.process(magnetised + pink() * noise)
      output = bump.process(loss.process(output))
      return dcBlocker.process(output) * s.makeup
    },
    // Starts the tape again from rest, when it comes back in after being faded out.
    reset() {
      hysteresis.reset()
      oversampler.clear()
      preEmphasis.reset()
      deEmphasis.reset()
      loss.reset()
      bump.reset()
      dcBlocker.reset()
      p0 = p1 = p2 = 0
    },
  }
}

type Channel = ReturnType<typeof createChannel>

export interface Tape {
  set(params: TapeParams): void
  // Puts the block in `channels` through the tape in place; `rates` holds the playback speed at each sample.
  process(channels: Float32Array[], rates: Float32Array): void
}

export function createTape(sampleRate: number, initial: TapeParams): Tape {
  const channels: Channel[] = []
  let target = settingsOf(initial)
  const now = { ...target }
  let silent = now.mix < SILENT_MIX
  const glide = 1 - Math.exp(-1 / (SETTINGS_SMOOTHING_SECONDS * sampleRate))

  return {
    set(params) {
      target = settingsOf(params)
    },
    process(blocks, rates) {
      while (channels.length < blocks.length) channels.push(createChannel(sampleRate, 0x9e3779b9 ^ (channels.length + 1) * 0x85ebca6b))
      const length = blocks[0].length

      if (silent && target.mix > 0) {
        silent = false
        for (const channel of channels) channel.reset()
      }
      if (silent) {
        // Still held back by the same latency, so the sound doesn't jump when the tape comes back in.
        for (let c = 0; c < blocks.length; c++) {
          const block = blocks[c]
          const channel = channels[c]
          for (let i = 0; i < length; i++) block[i] = channel.delay(block[i])
        }
        return
      }

      // The losses move with the block's average speed; the playhead's speed is smoothed already.
      let speed = 0
      for (let i = 0; i < length; i++) speed += Math.abs(rates[i])
      speed /= length
      const blockGlide = 1 - (1 - glide) ** length
      now.tone += (target.tone - now.tone) * blockGlide
      now.headBump += (target.headBump - now.headBump) * blockGlide
      const lossFrequency = Math.max(MIN_LOSS_FREQUENCY, now.tone * speed)
      const bumpFrequency = Math.max(MIN_HEAD_BUMP_FREQUENCY, HEAD_BUMP_FREQUENCY * speed)
      for (const channel of channels) {
        channel.loss.lowpass(lossFrequency, LOSS_Q)
        channel.bump.bell(bumpFrequency, HEAD_BUMP_Q, now.headBump)
      }

      for (let i = 0; i < length; i++) {
        now.drive += (target.drive - now.drive) * glide
        now.saturation += (target.saturation - now.saturation) * glide
        now.bias += (target.bias - now.bias) * glide
        now.hiss += (target.hiss - now.hiss) * glide
        now.makeup += (target.makeup - now.makeup) * glide
        now.mix += (target.mix - now.mix) * glide
        const noise = now.hiss * Math.min(1, Math.abs(rates[i]) / FADE_BELOW_RATE)
        for (let c = 0; c < blocks.length; c++) {
          const block = blocks[c]
          const channel = channels[c]
          const input = block[i]
          const dry = channel.delay(input)
          let wet = channel.tape(input, now, noise)
          // Should the tape ever go wrong, its filters would stay that way and silence the reel for good, so it
          // starts again from rest instead and the clean sound fills in for that sample.
          if (!Number.isFinite(wet)) {
            channel.reset()
            wet = dry
          }
          // Linear, as the two are in step: an equal-power blend would swell in the middle.
          block[i] = dry + (wet - dry) * now.mix
        }
      }

      if (target.mix === 0 && now.mix < SILENT_MIX) {
        now.mix = 0
        silent = true
      }
    },
  }
}
