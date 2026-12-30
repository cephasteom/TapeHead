import { describe, expect, it } from 'vitest'
import { unreferenced } from './preset-storage.ts'

const preset = (...hashes: string[]) => ({
  files: hashes.map((hash) => ({ slot: 'audio' as const, name: `${hash}.wav`, hash, volume: '1' })),
})

describe('unreferenced', () => {
  it('keeps files any state still refers to', () => {
    expect(unreferenced(['a', 'b', 'c'], [preset('a'), preset('a', 'c')])).toEqual(['b'])
  })
  it('keeps files a master state refers to through its reels', () => {
    expect(unreferenced(['a', 'b', 'c'], [{ decks: [preset('a'), preset('c')] }])).toEqual(['b'])
  })
  it('gives every file once no states are left', () => {
    expect(unreferenced(['a', 'b'], [])).toEqual(['a', 'b'])
  })
})
