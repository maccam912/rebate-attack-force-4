import { describe, it, expect } from 'vitest'
import { extractContours } from '../../src/maps/marching-squares'

describe('extractContours', () => {
  it('returns empty array for fully empty grid', () => {
    const grid = new Uint8Array(4 * 4)  // all zeros
    expect(extractContours(grid, 4, 4, 1)).toEqual([])
  })

  it('returns empty array for fully solid grid', () => {
    const grid = new Uint8Array(4 * 4).fill(1)
    expect(extractContours(grid, 4, 4, 1)).toEqual([])
  })

  it('single solid cell produces a closed contour', () => {
    // 3x3 grid with center cell solid
    const grid = new Uint8Array(3 * 3)
    grid[1 * 3 + 1] = 1
    const contours = extractContours(grid, 3, 3, 4)
    expect(contours.length).toBe(1)
    // contour should have 4 points (square outline)
    expect(contours[0].length).toBe(4)
  })

  it('uses integer coordinates only (no floats)', () => {
    const grid = new Uint8Array(4 * 4)
    grid[1 * 4 + 1] = 1
    grid[1 * 4 + 2] = 1
    const contours = extractContours(grid, 4, 4, 4)
    for (const contour of contours) {
      for (const pt of contour) {
        expect(Number.isInteger(pt.x)).toBe(true)
        expect(Number.isInteger(pt.y)).toBe(true)
      }
    }
  })

  it('cellSize scales output coordinates', () => {
    const grid = new Uint8Array(3 * 3)
    grid[1 * 3 + 1] = 1
    const contours4 = extractContours(grid, 3, 3, 4)
    const contours8 = extractContours(grid, 3, 3, 8)
    // All coordinates in contours8 should be 2x those in contours4
    const flat4 = contours4[0].flatMap(p => [p.x, p.y])
    const flat8 = contours8[0].flatMap(p => [p.x, p.y])
    expect(flat8).toEqual(flat4.map(v => v * 2))
  })
})
