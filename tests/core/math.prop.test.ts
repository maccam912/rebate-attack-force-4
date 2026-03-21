import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { deterministicSin, deterministicCos, deterministicHypot } from '../../src/core/math'

describe('deterministic math — property tests', () => {
  it('sin² + cos² ≈ 1 for all angles in [0, 2π)', () => {
    fc.assert(fc.property(
      fc.double({ min: 0, max: Math.PI * 2 - 0.0001, noNaN: true }),
      (angle) => {
        const s = deterministicSin(angle)
        const c = deterministicCos(angle)
        expect(s * s + c * c).toBeCloseTo(1, 8)
      },
    ))
  })

  it('sin(0) ≈ 0 and cos(0) ≈ 1', () => {
    expect(deterministicSin(0)).toBeCloseTo(0, 10)
    expect(deterministicCos(0)).toBeCloseTo(1, 8)
  })

  it('sin and cos are bounded to [-1, 1]', () => {
    fc.assert(fc.property(
      fc.double({ min: 0, max: Math.PI * 2 - 0.0001, noNaN: true }),
      (angle) => {
        expect(deterministicSin(angle)).toBeGreaterThanOrEqual(-1 - 1e-9)
        expect(deterministicSin(angle)).toBeLessThanOrEqual(1 + 1e-9)
        expect(deterministicCos(angle)).toBeGreaterThanOrEqual(-1 - 1e-9)
        expect(deterministicCos(angle)).toBeLessThanOrEqual(1 + 1e-9)
      },
    ))
  })

  it('deterministicHypot matches sqrt(dx²+dy²)', () => {
    fc.assert(fc.property(
      fc.double({ min: -10000, max: 10000, noNaN: true }),
      fc.double({ min: -10000, max: 10000, noNaN: true }),
      (dx, dy) => {
        expect(deterministicHypot(dx, dy)).toBe(Math.sqrt(dx * dx + dy * dy))
      },
    ))
  })

  it('deterministicHypot is always non-negative', () => {
    fc.assert(fc.property(
      fc.double({ min: -10000, max: 10000, noNaN: true }),
      fc.double({ min: -10000, max: 10000, noNaN: true }),
      (dx, dy) => {
        expect(deterministicHypot(dx, dy)).toBeGreaterThanOrEqual(0)
      },
    ))
  })

  it('deterministicHypot(0, 0) = 0', () => {
    expect(deterministicHypot(0, 0)).toBe(0)
  })

  it('deterministicSin is identical across repeated calls (deterministic)', () => {
    fc.assert(fc.property(
      fc.double({ min: 0, max: Math.PI * 2 - 0.0001, noNaN: true }),
      (angle) => {
        expect(deterministicSin(angle)).toBe(deterministicSin(angle))
        expect(deterministicCos(angle)).toBe(deterministicCos(angle))
      },
    ))
  })
})
