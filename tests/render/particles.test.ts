import { describe, it, expect } from 'vitest'
import { createParticlePool, emit, updateParticles } from '../../src/render/particles'

describe('particle pool', () => {
  it('starts with zero active particles', () => {
    const pool = createParticlePool()
    expect(pool.count).toBe(0)
  })

  it('adds a particle on emit', () => {
    const pool = createParticlePool()
    emit(pool, { x: 0, y: 0 })
    expect(pool.count).toBe(1)
  })

  it('removes particle after life expires', () => {
    const pool = createParticlePool()
    emit(pool, { x: 0, y: 0, life: 2 })
    updateParticles(pool)
    updateParticles(pool)
    expect(pool.count).toBe(0)
  })

  it('moves particle by velocity each update', () => {
    const pool = createParticlePool()
    emit(pool, { x: 0, y: 0, vx: 5, vy: 3, life: 10 })
    updateParticles(pool)
    const p = pool.particles[0]
    expect(p.x).toBeCloseTo(5)
    expect(p.y).toBeCloseTo(3)
  })

  it('applies gravity to vy each update', () => {
    const pool = createParticlePool()
    emit(pool, { x: 0, y: 0, vy: 0, gravity: 1, life: 10 })
    updateParticles(pool)
    expect(pool.particles[0].vy).toBeCloseTo(1)
  })
})
