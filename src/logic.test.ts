import { describe, expect, it } from 'vitest'
import { snapSpeed } from './controls/midi-map.ts'
import { parseMidi } from './engine/midi/file.ts'
import { nextWind } from './engine/motor.ts'
import { smoothingFactor } from './engine/smoothing.ts'

describe('nextWind', () => {
  it('winds once, doubles, then stops', () => {
    expect(nextWind(0, 1)).toBe(1)
    expect(nextWind(1, 1)).toBe(2)
    expect(nextWind(2, 1)).toBe(0)
    expect(nextWind(0, -1)).toBe(-1)
    expect(nextWind(-1, -1)).toBe(-2)
    expect(nextWind(-2, -1)).toBe(0)
  })
  it('starts over at single speed when pressed the other way', () => {
    expect(nextWind(2, -1)).toBe(-1)
    expect(nextWind(-1, 1)).toBe(1)
  })
})

describe('snapSpeed', () => {
  it('snaps to the nearest eighth when close', () => {
    expect(snapSpeed(1.03)).toBe(1)
    expect(snapSpeed(-0.39)).toBe(-0.375)
    expect(snapSpeed(0.01)).toBe(0)
  })
  it('leaves values between eighths alone', () => {
    expect(snapSpeed(1.06)).toBe(1.06)
  })
})

describe('smoothingFactor', () => {
  it('snaps at smoothing 0', () => {
    expect(smoothingFactor(0, 0.016)).toBe(1)
  })
  it('covers less ground with more smoothing', () => {
    const light = smoothingFactor(0.1, 0.016)
    const heavy = smoothingFactor(1, 0.016)
    expect(light).toBeGreaterThan(heavy)
    expect(heavy).toBeGreaterThan(0)
    expect(light).toBeLessThan(1)
  })
})

// A minimal Standard MIDI File: one track, 96 ticks per quarter, at the default 120 bpm unless `tempo` is given.
function smf(events: number[], tempo?: number): ArrayBuffer {
  const tempoEvent = tempo === undefined ? [] : [0x00, 0xff, 0x51, 0x03, (tempo >> 16) & 0xff, (tempo >> 8) & 0xff, tempo & 0xff]
  const track = [...tempoEvent, ...events, 0x00, 0xff, 0x2f, 0x00]
  const length = track.length
  return new Uint8Array([
    ...[0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96],
    ...[0x4d, 0x54, 0x72, 0x6b, (length >> 24) & 0xff, (length >> 16) & 0xff, (length >> 8) & 0xff, length & 0xff],
    ...track,
  ]).buffer
}

describe('parseMidi', () => {
  it('reads notes in seconds', () => {
    // Note 60 on at 0, off after a quarter (96 ticks = 0.5s at 120bpm); note 64 on then, off a quarter later
    // via running status and velocity 0.
    const song = parseMidi(smf([0x00, 0x90, 60, 127, 0x60, 0x80, 60, 0, 0x00, 0x90, 64, 64, 0x60, 64, 0]))
    expect(song.notes).toEqual([
      { start: 0, duration: 0.5, pitch: 60, velocity: 1 },
      { start: 0.5, duration: 0.5, pitch: 64, velocity: 64 / 127 },
    ])
    expect(song.duration).toBe(1)
  })
  it('applies tempo', () => {
    // 60 bpm: a quarter lasts a second.
    const song = parseMidi(smf([0x00, 0x90, 60, 127, 0x60, 0x80, 60, 0], 1_000_000))
    expect(song.notes[0].duration).toBe(1)
  })
  it('skips percussion and keeps controllers', () => {
    const song = parseMidi(smf([0x00, 0x99, 36, 100, 0x00, 0xb0, 64, 127, 0x60, 0xb0, 64, 0, 0x00, 0xb0, 123, 0]))
    expect(song.notes).toEqual([])
    expect(song.controllers.get(64)).toEqual([
      { time: 0, value: 127 },
      { time: 0.5, value: 0 },
    ])
    expect(song.controllers.has(123)).toBe(false)
  })
  it('rejects other files', () => {
    expect(() => parseMidi(new Uint8Array(20).buffer)).toThrow()
  })
})
