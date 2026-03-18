import { describe, it, expect } from 'vitest'
import { tickFuses, explodeAt } from '../../src/systems/weapons'
import type { Projectile, Frog } from '../../src/core/types'

const stubProjectile = (fuseRemaining: number | null): Projectile => ({
  id: 'p1', weapon: 'grenade',
  state: { t: 'Flying', fuseRemaining },
  rapierBodyHandle: 0,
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
      { id: 'f2', playerId: 'p2', hp: 100, state: { t: 'Idle' }, weapon: null, rapierBodyHandle: 0, color: 0 },
    ]
    const frogPositions = new Map([['f1', { x: 0, y: 0 }], ['f2', { x: 200, y: 0 }]])
    explodeAt({ x: 0, y: 0 }, 150, 50, frogs, frogPositions, () => {})
    expect(frogs[0].hp).toBeLessThan(100)   // within radius, takes damage
    expect(frogs[1].hp).toBe(100)           // outside radius, no damage
  })

  it('kills frog when damage reduces hp to 0 or below', () => {
    const frog: Frog = { id: 'f1', playerId: 'p1', hp: 10, state: { t: 'Idle' }, weapon: null, rapierBodyHandle: 0, color: 0 }
    const positions = new Map([['f1', { x: 0, y: 0 }]])
    explodeAt({ x: 0, y: 0 }, 150, 100, [frog], positions, () => {})
    expect(frog.hp).toBeLessThanOrEqual(0)
  })
})
