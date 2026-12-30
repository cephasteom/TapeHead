import { describe, expect, it } from 'vitest'
import { createLoopRegion } from './loop-region.ts'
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
  it('sets a loop whole, engaged', () => {
    const loop = createLoopRegion()
    loop.markStart(1)
    loop.set({ start: 2, end: 4 })
    expect(loop.isMarking()).toBe(false)
    expect(loop.get()).toEqual({ start: 2, end: 4 })
    expect(loop.isOutside(5)).toBe(true)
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
  it('winds at twice the speed on a first press and four times on a second', () => {
    const spool = createSpool()
    const motor = createMotor(spool)
    motor.setWind(1)
    motor.tick(100, 0.1)
    expect(spool.getTravel()).toBeCloseTo(0.1 * Math.PI * 2)
    motor.setWind(2)
    motor.tick(200, 0.1)
    expect(spool.getTravel()).toBeCloseTo(0.1 * Math.PI * 6)
  })
  it('fast forwards with the speed and rewinds against it', () => {
    const spool = createSpool()
    const motor = createMotor(spool)
    motor.setSpeed(-1)
    motor.setWind(1)
    motor.tick(100, 0.1)
    expect(spool.getTravel()).toBeCloseTo(-0.1 * Math.PI * 2)
    motor.setWind(-2)
    motor.tick(200, 0.1)
    expect(spool.getTravel()).toBeCloseTo(-0.1 * Math.PI * 2 + 0.1 * Math.PI * 4)
  })
})
