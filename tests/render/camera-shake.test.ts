import { describe, it, expect } from 'vitest'
import { createCameraShake, addTrauma, updateShake } from '../../src/render/camera-shake'

describe('createCameraShake', () => {
  it('starts with zero trauma', () => {
    const shake = createCameraShake()
    expect(shake.trauma).toBe(0)
  })
})

describe('addTrauma', () => {
  it('increases trauma', () => {
    const shake = createCameraShake()
    addTrauma(shake, 0.5)
    expect(shake.trauma).toBe(0.5)
  })

  it('clamps trauma to 1', () => {
    const shake = createCameraShake()
    addTrauma(shake, 0.8)
    addTrauma(shake, 0.8)
    expect(shake.trauma).toBe(1)
  })
})

describe('updateShake', () => {
  it('returns zero offset when trauma is 0', () => {
    const shake = createCameraShake()
    const offset = updateShake(shake)
    expect(offset.x).toBe(0)
    expect(offset.y).toBe(0)
  })

  it('returns non-zero offset when trauma > 0', () => {
    const shake = createCameraShake()
    addTrauma(shake, 1.0)
    const offset = updateShake(shake)
    expect(offset.x !== 0 || offset.y !== 0).toBe(true)
  })

  it('decays trauma each update', () => {
    const shake = createCameraShake()
    addTrauma(shake, 1.0)
    updateShake(shake)
    expect(shake.trauma).toBeLessThan(1.0)
  })

  it('trauma reaches zero after enough updates', () => {
    const shake = createCameraShake()
    addTrauma(shake, 0.5)
    for (let i = 0; i < 200; i++) updateShake(shake)
    expect(shake.trauma).toBe(0)
  })
})
