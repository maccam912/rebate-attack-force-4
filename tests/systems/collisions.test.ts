import { describe, it, expect } from 'vitest'
import { processCollisionEvents } from '../../src/systems/collisions'
import type { Frog, Crate, Projectile } from '../../src/core/types'

type CollisionEvent = { handle1: number; handle2: number; started: boolean }

const stubFrog = (handle: number, playerId = 'p1'): Frog => ({
  id: `f-${handle}`, playerId, hp: 100, state: { t: 'Idle' },
  weapon: null, rapierBodyHandle: handle, color: 0,
})

const stubCrate = (handle: number): Crate => ({
  id: `c-${handle}`, state: { t: 'Landed' }, rapierBodyHandle: handle,
})

const stubProjectile = (handle: number): Projectile => ({
  id: `pr-${handle}`, weapon: 'bazooka',
  state: { t: 'Flying', fuseRemaining: null },
  rapierBodyHandle: handle,
})

describe('processCollisionEvents', () => {
  it('crate + active frog during PlayerTurn/Moving -> calls onCrateCollect', () => {
    const frog = stubFrog(1)
    const crate = stubCrate(2)
    const events: CollisionEvent[] = [{ handle1: 1, handle2: 2, started: true }]
    const collected: string[] = []
    processCollisionEvents(events, [frog], [crate], [], [], {
      activeFrogId: 'f-1',
      onCrateCollect: (crateId) => collected.push(crateId),
      onProjectileExplode: () => {},
      turnPhase: 'Moving',
    })
    expect(collected).toContain('c-2')
  })

  it('crate + non-active frog -> does NOT collect', () => {
    const frog = stubFrog(1)
    const crate = stubCrate(2)
    const events: CollisionEvent[] = [{ handle1: 1, handle2: 2, started: true }]
    const collected: string[] = []
    processCollisionEvents(events, [frog], [crate], [], [], {
      activeFrogId: 'f-99',  // different frog is active
      onCrateCollect: (id) => collected.push(id),
      onProjectileExplode: () => {},
      turnPhase: 'Moving',
    })
    expect(collected).toHaveLength(0)
  })

  it('crate + active frog during Retreat phase -> does NOT collect', () => {
    const frog = stubFrog(1)
    const crate = stubCrate(2)
    const events: CollisionEvent[] = [{ handle1: 1, handle2: 2, started: true }]
    const collected: string[] = []
    processCollisionEvents(events, [frog], [crate], [], [], {
      activeFrogId: 'f-1',
      onCrateCollect: (id) => collected.push(id),
      onProjectileExplode: () => {},
      turnPhase: 'Retreat',
    })
    expect(collected).toHaveLength(0)
  })

  it('armed projectile + terrain -> calls onProjectileExplode', () => {
    const proj = stubProjectile(3)
    const events: CollisionEvent[] = [{ handle1: 3, handle2: 999, started: true }]
    const exploded: string[] = []
    processCollisionEvents(events, [], [], [proj], [], {
      activeFrogId: null,
      onCrateCollect: () => {},
      onProjectileExplode: (id) => exploded.push(id),
      turnPhase: 'Moving',
    })
    expect(exploded).toContain('pr-3')
  })

  it('unarmed grenade + terrain -> does NOT explode', () => {
    const proj: Projectile = {
      id: 'gr-1', weapon: 'grenade',
      state: { t: 'Flying', fuseRemaining: 100 },  // still armed
      rapierBodyHandle: 3,
    }
    const events: CollisionEvent[] = [{ handle1: 3, handle2: 999, started: true }]
    const exploded: string[] = []
    processCollisionEvents(events, [], [], [proj], [], {
      activeFrogId: null,
      onCrateCollect: () => {},
      onProjectileExplode: (id) => exploded.push(id),
      turnPhase: 'Moving',
    })
    expect(exploded).toHaveLength(0)
  })

  it('skips events involving dead frogs', () => {
    const frog = stubFrog(1)
    frog.state = { t: 'Dead' }
    const crate = stubCrate(2)
    const events: CollisionEvent[] = [{ handle1: 1, handle2: 2, started: true }]
    const collected: string[] = []
    processCollisionEvents(events, [frog], [crate], [], [], {
      activeFrogId: 'f-1',
      onCrateCollect: (id) => collected.push(id),
      onProjectileExplode: () => {},
      turnPhase: 'Moving',
    })
    expect(collected).toHaveLength(0)
  })
})
