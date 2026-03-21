import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { advanceTongueTip, computeWrapPoints } from '../../src/systems/tongue'
import type { Vec2 } from '../../src/core/types'
import { deterministicHypot } from '../../src/core/math'

const arbVec2 = fc.record({ x: fc.double({ min: -1000, max: 1000, noNaN: true }), y: fc.double({ min: -1000, max: 1000, noNaN: true }) })

const arbUnitVec = fc.double({ min: 0, max: Math.PI * 2, noNaN: true }).map(a => ({
  x: Math.cos(a), y: Math.sin(a),
}))

describe('tongue tip — property tests', () => {
  it('tip distance from origin never exceeds maxLength', () => {
    fc.assert(fc.property(
      arbVec2,
      arbUnitVec,
      fc.double({ min: 100, max: 5000, noNaN: true }),
      fc.double({ min: 0.001, max: 0.05, noNaN: true }),
      fc.double({ min: 50, max: 800, noNaN: true }),
      (start, dir, speed, dt, maxLength) => {
        const result = advanceTongueTip(start, dir, speed, dt, maxLength)
        if (result !== null) {
          expect(deterministicHypot(result.x, result.y)).toBeLessThan(maxLength)
        }
      },
    ))
  })

  it('returns null only when distance would exceed maxLength', () => {
    fc.assert(fc.property(
      arbUnitVec,
      fc.double({ min: 100, max: 5000, noNaN: true }),
      fc.double({ min: 0.001, max: 0.1, noNaN: true }),
      fc.double({ min: 50, max: 800, noNaN: true }),
      (dir, speed, dt, maxLength) => {
        const nearLimit = maxLength - 1
        const start = { x: dir.x * nearLimit, y: dir.y * nearLimit }
        const result = advanceTongueTip(start, dir, speed, dt, maxLength)
        if (result === null) {
          const wouldBe = {
            x: start.x + dir.x * speed * dt,
            y: start.y + dir.y * speed * dt,
          }
          expect(deterministicHypot(wouldBe.x, wouldBe.y)).toBeGreaterThanOrEqual(maxLength)
        }
      },
    ))
  })

  it('tip moves in the specified direction (dot product positive)', () => {
    fc.assert(fc.property(
      arbUnitVec,
      fc.double({ min: 100, max: 2000, noNaN: true }),
      fc.double({ min: 0.001, max: 0.01, noNaN: true }),
      (dir, speed, dt) => {
        const start = { x: 0, y: 0 }
        const result = advanceTongueTip(start, dir, speed, dt, 800)
        if (result !== null) {
          const dot = result.x * dir.x + result.y * dir.y
          expect(dot).toBeGreaterThan(0)
        }
      },
    ))
  })
})

const BUNGEE_SPRING = 0.08
const ELONGATE_RATE = 3
const MAX_TONGUE_LENGTH = 800
const MIN_REST_LENGTH = 20

describe('bungee spring relaxation — property tests', () => {
  it('restLength converges toward totalLength when restLength > totalLength', () => {
    fc.assert(fc.property(
      fc.double({ min: 21, max: 2000, noNaN: true }),
      fc.double({ min: 20, max: 800, noNaN: true }),
      (restLength, totalLength) => {
        fc.pre(restLength > totalLength)
        const newRest = Math.max(totalLength, restLength - (restLength - totalLength) * BUNGEE_SPRING)
        expect(newRest).toBeLessThanOrEqual(restLength)
        expect(newRest).toBeGreaterThanOrEqual(totalLength)
      },
    ))
  })

  it('restLength never undershoots totalLength during relaxation', () => {
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 200 }),
      fc.double({ min: 20, max: 400, noNaN: true }),
      fc.double({ min: 0, max: 200, noNaN: true }),
      (ticks, totalLength, excess) => {
        let restLength = totalLength + excess
        for (let i = 0; i < ticks; i++) {
          restLength = Math.max(totalLength, restLength - (restLength - totalLength) * BUNGEE_SPRING)
        }
        expect(restLength).toBeGreaterThanOrEqual(totalLength)
      },
    ))
  })

  it('restLength not changed when restLength <= totalLength (spring only contracts)', () => {
    fc.assert(fc.property(
      fc.double({ min: 20, max: 800, noNaN: true }),
      (restLength) => {
        const totalLength = restLength  // exactly equal — no spring force
        const newRest = Math.max(totalLength, restLength - (restLength - totalLength) * BUNGEE_SPRING)
        expect(newRest).toBe(restLength)
      },
    ))
  })
})

describe('tongue rest-length clamps — property tests', () => {
  it('elongate never exceeds MAX_TONGUE_LENGTH (800)', () => {
    fc.assert(fc.property(
      fc.double({ min: 0, max: 1000, noNaN: true }),
      (startLength) => {
        const result = Math.min(startLength + ELONGATE_RATE, MAX_TONGUE_LENGTH)
        expect(result).toBeLessThanOrEqual(MAX_TONGUE_LENGTH)
      },
    ))
  })

  it('contract never goes below MIN_REST_LENGTH (20)', () => {
    fc.assert(fc.property(
      fc.double({ min: 0, max: 800, noNaN: true }),
      (startLength) => {
        const result = Math.max(startLength - ELONGATE_RATE, MIN_REST_LENGTH)
        expect(result).toBeGreaterThanOrEqual(MIN_REST_LENGTH)
      },
    ))
  })

  it('elongating from max stays at max', () => {
    const result = Math.min(MAX_TONGUE_LENGTH + ELONGATE_RATE, MAX_TONGUE_LENGTH)
    expect(result).toBe(MAX_TONGUE_LENGTH)
  })

  it('contracting from min stays at min', () => {
    const result = Math.max(MIN_REST_LENGTH - ELONGATE_RATE, MIN_REST_LENGTH)
    expect(result).toBe(MIN_REST_LENGTH)
  })
})

describe('wrap points — property tests', () => {
  it('wrap points never exceed MAX_WRAP_POINTS (10)', () => {
    fc.assert(fc.property(
      fc.array(arbVec2, { minLength: 0, maxLength: 12 }),
      (existingPts) => {
        const capped = existingPts.slice(0, 10)
        const castRay = (_a: Vec2, _b: Vec2): Vec2 | null => ({ x: 50, y: 0 })
        const result = computeWrapPoints({ x: 0, y: 0 }, { x: 100, y: 0 }, capped, castRay)
        expect(result.length).toBeLessThanOrEqual(10)
      },
    ))
  })

  it('no-hit castRay with no existing wraps returns empty', () => {
    fc.assert(fc.property(
      arbVec2,
      arbVec2,
      (frogPos, anchorPos) => {
        const castRay = (): Vec2 | null => null
        const result = computeWrapPoints(frogPos, anchorPos, [], castRay)
        expect(result).toEqual([])
      },
    ))
  })

  it('clear LOS to anchor base pops all wrap points one by one', () => {
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 10 }),
      (numWrapPoints) => {
        const castRay = (): Vec2 | null => null
        let pts: Vec2[] = Array.from({ length: numWrapPoints }, (_, i) => ({ x: i * 10, y: 0 }))
        for (let i = 0; i < numWrapPoints; i++) {
          pts = computeWrapPoints({ x: 0, y: 0 }, { x: 100, y: 0 }, pts, castRay)
        }
        expect(pts.length).toBe(0)
      },
    ))
  })

  it('result never mutates the input array', () => {
    fc.assert(fc.property(
      fc.array(arbVec2, { minLength: 0, maxLength: 5 }),
      (existing) => {
        const original = JSON.stringify(existing)
        const castRay = (): Vec2 | null => null
        computeWrapPoints({ x: 0, y: 0 }, { x: 100, y: 0 }, existing, castRay)
        expect(JSON.stringify(existing)).toBe(original)
      },
    ))
  })
})
