import { describe, it, expect } from 'vitest'
import { makePrng } from '../../src/core/prng'

describe('makePrng', () => {
  it('same seed produces same sequence', () => {
    const a = makePrng(42)
    const b = makePrng(42)
    expect(a()).toBe(b())
    expect(a()).toBe(b())
    expect(a()).toBe(b())
  })

  it('different seeds produce different sequences', () => {
    const a = makePrng(1)
    const b = makePrng(2)
    expect(a()).not.toBe(b())
  })

  it('returns values in [0, 1)', () => {
    const rng = makePrng(99)
    for (let i = 0; i < 1000; i++) {
      const v = rng()
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThan(1)
    }
  })

  it('randInt returns integers in [min, max)', () => {
    const rng = makePrng(7)
    const ints = Array.from({ length: 200 }, () => randIntFrom(rng, 0, 5))
    expect(ints.every(n => n >= 0 && n < 5 && Number.isInteger(n))).toBe(true)
  })

  it('pick selects from array using seeded randomness', () => {
    const rng = makePrng(13)
    const arr = ['a', 'b', 'c']
    const picks = Array.from({ length: 30 }, () => pickFrom(rng, arr))
    expect(picks.every(p => arr.includes(p))).toBe(true)
  })
})

function randIntFrom(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min))
}
function pickFrom<T>(rng: () => number, arr: T[]): T {
  return arr[Math.floor(rng() * arr.length)]
}
