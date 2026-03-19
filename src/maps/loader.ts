import RAPIER from '@dimforge/rapier2d-compat'
import type { MapMeta } from '../core/types'
import { extractContours } from './marching-squares'

export type LoadedMap = {
  meta: MapMeta
  widthPx: number
  heightPx: number
  spawnCandidates: { x: number; y: number }[]
}

const CELL_SIZE = 4  // pixels per marching-squares cell (must be even)
const FROG_RADIUS = 14  // px — clear-space check for spawn points

export async function loadMap(
  meta: MapMeta,
  rapierWorld: RAPIER.World,
): Promise<LoadedMap> {
  const img = await loadImage(meta.image)
  const { width, height, data } = readPixels(img)

  // Build binary grid: solid = alpha > 127
  const gridW = Math.ceil(width / CELL_SIZE)
  const gridH = Math.ceil(height / CELL_SIZE)
  const grid = new Uint8Array(gridW * gridH)
  for (let gy = 0; gy < gridH; gy++) {
    for (let gx = 0; gx < gridW; gx++) {
      // Cell is solid if ANY of its pixels are solid
      let solid = false
      outer: for (let dy = 0; dy < CELL_SIZE && gy * CELL_SIZE + dy < height; dy++) {
        for (let dx = 0; dx < CELL_SIZE && gx * CELL_SIZE + dx < width; dx++) {
          const px = (gy * CELL_SIZE + dy) * width + (gx * CELL_SIZE + dx)
          if (data[px * 4 + 3] > 127) { solid = true; break outer }
        }
      }
      grid[gy * gridW + gx] = solid ? 1 : 0
    }
  }

  // Extract contours and create Rapier colliders
  const contours = extractContours(grid, gridW, gridH, CELL_SIZE)
  for (const contour of contours) {
    const pts = new Float32Array(contour.flatMap(p => [p.x, p.y]))
    const colliderDesc = RAPIER.ColliderDesc.polyline(pts)
    rapierWorld.createCollider(colliderDesc)
  }

  // Add bounding colliders so nothing can escape the map boundaries
  const hw = width / 2, hh = height / 2
  rapierWorld.createCollider(RAPIER.ColliderDesc.cuboid(hw, 10).setTranslation(hw, height + 10))  // floor
  rapierWorld.createCollider(RAPIER.ColliderDesc.cuboid(10, hh).setTranslation(-10, hh))           // left
  rapierWorld.createCollider(RAPIER.ColliderDesc.cuboid(10, hh).setTranslation(width + 10, hh))    // right

  // Compute spawn candidates: surface points with clear space above
  const candidates = computeSpawnCandidates(contours, data, width)

  return { meta, widthPx: width, heightPx: height, spawnCandidates: candidates }
}

function computeSpawnCandidates(
  contours: { x: number; y: number }[][],
  data: Uint8ClampedArray,
  width: number,
): { x: number; y: number }[] {
  const candidates: { x: number; y: number }[] = []
  const clearHeight = FROG_RADIUS * 3

  for (const contour of contours) {
    for (const pt of contour) {
      if (pt.y < clearHeight) continue
      if (pt.x < FROG_RADIUS || pt.x > width - FROG_RADIUS) continue
      // Check clear space above: sample column of pixels
      let clear = true
      for (let dy = 1; dy <= clearHeight; dy++) {
        const py = Math.round(pt.y) - dy
        const px = Math.round(pt.x)
        if (py < 0) break
        const idx = (py * width + px) * 4
        if (data[idx + 3] > 127) { clear = false; break }
      }
      if (clear) candidates.push({ x: pt.x, y: pt.y - FROG_RADIUS })
    }
  }

  return candidates
}

async function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

function readPixels(img: HTMLImageElement): { width: number; height: number; data: Uint8ClampedArray } {
  const canvas = document.createElement('canvas')
  canvas.width = img.width
  canvas.height = img.height
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(img, 0, 0)
  const imageData = ctx.getImageData(0, 0, img.width, img.height)
  return { width: img.width, height: img.height, data: imageData.data }
}
