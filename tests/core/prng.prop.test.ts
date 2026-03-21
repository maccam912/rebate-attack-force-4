import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { makePrng, randInt, pick } from '../../src/core/prng'

describe('prng — property tests', () => {
  it('same seed always produces identical sequences of any length', () => {
    fc.assert(fc.property(
      fc.nat(),
      fc.integer({ min: 1, max: 200 }),
      (seed, len) => {
        const a = makePrng(seed), b = makePrng(seed)
        for (let i = 0; i < len; i++) expect(a()).toBe(b())
      },
    ), { numRuns: 4000 })
  })

  it('output always in [0, 1)', () => {
    fc.assert(fc.property(fc.nat(), fc.integer({ min: 1, max: 500 }), (seed, len) => {
      const rng = makePrng(seed)
      for (let i = 0; i < len; i++) {
        const v = rng()
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThan(1)
      }
    }), { numRuns: 4000 })
  })

  it('getState/setState faithfully checkpoints the sequence', () => {
    fc.assert(fc.property(fc.nat(), fc.integer({ min: 1, max: 50 }), (seed, skip) => {
      const rng = makePrng(seed)
      for (let i = 0; i < skip; i++) rng()
      const checkpoint = rng.getState()
      const expected = [rng(), rng(), rng()]
      rng.setState(checkpoint)
      expect([rng(), rng(), rng()]).toEqual(expected)
    }))
  })

  it('randInt always returns integers in [min, max)', () => {
    fc.assert(fc.property(
      fc.nat(),
      fc.integer({ min: -100, max: 100 }),
      fc.integer({ min: 1, max: 200 }),
      (seed, min, span) => {
        const max = min + span
        const rng = makePrng(seed)
        for (let i = 0; i < 50; i++) {
          const v = randInt(rng, min, max)
          expect(Number.isInteger(v)).toBe(true)
          expect(v).toBeGreaterThanOrEqual(min)
          expect(v).toBeLessThan(max)
        }
      },
    ), { numRuns: 4000 })
  })

  it('pick always returns an element from the array', () => {
    fc.assert(fc.property(
      fc.nat(),
      fc.array(fc.string(), { minLength: 1, maxLength: 20 }),
      (seed, arr) => {
        const rng = makePrng(seed)
        for (let i = 0; i < 20; i++) expect(arr).toContain(pick(rng, arr))
      },
    ))
  })

  it('randInt(rng, n, n) always returns n (empty range edge case)', () => {
    fc.assert(fc.property(
      fc.nat(),
      fc.integer({ min: -1000, max: 1000 }),
      (seed, n) => {
        const rng = makePrng(seed)
        expect(randInt(rng, n, n)).toBe(n)
      },
    ))
  })

  it('randInt never returns a value equal to max (exclusive upper bound)', () => {
    fc.assert(fc.property(
      fc.nat(),
      fc.integer({ min: -100, max: 100 }),
      fc.integer({ min: 1, max: 200 }),
      (seed, min, span) => {
        const max = min + span
        const rng = makePrng(seed)
        for (let i = 0; i < 100; i++) {
          expect(randInt(rng, min, max)).toBeLessThan(max)
        }
      },
    ), { numRuns: 2000 })
  })
})
