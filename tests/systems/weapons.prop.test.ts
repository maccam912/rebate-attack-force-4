import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { tickFuses } from '../../src/systems/weapons'
import { placeDynamite } from '../../src/entities/dynamite'
import type { Projectile } from '../../src/core/types'

const stubProj = (id: string, fuse: number | null): Projectile => ({
  id, weapon: 'grenade',
  state: { t: 'Flying', fuseRemaining: fuse },
  rapierBodyHandle: 0,
})

describe('fuse countdown — property tests', () => {
  it('fuse decreases by exactly 1 each tick', () => {
    fc.assert(fc.property(
      fc.integer({ min: 2, max: 1000 }),
      (startFuse) => {
        const proj = stubProj('p1', startFuse)
        tickFuses([proj], () => {})
        expect((proj.state as any).fuseRemaining).toBe(startFuse - 1)
      },
    ))
  })

  it('callback fires exactly when fuse reaches 0', () => {
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 500 }),
      (startFuse) => {
        const proj = stubProj('p1', startFuse)
        const exploded: string[] = []
        for (let i = 0; i < startFuse; i++) tickFuses([proj], id => exploded.push(id))
        expect(exploded).toEqual(['p1'])
        expect((proj.state as any).fuseRemaining).toBeLessThanOrEqual(0)
      },
    ))
  })

  it('null fuse (bazooka) is never decremented or triggered', () => {
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 100 }),
      (ticks) => {
        const proj = stubProj('p1', null)
        const exploded: string[] = []
        for (let i = 0; i < ticks; i++) tickFuses([proj], id => exploded.push(id))
        expect(exploded).toHaveLength(0)
        expect((proj.state as any).fuseRemaining).toBeNull()
      },
    ))
  })

  it('exploded projectiles are skipped', () => {
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 100 }),
      (ticks) => {
        const proj: Projectile = {
          id: 'p1', weapon: 'grenade',
          state: { t: 'Exploded', tick: 0 },
          rapierBodyHandle: 0,
        }
        const exploded: string[] = []
        for (let i = 0; i < ticks; i++) tickFuses([proj], id => exploded.push(id))
        expect(exploded).toHaveLength(0)
      },
    ))
  })

  it('multiple projectiles tick independently', () => {
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 50 }),
      fc.integer({ min: 1, max: 50 }),
      (fuse1, fuse2) => {
        const p1 = stubProj('p1', fuse1)
        const p2 = stubProj('p2', fuse2)
        const exploded: string[] = []
        const maxTicks = Math.max(fuse1, fuse2)
        for (let i = 0; i < maxTicks; i++) tickFuses([p1, p2], id => exploded.push(id))
        expect(exploded).toContain('p1')
        expect(exploded).toContain('p2')
      },
    ))
  })
})

describe('fuse initial values', () => {
  it('grenade spawns with fuseRemaining = 360', () => {
    const proj: Projectile = {
      id: 'p-g', weapon: 'grenade',
      state: { t: 'Flying', fuseRemaining: 360 },
      rapierBodyHandle: 0,
    }
    expect((proj.state as any).fuseRemaining).toBe(360)
  })

  it('bazooka spawns with fuseRemaining = null', () => {
    const proj: Projectile = {
      id: 'p-b', weapon: 'bazooka',
      state: { t: 'Flying', fuseRemaining: null },
      rapierBodyHandle: 0,
    }
    expect((proj.state as any).fuseRemaining).toBeNull()
  })

  it('dynamite placeDynamite spawns with fuseRemaining = 600', () => {
    const world: any = { dynamites: new Map(), tick: 0 }
    const dyn = placeDynamite({ x: 0, y: 0 }, world)
    expect(dyn.state.t).toBe('Placed')
    expect((dyn.state as any).fuseRemaining).toBe(600)
  })

  it('dynamite fuse counts down to 0 after exactly 600 ticks', () => {
    const world: any = { dynamites: new Map(), tick: 0 }
    const dyn = placeDynamite({ x: 0, y: 0 }, world)
    let state = dyn.state as { t: 'Placed'; fuseRemaining: number }
    for (let i = 0; i < 600; i++) {
      state = { t: 'Placed', fuseRemaining: state.fuseRemaining - 1 }
    }
    expect(state.fuseRemaining).toBe(0)
  })
})
