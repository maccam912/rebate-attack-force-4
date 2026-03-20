import { describe, it, expect } from 'vitest'
import { advanceTongueTip, computeWrapPoints } from '../../src/systems/tongue'
import type { Vec2 } from '../../src/core/types'

describe('advanceTongueTip', () => {
  it('moves tip along direction by speed * dt', () => {
    const next = advanceTongueTip({x:0,y:0}, {x:1,y:0}, 800, 1/120)
    expect(next?.x).toBeCloseTo(800/120, 3)
    expect(next?.y).toBe(0)
  })

  it('returns null when distance from origin exceeds maxLength', () => {
    const result = advanceTongueTip({x:595,y:0}, {x:1,y:0}, 800, 1/120, 600)
    expect(result).toBeNull()
  })
})

describe('computeWrapPoints', () => {
  it('returns existing points unchanged when LOS is clear', () => {
    const castRay = (_a: Vec2, _b: Vec2): Vec2 | null => null
    const result = computeWrapPoints({x:0,y:0}, {x:100,y:0}, [], castRay)
    expect(result).toEqual([])
  })

  it('adds wrap point when LOS to anchor is blocked', () => {
    const castRay = (_a: Vec2, _b: Vec2): Vec2 | null => ({x:50,y:0})
    const result = computeWrapPoints({x:0,y:0}, {x:100,y:0}, [], castRay)
    expect(result).toEqual([{x:50,y:0}])
  })

  it('pops top wrap point when second-from-top has clear LOS', () => {
    const castRay = (_a: Vec2, _b: Vec2): Vec2 | null => null
    const existing = [{x:30,y:0}, {x:60,y:0}]
    const result = computeWrapPoints({x:0,y:0}, {x:100,y:0}, existing, castRay)
    expect(result.length).toBeLessThan(existing.length)
  })

  it('unwraps single wrap point when direct LOS to anchor is clear', () => {
    const castRay = (_a: Vec2, _b: Vec2): Vec2 | null => null
    const existing = [{x:50,y:0}]
    const result = computeWrapPoints({x:0,y:0}, {x:100,y:0}, existing, castRay)
    expect(result).toEqual([])
  })
})
