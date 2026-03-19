import { describe, it, expect } from 'vitest'
import { solveTwoBoneIK, updateFootAnchors, createLegState, type LegState } from '../../src/render/frog-ik'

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

  it('handles foot at same position as hip', () => {
    const knee = solveTwoBoneIK({ x: 0, y: 0 }, { x: 0, y: 0 }, 10, 10, 1)
    expect(Number.isNaN(knee.x)).toBe(false)
    expect(Number.isNaN(knee.y)).toBe(false)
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
