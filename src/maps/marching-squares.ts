import type { Vec2 } from '../core/types'

/**
 * Extract polyline contours from a binary grid using marching squares.
 * All arithmetic is integer-only for cross-client determinism.
 *
 * @param grid  Uint8Array, row-major: index = y * width + x. 1 = solid, 0 = empty.
 * @param width  Grid width in cells
 * @param height Grid height in cells
 * @param cellSize Pixels per cell (must be integer)
 * @returns Array of contours; each contour is an array of Vec2 (integer pixel coords)
 */
export function extractContours(
  grid: Uint8Array,
  width: number,
  height: number,
  cellSize: number,
): Vec2[][] {
  const edges: Map<string, [Vec2, Vec2]> = new Map()

  // For each 2x2 cell of corners, compute marching squares case
  for (let cy = 0; cy < height - 1; cy++) {
    for (let cx = 0; cx < width - 1; cx++) {
      const tl = grid[cy * width + cx]
      const tr = grid[cy * width + (cx + 1)]
      const bl = grid[(cy + 1) * width + cx]
      const br = grid[(cy + 1) * width + (cx + 1)]
      const idx = (tl << 3) | (tr << 2) | (br << 1) | bl

      // Integer edge midpoints
      const T = { x: (cx * 2 + 1) * cellSize / 2, y: cy * cellSize }         // top
      const R = { x: (cx + 1) * cellSize, y: (cy * 2 + 1) * cellSize / 2 }   // right
      const B = { x: (cx * 2 + 1) * cellSize / 2, y: (cy + 1) * cellSize }   // bottom
      const L = { x: cx * cellSize, y: (cy * 2 + 1) * cellSize / 2 }          // left

      // Snap to integers (cellSize is even → midpoints are always integers)
      const snap = (v: Vec2): Vec2 => ({ x: Math.round(v.x), y: Math.round(v.y) })
      const segments = msSegments(idx, snap(T), snap(R), snap(B), snap(L))
      for (const [a, b] of segments) {
        const key = `${a.x},${a.y}→${b.x},${b.y}`
        edges.set(key, [a, b])
      }
    }
  }

  return chainEdges(edges)
}

function msSegments(idx: number, T: Vec2, R: Vec2, B: Vec2, L: Vec2): [Vec2, Vec2][] {
  // Standard marching squares edge table (15 non-trivial cases)
  // Winding: interior (solid) is on the left
  switch (idx) {
    case 1:  return [[B, L]]
    case 2:  return [[R, B]]
    case 3:  return [[R, L]]
    case 4:  return [[T, R]]
    case 5:  return [[T, R], [B, L]]  // saddle: ambiguous, pick this orientation
    case 6:  return [[T, B]]
    case 7:  return [[T, L]]
    case 8:  return [[L, T]]
    case 9:  return [[B, T]]
    case 10: return [[L, B], [T, R]]  // saddle
    case 11: return [[R, T]]
    case 12: return [[L, R]]
    case 13: return [[B, R]]  // complement of case 2 (only br solid → R→B); reversed = B→R
    case 14: return [[L, B]]
    default: return []  // 0 and 15: all empty or all solid
  }
}

function chainEdges(edges: Map<string, [Vec2, Vec2]>): Vec2[][] {
  // O(1) lookup: point key → edge key starting/ending there
  const byStart = new Map<string, string>()
  const byEnd   = new Map<string, string>()
  for (const [key, [a, b]] of edges) {
    byStart.set(`${a.x},${a.y}`, key)
    byEnd.set(`${b.x},${b.y}`, key)
  }

  const used = new Set<string>()
  const contours: Vec2[][] = []

  function buildChain(startKey: string): void {
    const contour: Vec2[] = []
    let key = startKey
    while (key && !used.has(key)) {
      const [a, b] = edges.get(key)!
      if (contour.length === 0) contour.push(a)
      contour.push(b)
      used.add(key)
      key = byStart.get(`${b.x},${b.y}`) ?? ''
    }
    if (contour.length >= 3) {
      const last = contour[contour.length - 1]
      const first = contour[0]
      if (last.x === first.x && last.y === first.y) contour.pop()
      contours.push(contour)
    }
  }

  // Pass 1: start from true chain heads (edges with no incoming predecessor)
  for (const [key, [a]] of edges) {
    if (used.has(key)) continue
    const predKey = byEnd.get(`${a.x},${a.y}`)
    if (!predKey || used.has(predKey)) buildChain(key)
  }

  // Pass 2: handle remaining edges (closed loops — every vertex has a predecessor)
  for (const [key] of edges) {
    if (!used.has(key)) buildChain(key)
  }

  return contours
}
