import { describe, expect, it } from 'vitest'
import { createLoopRegion } from './loop-region.ts'
import { crossfadeGain } from './mixer.ts'
import { createMotor } from './motor.ts'
import { createSpool, START_ANGLE } from './spool.ts'

describe('LoopRegion', () => {
  it('marks a loop in either order and engages it', () => {
    const loop = createLoopRegion()
    loop.markStart(5)
    expect(loop.isMarking()).toBe(true)
    expect(loop.markEnd(2)).toBe(true)
    expect(loop.get()).toEqual({ start: 2, end: 5 })
    expect(loop.isMarking()).toBe(false)
    expect(loop.isOutside(6)).toBe(true)
    expect(loop.wrap(6)).toBe(3)
    expect(loop.wrap(1)).toBe(4)
  })
  it('drops a loop shorter than its minimum', () => {
    const loop = createLoopRegion(1)
    loop.markStart(0)
    expect(loop.markEnd(0.5)).toBe(false)
    expect(loop.get()).toBeUndefined()
  })
  it('ignores an end with no start', () => {
    const loop = createLoopRegion()
    expect(loop.markEnd(3)).toBe(false)
  })
  it('lets a disengaged playhead move freely until it enters', () => {
    const loop = createLoopRegion()
    loop.markStart(2)
    loop.markEnd(4)
    loop.disengage()
    expect(loop.isOutside(0)).toBe(false)
    expect(loop.isOutside(3)).toBe(false)
    expect(loop.isOutside(5)).toBe(true)
  })
})

describe('Spool', () => {
  it('counts travel across the ±π seam', () => {
    const spool = createSpool()
    spool.setAngle(0)
    spool.setAngle(1.5)
    spool.setAngle(3)
    spool.setAngle(-3)
    // From 3 to -3 is a short turn forward past π, not almost a full turn back.
    expect(spool.getTravel()).toBeCloseTo(3 - START_ANGLE + (2 * Math.PI - 6))
  })
  it('jumps and resets without counting as speed', () => {
    const spool = createSpool()
    const resets = spool.getResets()
    spool.jump(1)
    expect(spool.getTravel()).toBe(1)
    spool.reset()
    expect(spool.getTravel()).toBe(0)
    expect(spool.getAngle()).toBe(START_ANGLE)
    expect(spool.getResets()).toBe(resets + 2)
  })
  it('chases the pointer when smoothed', () => {
    const spool = createSpool()
    spool.setSmoothing(0.5)
    spool.grab()
    spool.dragTo(0, 0)
    expect(spool.getAngle()).toBe(START_ANGLE)
    spool.tick(16, 0.016)
    expect(spool.getAngle()).toBeGreaterThan(START_ANGLE)
    expect(spool.getAngle()).toBeLessThan(0)
  })
})

describe('Motor', () => {
  it('turns the spool only while running', () => {
    const spool = createSpool()
    const motor = createMotor(spool)
    motor.tick(0, 0.1)
    expect(spool.getTravel()).toBe(0)
    motor.setPlaying(true)
    motor.tick(100, 0.1)
    // Speed 1 with no flutter or smoothing: half a revolution a second.
    expect(spool.getTravel()).toBeCloseTo(0.1 * Math.PI)
  })
  it('winds at double speed on a second press', () => {
    const spool = createSpool()
    const motor = createMotor(spool)
    motor.setWind(2)
    motor.tick(100, 0.1)
    expect(spool.getTravel()).toBeCloseTo(0.1 * Math.PI * 4)
  })
})

describe('crossfadeGain', () => {
  const gains = (value: number, count: number) => Array.from({ length: count }, (_, i) => crossfadeGain(value, i, count))
  it('fades two decks as it always has', () => {
    expect(gains(0, 2)).toEqual([1, 1])
    expect(gains(-1, 2)).toEqual([1, 0])
    expect(gains(1, 2)).toEqual([0, 1])
    expect(gains(0.25, 2)).toEqual([0.75, 1])
  })
  it('isolates the end decks at the ends with three decks, the middle one fading towards either', () => {
    expect(gains(0, 3)).toEqual([1, 1, 1])
    expect(gains(-1, 3)).toEqual([1, 0, 0])
    expect(gains(1, 3)).toEqual([0, 0, 1])
    expect(gains(-0.5, 3)).toEqual([1, 0.5, 0.5])
  })
})
