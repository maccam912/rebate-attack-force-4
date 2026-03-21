import { describe, it, expect } from 'vitest'
import { computeImpactDamage, IMPACT_THRESHOLD, IMPACT_DAMAGE_SCALE } from '../../src/systems/physics'

describe('computeImpactDamage', () => {
  it('returns 0 when deltaV is below threshold', () => {
    expect(computeImpactDamage(200)).toBe(0)
    expect(computeImpactDamage(IMPACT_THRESHOLD)).toBe(0)
  })

  it('returns scaled damage above threshold', () => {
    const damage = computeImpactDamage(500)
    expect(damage).toBeCloseTo((500 - IMPACT_THRESHOLD) * IMPACT_DAMAGE_SCALE)
  })

  it('returns higher damage for faster impacts', () => {
    expect(computeImpactDamage(1000)).toBeGreaterThan(computeImpactDamage(500))
  })
})
