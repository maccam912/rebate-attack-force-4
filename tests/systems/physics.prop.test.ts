import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { computeImpactDamage, IMPACT_THRESHOLD, IMPACT_DAMAGE_SCALE } from '../../src/systems/physics'

describe('impact damage — property tests', () => {
  it('zero damage at or below threshold', () => {
    fc.assert(fc.property(
      fc.double({ min: 0, max: IMPACT_THRESHOLD, noNaN: true }),
      (deltaV) => {
        expect(computeImpactDamage(deltaV)).toBe(0)
      },
    ))
  })

  it('positive damage above threshold, proportional to excess', () => {
    fc.assert(fc.property(
      fc.double({ min: IMPACT_THRESHOLD + 0.001, max: 10000, noNaN: true }),
      (deltaV) => {
        const dmg = computeImpactDamage(deltaV)
        expect(dmg).toBeGreaterThan(0)
        expect(dmg).toBeCloseTo((deltaV - IMPACT_THRESHOLD) * IMPACT_DAMAGE_SCALE, 5)
      },
    ))
  })

  it('damage is monotonically increasing with deltaV', () => {
    fc.assert(fc.property(
      fc.double({ min: 0, max: 5000, noNaN: true }),
      fc.double({ min: 0.01, max: 5000, noNaN: true }),
      (a, delta) => {
        const b = a + delta
        expect(computeImpactDamage(b)).toBeGreaterThanOrEqual(computeImpactDamage(a))
      },
    ))
  })

  it('damage is never negative', () => {
    fc.assert(fc.property(
      fc.double({ min: 0, max: 100000, noNaN: true }),
      (deltaV) => {
        expect(computeImpactDamage(deltaV)).toBeGreaterThanOrEqual(0)
      },
    ))
  })
})
