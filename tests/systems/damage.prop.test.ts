import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { explodeAt } from '../../src/systems/damage'
import type { Frog } from '../../src/core/types'

const stubFrog = (id: string, hp = 100): Frog => ({
  id, playerId: id, hp, state: { t: 'Idle' },
  weapon: null, rapierBodyHandle: 0, color: 0,
})

function mockWorld(frogs: Frog[], positions: Map<string, { x: number; y: number }>) {
  return {
    frogs: new Map(frogs.map(f => [f.id, f])),
    rapier: {
      getRigidBody: (handle: number) => {
        const frog = frogs.find(f => f.rapierBodyHandle === handle)
        const pos = positions.get(frog?.id ?? '') ?? { x: 0, y: 0 }
        return {
          translation: () => pos,
          applyImpulse: () => {},
        }
      },
    },
    turnState: { t: 'ResolvingPhysics' as const, teamId: 'nobody', ticksRemaining: 100 },
    deathQueue: [] as string[],
    activeFrogDamaged: false,
    visualEvents: [] as any[],
  }
}

describe('explosion damage — property tests', () => {
  it('frogs outside radius take zero damage', () => {
    fc.assert(fc.property(
      fc.double({ min: 10, max: 500, noNaN: true }),
      fc.double({ min: 1, max: 100, noNaN: true }),
      fc.double({ min: 0.01, max: 1000, noNaN: true }),
      (radius, maxDamage, extra) => {
        const dist = radius + extra
        const frog = stubFrog('f1')
        frog.rapierBodyHandle = 0
        const world = mockWorld([frog], new Map([['f1', { x: dist, y: 0 }]]))
        explodeAt({ x: 0, y: 0 }, radius, maxDamage, world as any)
        expect(frog.hp).toBe(100)
      },
    ))
  })

  it('damage at center equals maxDamage (distance=0)', () => {
    fc.assert(fc.property(
      fc.double({ min: 10, max: 500, noNaN: true }),
      fc.double({ min: 1, max: 100, noNaN: true }),
      (radius, maxDamage) => {
        const frog = stubFrog('f1')
        frog.rapierBodyHandle = 0
        const world = mockWorld([frog], new Map([['f1', { x: 0, y: 0 }]]))
        explodeAt({ x: 0, y: 0 }, radius, maxDamage, world as any)
        expect(frog.hp).toBeCloseTo(100 - maxDamage, 5)
      },
    ))
  })

  it('damage decreases linearly with distance', () => {
    fc.assert(fc.property(
      fc.double({ min: 50, max: 500, noNaN: true }),
      fc.double({ min: 1, max: 100, noNaN: true }),
      fc.double({ min: 0.01, max: 0.99, noNaN: true }),
      fc.double({ min: 0.01, max: 0.99, noNaN: true }),
      (radius, maxDamage, frac1, frac2) => {
        const d1 = radius * Math.min(frac1, frac2)
        const d2 = radius * Math.max(frac1, frac2)
        if (Math.abs(d1 - d2) < 0.01) return

        const f1 = stubFrog('f1'); f1.rapierBodyHandle = 0
        const f2 = stubFrog('f2'); f2.rapierBodyHandle = 1

        const w = mockWorld([f1, f2], new Map([['f1', { x: d1, y: 0 }], ['f2', { x: d2, y: 0 }]]))
        explodeAt({ x: 0, y: 0 }, radius, maxDamage, w as any)

        expect(f1.hp).toBeLessThanOrEqual(f2.hp + 0.001)
      },
    ))
  })

  it('dead frogs take no damage', () => {
    fc.assert(fc.property(
      fc.double({ min: 10, max: 500, noNaN: true }),
      fc.double({ min: 1, max: 100, noNaN: true }),
      (radius, maxDamage) => {
        const frog = stubFrog('f1')
        frog.state = { t: 'Dead' }
        frog.hp = 0
        frog.rapierBodyHandle = 0
        const world = mockWorld([frog], new Map([['f1', { x: 0, y: 0 }]]))
        explodeAt({ x: 0, y: 0 }, radius, maxDamage, world as any)
        expect(frog.hp).toBe(0)
      },
    ))
  })

  it('frog killed by explosion ends up in deathQueue', () => {
    fc.assert(fc.property(
      fc.double({ min: 10, max: 500, noNaN: true }),
      fc.integer({ min: 1, max: 10 }),
      (radius, startHp) => {
        const frog = stubFrog('f1', startHp)
        frog.rapierBodyHandle = 0
        const world = mockWorld([frog], new Map([['f1', { x: 0, y: 0 }]]))
        explodeAt({ x: 0, y: 0 }, radius, startHp + 10, world as any)
        expect(frog.hp).toBeLessThanOrEqual(0)
        expect(frog.state.t).toBe('Dead')
        expect(world.deathQueue).toContain('f1')
      },
    ))
  })

  it('surviving frog transitions to Flight(hurt=true)', () => {
    fc.assert(fc.property(
      fc.double({ min: 10, max: 500, noNaN: true }),
      (radius) => {
        const frog = stubFrog('f1', 100)
        frog.rapierBodyHandle = 0
        const world = mockWorld([frog], new Map([['f1', { x: 0, y: 0 }]]))
        explodeAt({ x: 0, y: 0 }, radius, 10, world as any)
        expect(frog.state).toEqual({ t: 'Flight', hurt: true })
      },
    ))
  })
})
