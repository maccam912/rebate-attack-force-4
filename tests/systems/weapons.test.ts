import { describe, it, expect } from 'vitest'
import { tickFuses } from '../../src/systems/weapons'
import { explodeAt } from '../../src/systems/damage'
import type { Projectile, Frog } from '../../src/core/types'

const stubProjectile = (fuseRemaining: number | null): Projectile => ({
  id: 'p1', weapon: 'grenade',
  state: { t: 'Flying', fuseRemaining },
  rapierBodyHandle: 0,
})

const stubWorld = (frogs: Frog[], positions: Map<string, { x: number; y: number }>): any => ({
  turnState: { t: 'ResolvingPhysics', playerId: 'nobody', ticksRemaining: 100 },
  deathQueue: [],
  activeFrogDamaged: false,
  frogs: new Map(frogs.map(f => [f.id, f])),
  rapier: {
    getRigidBody: (handle: number) => ({
      translation: () => positions.get(frogs.find(f => f.rapierBodyHandle === handle)?.id ?? '') ?? { x: 0, y: 0 },
      applyImpulse: () => {},
    }),
  },
  visualEvents: [],
})

describe('tickFuses', () => {
  it('decrements fuseRemaining each tick', () => {
    const proj = stubProjectile(60)
    const exploded: string[] = []
    tickFuses([proj], (id) => exploded.push(id))
    expect((proj.state as any).fuseRemaining).toBe(59)
    expect(exploded).toEqual([])
  })

  it('triggers callback when fuseRemaining reaches 0', () => {
    const proj = stubProjectile(1)
    const exploded: string[] = []
    tickFuses([proj], (id) => exploded.push(id))
    expect(exploded).toContain('p1')
  })

  it('does not decrement null fuse (bazooka)', () => {
    const proj = stubProjectile(null)
    tickFuses([proj], () => {})
    expect((proj.state as any).fuseRemaining).toBeNull()
  })
})

describe('explodeAt', () => {
  it('applies damage proportional to distance', () => {
    const frogs: Frog[] = [
      { id: 'f1', playerId: 'p1', hp: 100, state: { t: 'Idle' }, weapon: null, rapierBodyHandle: 0, color: 0 },
      { id: 'f2', playerId: 'p2', hp: 100, state: { t: 'Idle' }, weapon: null, rapierBodyHandle: 1, color: 0 },
    ]
    const positions = new Map([['f1', { x: 0, y: 0 }], ['f2', { x: 200, y: 0 }]])
    const world = stubWorld(frogs, positions)
    explodeAt({ x: 0, y: 0 }, 150, 50, world)
    expect(frogs[0].hp).toBeLessThan(100)
    expect(frogs[1].hp).toBe(100)
  })

  it('kills frog and pushes to deathQueue', () => {
    const frog: Frog = { id: 'f1', playerId: 'p1', hp: 10, state: { t: 'Idle' }, weapon: null, rapierBodyHandle: 0, color: 0 }
    const positions = new Map([['f1', { x: 0, y: 0 }]])
    const world = stubWorld([frog], positions)
    explodeAt({ x: 0, y: 0 }, 150, 100, world)
    expect(frog.hp).toBeLessThanOrEqual(0)
    expect(world.deathQueue).toContain('f1')
  })

  it('sets activeFrogDamaged when active player frog takes damage', () => {
    const frog: Frog = { id: 'f1', playerId: 'p1', hp: 100, state: { t: 'Idle' }, weapon: null, rapierBodyHandle: 0, color: 0 }
    const positions = new Map([['f1', { x: 0, y: 0 }]])
    const world = stubWorld([frog], positions)
    world.turnState = { t: 'PlayerTurn', playerId: 'p1', ticksRemaining: 100, phase: { t: 'Moving' } }
    explodeAt({ x: 0, y: 0 }, 150, 30, world)
    expect(world.activeFrogDamaged).toBe(true)
  })
})
