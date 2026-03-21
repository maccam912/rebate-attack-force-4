import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { processCollisionEvents } from '../../src/systems/collisions'
import type { Frog, Crate, Projectile } from '../../src/core/types'

const stubFrog = (handle: number, id: string, dead = false): Frog => ({
  id, playerId: id, hp: dead ? 0 : 100,
  state: dead ? { t: 'Dead' } : { t: 'Idle' },
  weapon: null, rapierBodyHandle: handle, color: 0,
})

const stubCrate = (handle: number, id: string): Crate => ({
  id, state: { t: 'Landed' }, rapierBodyHandle: handle,
})

const stubProjectile = (handle: number, id: string, fuse: number | null = null): Projectile => ({
  id, weapon: 'bazooka',
  state: { t: 'Flying', fuseRemaining: fuse },
  rapierBodyHandle: handle,
})

type Phase = 'Moving' | 'WeaponSelected' | 'Fired' | 'Retreat' | 'other'

describe('collision filtering — property tests', () => {
  it('only started events trigger actions (ended events are ignored)', () => {
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 100 }),
      (eventCount) => {
        const frog = stubFrog(1, 'f1')
        const crate = stubCrate(2, 'c1')
        const events = Array.from({ length: eventCount }, () => ({
          handle1: 1, handle2: 2, started: false,
        }))
        const collected: string[] = []
        processCollisionEvents(events, [frog], [crate], [], [], {
          activeFrogId: 'f1', onCrateCollect: id => collected.push(id),
          onProjectileExplode: () => {}, turnPhase: 'Moving',
        })
        expect(collected).toHaveLength(0)
      },
    ))
  })

  it('dead frogs never collect crates regardless of phase', () => {
    fc.assert(fc.property(
      fc.constantFrom<Phase>('Moving', 'WeaponSelected', 'Fired', 'Retreat', 'other'),
      (phase) => {
        const frog = stubFrog(1, 'f1', true)
        const crate = stubCrate(2, 'c1')
        const events = [{ handle1: 1, handle2: 2, started: true }]
        const collected: string[] = []
        processCollisionEvents(events, [frog], [crate], [], [], {
          activeFrogId: 'f1', onCrateCollect: id => collected.push(id),
          onProjectileExplode: () => {}, turnPhase: phase,
        })
        expect(collected).toHaveLength(0)
      },
    ))
  })

  it('crates only collected during Moving or WeaponSelected phases', () => {
    fc.assert(fc.property(
      fc.constantFrom<Phase>('Fired', 'Retreat', 'other'),
      (phase) => {
        const frog = stubFrog(1, 'f1')
        const crate = stubCrate(2, 'c1')
        const events = [{ handle1: 1, handle2: 2, started: true }]
        const collected: string[] = []
        processCollisionEvents(events, [frog], [crate], [], [], {
          activeFrogId: 'f1', onCrateCollect: id => collected.push(id),
          onProjectileExplode: () => {}, turnPhase: phase,
        })
        expect(collected).toHaveLength(0)
      },
    ))
  })

  it('crates are collected during Moving and WeaponSelected phases', () => {
    fc.assert(fc.property(
      fc.constantFrom<Phase>('Moving', 'WeaponSelected'),
      (phase) => {
        const frog = stubFrog(1, 'f1')
        const crate = stubCrate(2, 'c1')
        const events = [{ handle1: 1, handle2: 2, started: true }]
        const collected: string[] = []
        processCollisionEvents(events, [frog], [crate], [], [], {
          activeFrogId: 'f1', onCrateCollect: id => collected.push(id),
          onProjectileExplode: () => {}, turnPhase: phase,
        })
        expect(collected).toContain('c1')
      },
    ))
  })

  it('only active frog can collect crates', () => {
    fc.assert(fc.property(
      fc.integer({ min: 2, max: 10 }),
      (frogCount) => {
        const frogs = Array.from({ length: frogCount }, (_, i) => stubFrog(i + 1, `f${i}`))
        const crate = stubCrate(100, 'c1')
        const events = [{ handle1: 1, handle2: 100, started: true }]
        const collected: string[] = []
        processCollisionEvents(events, frogs, [crate], [], [], {
          activeFrogId: 'f1', onCrateCollect: id => collected.push(id),
          onProjectileExplode: () => {}, turnPhase: 'Moving',
        })
        expect(collected).toHaveLength(0)
      },
    ))
  })

  it('armed grenades (fuse > 0) do not explode on contact', () => {
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 360 }),
      (fuse) => {
        const proj: Projectile = {
          id: 'p1', weapon: 'grenade',
          state: { t: 'Flying', fuseRemaining: fuse },
          rapierBodyHandle: 3,
        }
        const events = [{ handle1: 3, handle2: 999, started: true }]
        const exploded: string[] = []
        processCollisionEvents(events, [], [], [proj], [], {
          activeFrogId: null, onCrateCollect: () => {},
          onProjectileExplode: id => exploded.push(id), turnPhase: 'Moving',
        })
        expect(exploded).toHaveLength(0)
      },
    ))
  })

  it('bazooka (null fuse) explodes on any contact', () => {
    const proj = stubProjectile(3, 'p1', null)
    const events = [{ handle1: 3, handle2: 999, started: true }]
    const exploded: string[] = []
    processCollisionEvents(events, [], [], [proj], [], {
      activeFrogId: null, onCrateCollect: () => {},
      onProjectileExplode: id => exploded.push(id), turnPhase: 'Moving',
    })
    expect(exploded).toContain('p1')
  })

  it('projectile-projectile collisions are ignored', () => {
    const p1 = stubProjectile(1, 'p1', null)
    const p2 = stubProjectile(2, 'p2', null)
    const events = [{ handle1: 1, handle2: 2, started: true }]
    const exploded: string[] = []
    processCollisionEvents(events, [], [], [p1, p2], [], {
      activeFrogId: null, onCrateCollect: () => {},
      onProjectileExplode: id => exploded.push(id), turnPhase: 'Moving',
    })
    expect(exploded).toHaveLength(0)
  })
})
