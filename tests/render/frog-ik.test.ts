import { describe, it, expect } from 'vitest'
import { solveTwoBoneIK, updateFootAnchors, createLegState, lerpArc, type LegState } from '../../src/render/frog-ik'

describe('solveTwoBoneIK', () => {
  it('places knee when foot is directly below hip', () => {
    const knee = solveTwoBoneIK({ x: 0, y: 0 }, { x: 0, y: 20 }, 10, 10, 1)
    expect(knee.x).toBeGreaterThan(0)
    expect(knee.y).toBeCloseTo(10, 0)
  })

  it('mirrors knee for left side (side=-1)', () => {
    const knee = solveTwoBoneIK({ x: 0, y: 0 }, { x: 0, y: 20 }, 10, 10, -1)
    expect(knee.x).toBeLessThan(0)
  })

  it('clamps when foot is beyond reach', () => {
    const knee = solveTwoBoneIK({ x: 0, y: 0 }, { x: 0, y: 25 }, 10, 10, 1)
    expect(typeof knee.x).toBe('number')
    expect(typeof knee.y).toBe('number')
    expect(Number.isNaN(knee.x)).toBe(false)
  })

  it('preserves thigh bone length (knee is thigh-distance from hip)', () => {
    const hip = { x: 5, y: 3 }
    const knee = solveTwoBoneIK(hip, { x: 5, y: 23 }, 10, 10, 1)
    const dist = Math.hypot(knee.x - hip.x, knee.y - hip.y)
    expect(dist).toBeCloseTo(10, 5)
  })

  it('handles foot at same position as hip', () => {
    const knee = solveTwoBoneIK({ x: 0, y: 0 }, { x: 0, y: 0 }, 10, 10, 1)
    expect(Number.isNaN(knee.x)).toBe(false)
    expect(Number.isNaN(knee.y)).toBe(false)
  })
})

describe('lerpArc', () => {
  it('returns start position at t=0', () => {
    const result = lerpArc({ x: 0, y: 0 }, { x: 10, y: 0 }, 0, 6)
    expect(result.x).toBeCloseTo(0)
    expect(result.y).toBeCloseTo(0)
  })

  it('returns end position at t=1', () => {
    const result = lerpArc({ x: 0, y: 0 }, { x: 10, y: 0 }, 1, 6)
    expect(result.x).toBeCloseTo(10)
    expect(result.y).toBeCloseTo(0)
  })

  it('arcs upward (negative y) at midpoint', () => {
    const result = lerpArc({ x: 0, y: 0 }, { x: 10, y: 0 }, 0.5, 6)
    expect(result.x).toBeCloseTo(5)
    expect(result.y).toBeLessThan(0) // arc lifts upward (negative y = up)
  })

  it('arc height scales with arcHeight parameter', () => {
    const small = lerpArc({ x: 0, y: 0 }, { x: 10, y: 0 }, 0.5, 3)
    const large = lerpArc({ x: 0, y: 0 }, { x: 10, y: 0 }, 0.5, 12)
    expect(Math.abs(large.y)).toBeGreaterThan(Math.abs(small.y))
  })
})

describe('updateFootAnchors', () => {
  it('keeps feet planted when body is stationary', () => {
    const state = createLegState({ x: 100, y: 200 })
    const prev = { ...state }
    updateFootAnchors(state, { x: 100, y: 200 }, false)
    expect(state.leftFoot).toEqual(prev.leftFoot)
    expect(state.rightFoot).toEqual(prev.rightFoot)
  })

  it('lifts one foot when body moves far enough', () => {
    const state = createLegState({ x: 100, y: 200 })
    updateFootAnchors(state, { x: 125, y: 200 }, false)
    const leftMoved = state.leftLifted
    const rightMoved = state.rightLifted
    expect(leftMoved || rightMoved).toBe(true)
    expect(leftMoved && rightMoved).toBe(false)
  })

  it('both feet dangle when airborne', () => {
    const state = createLegState({ x: 100, y: 200 })
    updateFootAnchors(state, { x: 100, y: 150 }, true)
    expect(state.leftLifted).toBe(false)
    expect(state.rightLifted).toBe(false)
  })

  it('completes a step over multiple frames', () => {
    const state = createLegState({ x: 100, y: 200 })
    updateFootAnchors(state, { x: 125, y: 200 }, false)
    const liftedFoot = state.leftLifted ? 'left' : 'right'
    for (let i = 0; i < 8; i++) {
      updateFootAnchors(state, { x: 125, y: 200 }, false)
    }
    if (liftedFoot === 'left') expect(state.leftLifted).toBe(false)
    else expect(state.rightLifted).toBe(false)
  })
})
