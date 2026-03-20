# Rebate Attack Force 4 — Browser Rebuild Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a browser-based multiplayer 2D frog combat game with grappling-hook movement, turn-based combat, and deterministic lockstep networking.

**Architecture:** ECS-lite with plain TypeScript objects and pure-function systems. Offline-first: tasks 1–17 produce a locally-playable game; tasks 18–20 layer on online multiplayer via Partykit. Rapier2D (WASM) handles physics at 120Hz; Pixi.js handles rendering at 60fps.

**Tech Stack:** TypeScript, Vite, Pixi.js, `@dimforge/rapier2d-compat`, Partykit, Vitest

**Spec:** `docs/superpowers/specs/2026-03-17-crate-before-attack-browser-design.md`

---

## File Map

```
src/
  core/
    types.ts          # All shared types: Vec2, entity types, state machines
    world.ts          # World struct factory
    loop.ts           # Fixed-tick scheduler (120Hz physics, 60fps render)
    prng.ts           # mulberry32 seeded PRNG
  maps/
    marching-squares.ts  # Integer-only contour tracing
    loader.ts            # PNG → pixel buffer → Rapier colliders
  entities/
    frog.ts           # Frog factory + PawnState transitions
    crate.ts          # Crate factory
    projectile.ts     # Bazooka/Grenade factory
    dynamite.ts       # Dynamite factory
  systems/
    physics.ts        # Rapier step + body→entity position sync
    input.ts          # Keyboard capture → InputFrame (local players)
    tongue.ts         # Grapple hook: tip travel, attach, wrap, joint
    weapons.ts        # Fire weapons, fuse tick-down, explodeAt
    collisions.ts     # handleCollisions: crate pickup, explosions, frog death
    turns.ts          # TurnState machine, timer, rotation, forfeit
    render.ts         # Sync entity positions → Pixi display objects
    animation.ts      # Procedural frog squash/stretch, IK legs, eyes
    network.ts        # Wire lockstep inputs into game loop
  render/
    pixi-setup.ts     # Pixi app, viewport container, camera
    frog-gfx.ts       # Procedural frog Graphics container
    hud-gfx.ts        # Health bars, turn timer, weapon badge
    effects-gfx.ts    # Explosion overlays, floating damage numbers
  ui/
    hud.ts            # HUD state → hud-gfx update
    lobby.ts          # Room create/join DOM screen
  net/
    party.ts          # Partykit connection, message send/receive
    lockstep.ts       # Input buffer, stall detection, disconnect timeout
party/
  server.ts           # Partykit relay + host enforcement
public/
  maps/
    dome.png          # MVP map image
    dome.json         # Map metadata
tests/
  core/
    prng.test.ts
  maps/
    marching-squares.test.ts
  entities/
    frog.test.ts
  systems/
    tongue.test.ts
    turns.test.ts
    weapons.test.ts
    collisions.test.ts
  net/
    lockstep.test.ts
```

---

## Task 1: Project Scaffolding

**Files:**
- Create: `package.json`
- Create: `vite.config.ts`
- Create: `tsconfig.json`
- Create: `index.html`
- Create: `src/main.ts`

- [ ] **Step 1: Initialise project**

```bash
npm create vite@latest . -- --template vanilla-ts
npm install pixi.js @dimforge/rapier2d-compat
npm install --save-dev vitest @vitest/coverage-v8
```

- [ ] **Step 2: Configure Vite for WASM and Partykit**

Replace `vite.config.ts`:

```ts
import { defineConfig } from 'vite'

export default defineConfig({
  optimizeDeps: {
    exclude: ['@dimforge/rapier2d-compat'],
  },
  server: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
})
```

- [ ] **Step 3: Configure Vitest**

Add to `package.json` scripts:

```json
{
  "scripts": {
    "dev": "vite",
    "build": "tsc && vite build",
    "test": "vitest run",
    "test:watch": "vitest"
  }
}
```

Add `vitest.config.ts`:

```ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
})
```

- [ ] **Step 4: Smoke-test the setup**

```bash
npm run dev   # should open browser with Vite default page
npm test      # should run 0 tests, exit 0
```

- [ ] **Step 5: Commit**

```bash
git add -A
git commit -m "chore: project scaffolding (Vite, TypeScript, Pixi, Rapier, Vitest)"
```

---

## Task 2: Core Types

**Files:**
- Create: `src/core/types.ts`

No unit tests — this task is pure type definitions.

- [ ] **Step 1: Write all shared types**

`src/core/types.ts`:

```ts
// ── Primitives ───────────────────────────────────────────────────
export type Vec2 = { x: number; y: number }

// ── Input ────────────────────────────────────────────────────────
export type InputFrame = {
  left: boolean
  right: boolean
  jump: boolean
  fire: boolean
  release: boolean
  /** uint16: encode = Math.round(angle / (2*Math.PI) * 65536) % 65536 */
  aimAngle: number
  elongate: boolean
  contract: boolean
  forfeit: boolean
}

export const EMPTY_INPUT: InputFrame = {
  left: false, right: false, jump: false, fire: false, release: false,
  aimAngle: 0, elongate: false, contract: false, forfeit: false,
}

// ── Tongue ───────────────────────────────────────────────────────
export type TonguePhase =
  | { t: 'Idle' }
  | { t: 'Travelling'; tipPos: Vec2; direction: Vec2 }
  | { t: 'Attached'; anchorPos: Vec2; restLength: number; totalLength: number; wrapPoints: Vec2[] }

// ── Frog ─────────────────────────────────────────────────────────
export type PawnState =
  | { t: 'Idle' }
  | { t: 'Walk' }
  | { t: 'Jump' }
  | { t: 'Flight'; hurt: boolean }
  | { t: 'Tongue'; phase: TonguePhase }
  | { t: 'Dead' }

export type WeaponType = 'bazooka' | 'grenade' | 'shotgun' | 'dynamite' | 'golfclub'

export type Frog = {
  id: string
  playerId: string
  hp: number
  state: PawnState
  weapon: WeaponType | null
  rapierBodyHandle: number
  color: number  // hex color
}

// ── Crate ────────────────────────────────────────────────────────
export type CrateState =
  | { t: 'Falling' }
  | { t: 'Landed' }
  | { t: 'Collected'; byPlayer: string }

export type Crate = {
  id: string
  state: CrateState
  rapierBodyHandle: number
}

// ── Projectile ───────────────────────────────────────────────────
export type ProjectileState =
  | { t: 'Flying'; fuseRemaining: number | null }
  | { t: 'Exploded'; tick: number }

export type Projectile = {
  id: string
  weapon: 'bazooka' | 'grenade'
  state: ProjectileState
  rapierBodyHandle: number
}

// ── Dynamite ─────────────────────────────────────────────────────
export type DynamiteState =
  | { t: 'Placed'; fuseRemaining: number }
  | { t: 'Exploded'; tick: number }

export type Dynamite = {
  id: string
  state: DynamiteState
  pos: Vec2  // static position, no Rapier body needed
}

// ── Turn ─────────────────────────────────────────────────────────
export type TurnPhase =
  | { t: 'Moving' }
  | { t: 'WeaponSelected'; weapon: WeaponType; chargeFrames: number }
  | { t: 'Fired'; resolveAtTick: number | null }

export type TurnState =
  | { t: 'WaitingForInputs' }
  | { t: 'PlayerTurn'; playerId: string; ticksRemaining: number; phase: TurnPhase }
  | { t: 'Retreat'; playerId: string; ticksRemaining: number }
  | { t: 'ResolvingPhysics'; ticksRemaining: number }
  | { t: 'GameOver'; winner: string }

// ── Map ──────────────────────────────────────────────────────────
export type MapMeta = {
  name: string
  image: string
  sky?: string
  gravity?: number
  spawnRegions?: { x: number; y: number; w: number; h: number }[]
}

// ── Network ──────────────────────────────────────────────────────
export type Msg =
  | { t: 'welcome'; hostId: string; yourId: string }
  | { t: 'ready'; name: string }
  | { t: 'start'; seed: number; map: string; playerOrder: string[] }
  | { t: 'input'; tick: number; playerId: string; frame: InputFrame }
  | { t: 'restart'; seed: number }
  | { t: 'desync'; tick: number; hash: number }
```

- [ ] **Step 2: Verify TypeScript compiles cleanly**

```bash
npx tsc --noEmit
```

Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add src/core/types.ts
git commit -m "feat: core types — entities, state machines, network messages"
```

---

## Task 3: Seeded PRNG

**Files:**
- Create: `src/core/prng.ts`
- Create: `tests/core/prng.test.ts`

- [ ] **Step 1: Write the failing tests**

`tests/core/prng.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { makePrng } from '../../src/core/prng'

describe('makePrng', () => {
  it('same seed produces same sequence', () => {
    const a = makePrng(42)
    const b = makePrng(42)
    expect(a()).toBe(b())
    expect(a()).toBe(b())
    expect(a()).toBe(b())
  })

  it('different seeds produce different sequences', () => {
    const a = makePrng(1)
    const b = makePrng(2)
    expect(a()).not.toBe(b())
  })

  it('returns values in [0, 1)', () => {
    const rng = makePrng(99)
    for (let i = 0; i < 1000; i++) {
      const v = rng()
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThan(1)
    }
  })

  it('randInt returns integers in [min, max)', () => {
    const { randInt } = makePrng(7) as any
    // test via helper
    const rng = makePrng(7)
    const ints = Array.from({ length: 200 }, () => randIntFrom(rng, 0, 5))
    expect(ints.every(n => n >= 0 && n < 5 && Number.isInteger(n))).toBe(true)
  })

  it('pick selects from array using seeded randomness', () => {
    const rng = makePrng(13)
    const arr = ['a', 'b', 'c']
    const picks = Array.from({ length: 30 }, () => pickFrom(rng, arr))
    expect(picks.every(p => arr.includes(p))).toBe(true)
  })
})

function randIntFrom(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min))
}
function pickFrom<T>(rng: () => number, arr: T[]): T {
  return arr[Math.floor(rng() * arr.length)]
}
```

- [ ] **Step 2: Run tests — expect FAIL**

```bash
npm test tests/core/prng.test.ts
```

Expected: `Cannot find module '../../src/core/prng'`

- [ ] **Step 3: Implement mulberry32**

`src/core/prng.ts`:

```ts
/** mulberry32 — fast, seedable, deterministic 32-bit PRNG */
export function makePrng(seed: number): () => number {
  let s = seed >>> 0
  return function prng(): number {
    s |= 0
    s = s + 0x6d2b79f5 | 0
    let t = Math.imul(s ^ s >>> 15, 1 | s)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  }
}

export function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min))
}

export function pick<T>(rng: () => number, arr: T[]): T {
  return arr[randInt(rng, 0, arr.length)]
}
```

- [ ] **Step 4: Run tests — expect PASS**

```bash
npm test tests/core/prng.test.ts
```

- [ ] **Step 5: Commit**

```bash
git add src/core/prng.ts tests/core/prng.test.ts
git commit -m "feat: mulberry32 seeded PRNG with randInt/pick helpers"
```

---

## Task 4: Marching Squares (Integer-Only Terrain Contours)

**Files:**
- Create: `src/maps/marching-squares.ts`
- Create: `tests/maps/marching-squares.test.ts`

- [ ] **Step 1: Write the failing tests**

`tests/maps/marching-squares.test.ts`:

```ts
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
```

- [ ] **Step 2: Run tests — expect FAIL**

```bash
npm test tests/maps/marching-squares.test.ts
```

- [ ] **Step 3: Implement marching squares**

`src/maps/marching-squares.ts`:

```ts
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
    case 13: return [[T, B]]  // note: same as 6 mirrored — correct per standard table
    case 14: return [[L, B]]
    default: return []  // 0 and 15: all empty or all solid
  }
}

function chainEdges(edges: Map<string, [Vec2, Vec2]>): Vec2[][] {
  const used = new Set<string>()
  const contours: Vec2[][] = []

  for (const [startKey, [startA]] of edges) {
    if (used.has(startKey)) continue
    const contour: Vec2[] = [startA]
    let current = startA
    let remaining = edges.size

    while (remaining-- > 0) {
      let found = false
      for (const [key, [a, b]] of edges) {
        if (used.has(key)) continue
        if (a.x === current.x && a.y === current.y) {
          used.add(key)
          contour.push(b)
          current = b
          found = true
          break
        }
      }
      if (!found) break
    }

    if (contour.length >= 3) contours.push(contour)
  }

  return contours
}
```

- [ ] **Step 4: Run tests — expect PASS**

```bash
npm test tests/maps/marching-squares.test.ts
```

- [ ] **Step 5: Commit**

```bash
git add src/maps/marching-squares.ts tests/maps/marching-squares.test.ts
git commit -m "feat: integer-only marching squares contour extraction"
```

---

## Task 5: Map Loader

**Files:**
- Create: `src/maps/loader.ts`

No pure-function unit tests here — loader depends on `<canvas>` and Rapier. Tested via integration later.

- [ ] **Step 1: Write loader**

`src/maps/loader.ts`:

```ts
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

  // Compute spawn candidates: surface points with clear space above
  const candidates = computeSpawnCandidates(contours, data, width, height)

  return { meta, widthPx: width, heightPx: height, spawnCandidates: candidates }
}

function computeSpawnCandidates(
  contours: { x: number; y: number }[][],
  data: Uint8ClampedArray,
  width: number,
  height: number,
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
```

- [ ] **Step 2: Commit**

```bash
git add src/maps/loader.ts
git commit -m "feat: map loader — PNG to Rapier polyline colliders via marching squares"
```

---

## Task 6: Physics World + Game Loop Skeleton

**Files:**
- Create: `src/core/world.ts`
- Create: `src/core/loop.ts`

- [ ] **Step 1: Write world factory**

`src/core/world.ts`:

```ts
import RAPIER from '@dimforge/rapier2d-compat'
import type { Frog, Crate, Projectile, Dynamite, TurnState } from './types'

export type World = {
  frogs: Map<string, Frog>
  crates: Map<string, Crate>
  projectiles: Map<string, Projectile>
  dynamites: Map<string, Dynamite>
  rapier: RAPIER.World
  eventQueue: RAPIER.EventQueue
  playerOrder: string[]
  prng: () => number
  tick: number
  turnState: TurnState
}

export async function initRapier(): Promise<void> {
  await RAPIER.init()
}

export function createWorld(gravity: number, playerOrder: string[], prng: () => number): World {
  const rapier = new RAPIER.World({ x: 0, y: gravity })
  const eventQueue = new RAPIER.EventQueue(true)
  return {
    frogs: new Map(),
    crates: new Map(),
    projectiles: new Map(),
    dynamites: new Map(),
    rapier,
    eventQueue,
    playerOrder,
    prng,
    tick: 0,
    turnState: { t: 'WaitingForInputs' },
  }
}
```

- [ ] **Step 2: Write fixed-tick loop**

`src/core/loop.ts`:

```ts
import type { World } from './world'
import type { InputFrame } from './types'

export const PHYSICS_HZ = 120
export const PHYSICS_STEP = 1 / PHYSICS_HZ
export const RETREAT_TICKS = 600
export const TURN_TICKS = 3600
export const MAX_RESOLVE_TICKS = 480
export const STALL_TIMEOUT_TICKS = 360
export const MAX_GOLF_CHARGE_TICKS = 120
export const BUNGEE_FACTOR = 1.3
export const TONGUE_SPEED = 800
export const MAX_TONGUE_LENGTH = 600

export type SystemFn = (world: World, inputs: Map<string, InputFrame>) => void

export type LoopConfig = {
  world: World
  systems: SystemFn[]
  render: (alpha: number) => void
  getInputs: (tick: number) => Map<string, InputFrame> | null
  onStall: (stalledTick: number) => void
}

export function startLoop(config: LoopConfig): () => void {
  let accumulator = 0
  let lastTime = performance.now()
  let stallTicks = 0
  let rafId = 0

  function tick(now: number) {
    const dt = Math.min((now - lastTime) / 1000, 0.1)
    lastTime = now
    accumulator += dt

    while (accumulator >= PHYSICS_STEP) {
      const inputs = config.getInputs(config.world.tick)
      if (inputs === null) {
        stallTicks++
        if (stallTicks > STALL_TIMEOUT_TICKS) {
          config.onStall(config.world.tick)
          stallTicks = 0
        }
        break
      }
      stallTicks = 0
      for (const sys of config.systems) sys(config.world, inputs)
      config.world.tick++
      accumulator -= PHYSICS_STEP
    }

    config.render(accumulator / PHYSICS_STEP)
    rafId = requestAnimationFrame(tick)
  }

  rafId = requestAnimationFrame(tick)
  return () => cancelAnimationFrame(rafId)
}
```

- [ ] **Step 3: Verify TypeScript compiles**

```bash
npx tsc --noEmit
```

- [ ] **Step 4: Commit**

```bash
git add src/core/world.ts src/core/loop.ts
git commit -m "feat: Rapier world factory and fixed-tick game loop"
```

---

## Task 7: Frog Entity + PawnState Machine

**Files:**
- Create: `src/entities/frog.ts`
- Create: `tests/entities/frog.test.ts`

- [ ] **Step 1: Write failing tests**

`tests/entities/frog.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { transitionPawn } from '../../src/entities/frog'
import type { PawnState, Frog } from '../../src/core/types'

const stub = (state: PawnState): Frog => ({
  id: 'f1', playerId: 'p1', hp: 100, state,
  weapon: null, rapierBodyHandle: 0, color: 0xff0000,
})

describe('transitionPawn', () => {
  it('Idle + jump -> Jump', () => {
    const f = stub({ t: 'Idle' })
    transitionPawn(f, 'jump')
    expect(f.state.t).toBe('Jump')
  })

  it('Flight + groundContact -> Idle', () => {
    const f = stub({ t: 'Flight', hurt: false })
    transitionPawn(f, 'groundContact')
    expect(f.state.t).toBe('Idle')
  })

  it('Tongue(Travelling) + tongueMiss -> Flight', () => {
    const f = stub({ t: 'Tongue', phase: { t: 'Travelling', tipPos: {x:0,y:0}, direction: {x:1,y:0} } })
    transitionPawn(f, 'tongueMiss')
    expect(f.state).toEqual({ t: 'Flight', hurt: false })
  })

  it('Tongue(Attached) + tongueRelease -> Flight', () => {
    const f = stub({ t: 'Tongue', phase: { t: 'Attached', anchorPos: {x:100,y:0}, restLength: 80, totalLength: 80, wrapPoints: [] } })
    transitionPawn(f, 'tongueRelease')
    expect(f.state).toEqual({ t: 'Flight', hurt: false })
  })

  it('hpZero transitions to Dead from any living state', () => {
    const states: PawnState[] = [
      { t: 'Idle' }, { t: 'Walk' }, { t: 'Jump' }, { t: 'Flight', hurt: false },
    ]
    for (const state of states) {
      const f = stub(state)
      transitionPawn(f, 'hpZero')
      expect(f.state.t).toBe('Dead')
    }
  })

  it('Dead is terminal', () => {
    const f = stub({ t: 'Dead' })
    transitionPawn(f, 'jump')
    expect(f.state.t).toBe('Dead')
  })
})
```

- [ ] **Step 2: Run — expect FAIL**

```bash
npm test tests/entities/frog.test.ts
```

- [ ] **Step 3: Implement**

`src/entities/frog.ts`:

```ts
import RAPIER from '@dimforge/rapier2d-compat'
import type { Frog, PawnState } from '../core/types'

export const FROG_RADIUS = 14

export type PawnEvent =
  | 'jump' | 'groundContact' | 'noGroundContact'
  | 'fireTongue' | 'tongueMiss' | 'tongueRelease' | 'hpZero'

const PLAYER_COLORS = [
  0xe74c3c, 0x3498db, 0x2ecc71, 0xf39c12,
  0x9b59b6, 0x1abc9c, 0xe67e22, 0xe91e63,
]

export function createFrog(
  id: string,
  playerId: string,
  joinIndex: number,
  pos: { x: number; y: number },
  rapierWorld: RAPIER.World,
): Frog {
  const body = rapierWorld.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y).setLinearDamping(0.3)
  )
  rapierWorld.createCollider(
    RAPIER.ColliderDesc.ball(FROG_RADIUS)
      .setMass(1.0).setRestitution(0.3).setFriction(0.8)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
    body,
  )
  const brightness = Math.floor(joinIndex / 8)
  const base = PLAYER_COLORS[joinIndex % 8]
  return {
    id, playerId, hp: 100, state: { t: 'Idle' }, weapon: null,
    rapierBodyHandle: body.handle,
    color: darken(base, brightness * 0.15),
  }
}

export function transitionPawn(frog: Frog, event: PawnEvent): void {
  if (frog.state.t === 'Dead') return
  if (event === 'hpZero') { frog.state = { t: 'Dead' }; return }
  const s = frog.state
  switch (event) {
    case 'jump':
      if (s.t === 'Idle' || s.t === 'Walk') frog.state = { t: 'Jump' }
      break
    case 'noGroundContact':
      if (s.t === 'Jump') frog.state = { t: 'Flight', hurt: false }
      break
    case 'groundContact':
      if (s.t === 'Flight' || s.t === 'Jump') frog.state = { t: 'Idle' }
      break
    case 'tongueMiss':
      if (s.t === 'Tongue') frog.state = { t: 'Flight', hurt: false }
      break
    case 'tongueRelease':
      if (s.t === 'Tongue') frog.state = { t: 'Flight', hurt: false }
      break
  }
}

function darken(hex: number, amount: number): number {
  const r = Math.max(0, ((hex >> 16) & 0xff) * (1 - amount)) | 0
  const g = Math.max(0, ((hex >> 8) & 0xff) * (1 - amount)) | 0
  const b = Math.max(0, (hex & 0xff) * (1 - amount)) | 0
  return (r << 16) | (g << 8) | b
}
```

- [ ] **Step 4: Run tests — expect PASS**

```bash
npm test tests/entities/frog.test.ts
```

- [ ] **Step 5: Commit**

```bash
git add src/entities/frog.ts tests/entities/frog.test.ts
git commit -m "feat: frog entity factory and PawnState transition table"
```

---

## Task 8: Tongue / Grapple System

**Files:**
- Create: `src/systems/tongue.ts`
- Create: `tests/systems/tongue.test.ts`

- [ ] **Step 1: Write failing tests**

`tests/systems/tongue.test.ts`:

```ts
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
})
```

- [ ] **Step 2: Run — expect FAIL**

```bash
npm test tests/systems/tongue.test.ts
```

- [ ] **Step 3: Implement pure helpers (testable part)**

`src/systems/tongue.ts`:

```ts
import RAPIER from '@dimforge/rapier2d-compat'
import type { Vec2, InputFrame, Frog } from '../core/types'
import type { World } from '../core/world'
import { PHYSICS_STEP, TONGUE_SPEED, MAX_TONGUE_LENGTH, BUNGEE_FACTOR } from '../core/loop'

const BUNGEE_SPRING = 0.08
const ELONGATE_RATE = 3
const SWING_IMPULSE = 0.15

/** Returns new tip position, or null if max length exceeded. tipPos is relative to frog mouth (origin). */
export function advanceTongueTip(
  tipPos: Vec2,
  direction: Vec2,
  speed: number,
  dt: number,
  maxLength = MAX_TONGUE_LENGTH,
): Vec2 | null {
  const nx = tipPos.x + direction.x * speed * dt
  const ny = tipPos.y + direction.y * speed * dt
  if (Math.hypot(nx, ny) >= maxLength) return null
  return { x: nx, y: ny }
}

/** Returns updated wrap points array (immutable-style — returns new array). */
export function computeWrapPoints(
  frogPos: Vec2,
  anchorPos: Vec2,
  existing: Vec2[],
  castRay: (a: Vec2, b: Vec2) => Vec2 | null,
): Vec2[] {
  const pts = [...existing]
  const topAnchor = pts.length > 0 ? pts[pts.length - 1] : anchorPos

  if (pts.length >= 2) {
    const secondTop = pts[pts.length - 2]
    if (!castRay(frogPos, secondTop)) {
      pts.pop()
      return pts
    }
  }

  const hit = castRay(frogPos, topAnchor)
  if (hit) pts.push(hit)
  return pts
}

const jointHandles = new Map<string, RAPIER.ImpulseJoint>()
const anchorBodies = new Map<string, RAPIER.RigidBody>()

export function updateTongue(frog: Frog, input: InputFrame, world: World): void {
  if (frog.state.t === 'Dead') return

  if (frog.state.t !== 'Tongue') {
    if (!input.fire) return
    const angle = (input.aimAngle / 65536) * 2 * Math.PI
    const dir: Vec2 = { x: Math.cos(angle), y: Math.sin(angle) }
    const pos = world.rapier.getRigidBody(frog.rapierBodyHandle).translation()
    frog.state = { t: 'Tongue', phase: { t: 'Travelling', tipPos: { x: pos.x, y: pos.y }, direction: dir } }
    return
  }

  const phase = frog.state.phase

  if (phase.t === 'Travelling') {
    const frogPos = world.rapier.getRigidBody(frog.rapierBodyHandle).translation()
    const rel: Vec2 = { x: phase.tipPos.x - frogPos.x, y: phase.tipPos.y - frogPos.y }
    const next = advanceTongueTip(rel, phase.direction, TONGUE_SPEED, PHYSICS_STEP)

    if (!next) { frog.state = { t: 'Flight', hurt: false }; return }

    const ray = new RAPIER.Ray({ x: phase.tipPos.x, y: phase.tipPos.y }, phase.direction)
    const hit = world.rapier.castRay(ray, TONGUE_SPEED * PHYSICS_STEP, true)

    if (hit) {
      const hitPt: Vec2 = {
        x: phase.tipPos.x + phase.direction.x * hit.timeOfImpact,
        y: phase.tipPos.y + phase.direction.y * hit.timeOfImpact,
      }
      const dist = Math.hypot(hitPt.x - frogPos.x, hitPt.y - frogPos.y)
      const restLength = dist * BUNGEE_FACTOR
      frog.state = { t: 'Tongue', phase: { t: 'Attached', anchorPos: hitPt, restLength, totalLength: dist, wrapPoints: [] } }
      attachJoint(frog, hitPt, restLength, world)
    } else {
      phase.tipPos = { x: frogPos.x + next.x, y: frogPos.y + next.y }
    }
    return
  }

  if (phase.t === 'Attached') {
    if (input.release) { detachJoint(frog, world); frog.state = { t: 'Flight', hurt: false }; return }

    if (phase.restLength > phase.totalLength) {
      phase.restLength = Math.max(phase.totalLength, phase.restLength - (phase.restLength - phase.totalLength) * BUNGEE_SPRING)
      refreshJoint(frog, phase, world)
    }
    if (input.elongate) { phase.restLength = Math.min(phase.restLength + ELONGATE_RATE, MAX_TONGUE_LENGTH); refreshJoint(frog, phase, world) }
    if (input.contract) { phase.restLength = Math.max(phase.restLength - ELONGATE_RATE, 20); refreshJoint(frog, phase, world) }

    const frogBody = world.rapier.getRigidBody(frog.rapierBodyHandle)
    const frogPos = frogBody.translation()
    const anchor = phase.wrapPoints.length > 0 ? phase.wrapPoints[phase.wrapPoints.length - 1] : phase.anchorPos
    const dx = anchor.x - frogPos.x, dy = anchor.y - frogPos.y
    const len = Math.hypot(dx, dy) || 1
    const tx = -dy / len, ty = dx / len
    if (input.left)  frogBody.applyImpulse({ x: -tx * SWING_IMPULSE, y: -ty * SWING_IMPULSE }, true)
    if (input.right) frogBody.applyImpulse({ x:  tx * SWING_IMPULSE, y:  ty * SWING_IMPULSE }, true)

    // Wrap point update using Rapier ray cast
    const castRay = (a: Vec2, b: Vec2): Vec2 | null => {
      const dir: Vec2 = { x: b.x - a.x, y: b.y - a.y }
      const dist = Math.hypot(dir.x, dir.y)
      if (dist < 1) return null
      const normDir = { x: dir.x / dist, y: dir.y / dist }
      const hit = world.rapier.castRay(new RAPIER.Ray(a, normDir), dist, true)
      if (!hit) return null
      return { x: a.x + normDir.x * hit.timeOfImpact, y: a.y + normDir.y * hit.timeOfImpact }
    }
    phase.wrapPoints = computeWrapPoints(frogPos, phase.anchorPos, phase.wrapPoints, castRay)
  }
}

function attachJoint(frog: Frog, anchor: Vec2, restLength: number, world: World): void {
  detachJoint(frog, world)
  const anchorBody = world.rapier.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(anchor.x, anchor.y))
  const frogBody = world.rapier.getRigidBody(frog.rapierBodyHandle)
  const joint = world.rapier.createImpulseJoint(
    RAPIER.JointData.rope(restLength, {x:0,y:0}, {x:0,y:0}),
    frogBody, anchorBody, true,
  )
  jointHandles.set(frog.id, joint)
  anchorBodies.set(frog.id, anchorBody)
}

function detachJoint(frog: Frog, world: World): void {
  const joint = jointHandles.get(frog.id)
  if (joint) { world.rapier.removeImpulseJoint(joint, true); jointHandles.delete(frog.id) }
  const ab = anchorBodies.get(frog.id)
  if (ab) { world.rapier.removeRigidBody(ab); anchorBodies.delete(frog.id) }
}

function refreshJoint(frog: Frog, phase: { anchorPos: Vec2; restLength: number }, world: World): void {
  detachJoint(frog, world)
  attachJoint(frog, phase.anchorPos, phase.restLength, world)
}
```

- [ ] **Step 4: Run tests — expect PASS**

```bash
npm test tests/systems/tongue.test.ts
```

- [ ] **Step 5: Commit**

```bash
git add src/systems/tongue.ts tests/systems/tongue.test.ts
git commit -m "feat: tongue system — tip travel, bungee snap, rope wrap, swing impulse"
```

---

## Task 9: Pixi Setup + Camera + Render Sync

**Files:**
- Create: `src/render/pixi-setup.ts`
- Create: `src/systems/render.ts`

No unit tests — visual. Verify manually by running `npm run dev`.

- [ ] **Step 1: Pixi app + viewport**

`src/render/pixi-setup.ts`:

```ts
import * as PIXI from 'pixi.js'

export type Viewport = {
  app: PIXI.Application
  layers: PIXI.Container[]  // [terrain, crates, projectiles, dynamites, frogs, tongues]
  hud: PIXI.Container
}

export type Camera = {
  x: number; y: number; zoom: number
  targetX: number; targetY: number; targetZoom: number
  mapW: number; mapH: number
}

export function createPixiApp(canvas: HTMLCanvasElement): PIXI.Application {
  const app = new PIXI.Application({
    view: canvas, width: window.innerWidth, height: window.innerHeight,
    antialias: false, resolution: window.devicePixelRatio,
    autoDensity: true, backgroundColor: 0x87ceeb,
  })
  window.addEventListener('resize', () => app.renderer.resize(window.innerWidth, window.innerHeight))
  return app
}

export function createViewport(app: PIXI.Application): Viewport {
  const world = new PIXI.Container()
  const hud = new PIXI.Container()
  const layers = Array.from({ length: 6 }, () => new PIXI.Container())
  layers.forEach(l => world.addChild(l))
  app.stage.addChild(world, hud)
  return { app, layers, hud }
}

export function createCamera(mapW: number, mapH: number): Camera {
  const z = Math.min(window.innerWidth / mapW, window.innerHeight / mapH)
  return { x: mapW/2, y: mapH/2, zoom: z, targetX: mapW/2, targetY: mapH/2, targetZoom: z, mapW, mapH }
}

export function updateCamera(cam: Camera, points: {x:number,y:number}[], vp: Viewport): void {
  if (!points.length) return
  let tx = 0, ty = 0
  for (const p of points) { tx += p.x; ty += p.y }
  tx /= points.length; ty /= points.length

  let spread = 100
  for (const p of points) spread = Math.max(spread, Math.abs(p.x-tx)*2, Math.abs(p.y-ty)*2)
  const minZoom = Math.min(window.innerWidth/cam.mapW, window.innerHeight/cam.mapH)
  cam.targetZoom = Math.max(Math.min(window.innerWidth/(spread*1.3), window.innerHeight/(spread*1.3), 2.0), minZoom)
  cam.targetX = Math.max(0, Math.min(tx, cam.mapW))
  cam.targetY = Math.max(0, Math.min(ty, cam.mapH))

  cam.x += (cam.targetX - cam.x) * 0.08
  cam.y += (cam.targetY - cam.y) * 0.08
  cam.zoom += (cam.targetZoom - cam.zoom) * 0.04

  const w = vp.app.renderer.width / vp.app.renderer.resolution
  const h = vp.app.renderer.height / vp.app.renderer.resolution
  const worldContainer = vp.layers[0].parent
  worldContainer.scale.set(cam.zoom)
  worldContainer.x = w/2 - cam.x * cam.zoom
  worldContainer.y = h/2 - cam.y * cam.zoom
}
```

- [ ] **Step 2: Render sync**

`src/systems/render.ts`:

```ts
import * as PIXI from 'pixi.js'
import type { World } from '../core/world'
import type { Viewport, Camera } from '../render/pixi-setup'
import { updateCamera } from '../render/pixi-setup'

const gfxMap = new Map<string, PIXI.Container>()

export function syncRender(world: World, vp: Viewport, cam: Camera): void {
  const track: {x:number,y:number}[] = []

  for (const [id, frog] of world.frogs) {
    if (frog.state.t === 'Dead') continue
    const pos = world.rapier.getRigidBody(frog.rapierBodyHandle).translation()
    track.push(pos)
    let g = gfxMap.get(id)
    if (!g) { g = new PIXI.Container(); vp.layers[4].addChild(g); gfxMap.set(id, g) }
    g.x = pos.x; g.y = pos.y
  }

  for (const [id, proj] of world.projectiles) {
    if (proj.state.t === 'Exploded') continue
    const pos = world.rapier.getRigidBody(proj.rapierBodyHandle).translation()
    track.push(pos)
    let g = gfxMap.get(id)
    if (!g) { g = new PIXI.Container(); vp.layers[2].addChild(g); gfxMap.set(id, g) }
    g.x = pos.x; g.y = pos.y
  }

  for (const frog of world.frogs.values()) {
    if (frog.state.t === 'Tongue' && frog.state.phase.t === 'Attached') {
      track.push(frog.state.phase.anchorPos)
    }
  }

  updateCamera(cam, track, vp)
}
```

- [ ] **Step 3: Commit**

```bash
git add src/render/pixi-setup.ts src/systems/render.ts
git commit -m "feat: Pixi viewport, layered containers, camera tracking, entity position sync"
```

---

## Task 10: Procedural Frog Animation

**Files:**
- Create: `src/render/frog-gfx.ts`
- Create: `src/systems/animation.ts`

No unit tests — visual. Run `npm run dev` to verify.

- [ ] **Step 1: Frog graphics**

`src/render/frog-gfx.ts`:

```ts
import * as PIXI from 'pixi.js'
import type { Vec2 } from '../core/types'
import { FROG_RADIUS } from '../entities/frog'

const EYE_R = 5, PUPIL_R = 3

export type FrogGfx = {
  root: PIXI.Container
  body: PIXI.Graphics
  lEye: PIXI.Graphics
  rEye: PIXI.Graphics
  lLeg: PIXI.Graphics
  rLeg: PIXI.Graphics
  tongue: PIXI.Graphics
}

export function createFrogGfx(color: number): FrogGfx {
  const root = new PIXI.Container()
  const body = new PIXI.Graphics()
  const lEye = new PIXI.Graphics(), rEye = new PIXI.Graphics()
  const lLeg = new PIXI.Graphics(), rLeg = new PIXI.Graphics()
  const tongue = new PIXI.Graphics()
  root.addChild(lLeg, rLeg, body, tongue, lEye, rEye)
  redrawBody(body, color)
  lEye.x = -FROG_RADIUS * 0.4; lEye.y = -FROG_RADIUS * 0.3
  rEye.x =  FROG_RADIUS * 0.4; rEye.y = -FROG_RADIUS * 0.3
  return { root, body, lEye, rEye, lLeg, rLeg, tongue }
}

export function updateFrogGfx(
  gfx: FrogGfx,
  color: number,
  vel: Vec2,
  danger: Vec2 | null,
  rootPos: Vec2,
  hurt: boolean,
  tonguePoints: Vec2[],
): void {
  const speed = Math.hypot(vel.x, vel.y)
  const K = 0.0006
  gfx.body.scale.set(1 + speed * K, 1 - speed * K * 0.5)

  const dir = danger
    ? norm({ x: danger.x - rootPos.x, y: danger.y - rootPos.y })
    : { x: 0, y: -1 }
  drawEye(gfx.lEye, dir, hurt)
  drawEye(gfx.rEye, dir, hurt)

  gfx.tongue.clear()
  if (tonguePoints.length >= 2) {
    gfx.tongue.lineStyle(3, 0xff6666, 1)
    gfx.tongue.moveTo(tonguePoints[0].x - rootPos.x, tonguePoints[0].y - rootPos.y)
    for (let i = 1; i < tonguePoints.length; i++) {
      gfx.tongue.lineTo(tonguePoints[i].x - rootPos.x, tonguePoints[i].y - rootPos.y)
    }
  }
}

function redrawBody(g: PIXI.Graphics, color: number): void {
  g.clear()
  g.beginFill(color)
  g.drawCircle(0, 0, FROG_RADIUS)
  g.endFill()
}

function drawEye(g: PIXI.Graphics, dir: Vec2, closed: boolean): void {
  g.clear()
  g.beginFill(0xffffff); g.drawCircle(0, 0, EYE_R); g.endFill()
  if (closed) {
    g.lineStyle(2, 0x333333); g.moveTo(-EYE_R, 0); g.lineTo(EYE_R, 0)
  } else {
    g.beginFill(0x111111); g.drawCircle(dir.x * PUPIL_R, dir.y * PUPIL_R, PUPIL_R - 1); g.endFill()
  }
}

function norm(v: Vec2): Vec2 {
  const l = Math.hypot(v.x, v.y) || 1
  return { x: v.x / l, y: v.y / l }
}
```

- [ ] **Step 2: Animation system**

`src/systems/animation.ts`:

```ts
import type { World } from '../core/world'
import type { FrogGfx } from '../render/frog-gfx'
import { updateFrogGfx } from '../render/frog-gfx'
import type { Vec2 } from '../core/types'

const frogGfxMap = new Map<string, FrogGfx>()

export function registerFrogGfx(frogId: string, gfx: FrogGfx): void {
  frogGfxMap.set(frogId, gfx)
}

export function updateAnimation(world: World): void {
  for (const [id, frog] of world.frogs) {
    const gfx = frogGfxMap.get(id)
    if (!gfx || frog.state.t === 'Dead') continue

    const body = world.rapier.getRigidBody(frog.rapierBodyHandle)
    const vel = body.linvel()
    const pos = body.translation()

    let danger: Vec2 | null = null
    let dangerDist = Infinity
    for (const [oid, other] of world.frogs) {
      if (oid === id || other.state.t === 'Dead') continue
      const op = world.rapier.getRigidBody(other.rapierBodyHandle).translation()
      const d = Math.hypot(op.x - pos.x, op.y - pos.y)
      if (d < dangerDist) { dangerDist = d; danger = op }
    }
    for (const proj of world.projectiles.values()) {
      if (proj.state.t === 'Exploded') continue
      const pp = world.rapier.getRigidBody(proj.rapierBodyHandle).translation()
      const d = Math.hypot(pp.x - pos.x, pp.y - pos.y)
      if (d < dangerDist) { dangerDist = d; danger = pp }
    }

    const tonguePoints: Vec2[] = []
    if (frog.state.t === 'Tongue') {
      const ph = frog.state.phase
      if (ph.t === 'Attached') {
        tonguePoints.push(pos, ...ph.wrapPoints, ph.anchorPos)
      } else if (ph.t === 'Travelling') {
        tonguePoints.push(pos, ph.tipPos)
      }
    }

    const hurt = frog.state.t === 'Flight' && frog.state.hurt
    updateFrogGfx(gfx, frog.color, vel, danger, pos, hurt, tonguePoints)
  }
}
```

- [ ] **Step 3: Commit**

```bash
git add src/render/frog-gfx.ts src/systems/animation.ts
git commit -m "feat: procedural frog animation — squash/stretch, eye tracking, tongue polyline"
```

---

## Task 11: Turn System

**Files:**
- Create: `src/systems/turns.ts`
- Create: `tests/systems/turns.test.ts`

- [ ] **Step 1: Write failing tests**

`tests/systems/turns.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import {
  startPlayerTurn, tickTurns, applyForfeit,
} from '../../src/systems/turns'
import type { TurnState, Frog } from '../../src/core/types'
import { TURN_TICKS, RETREAT_TICKS } from '../../src/core/loop'

const stubFrogs = (ids: string[]): Map<string, Frog> => {
  const m = new Map<string, Frog>()
  for (const id of ids) {
    m.set(id, { id, playerId: id, hp: 100, state: { t: 'Idle' }, weapon: null, rapierBodyHandle: 0, color: 0 })
  }
  return m
}

describe('startPlayerTurn', () => {
  it('sets PlayerTurn with correct playerId and timer', () => {
    const state = startPlayerTurn('p1')
    expect(state).toMatchObject({ t: 'PlayerTurn', playerId: 'p1', ticksRemaining: TURN_TICKS, phase: { t: 'Moving' } })
  })
})

describe('tickTurns', () => {
  it('decrements ticksRemaining each tick', () => {
    const frogs = stubFrogs(['p1', 'p2'])
    let ts: TurnState = { t: 'PlayerTurn', playerId: 'p1', ticksRemaining: 10, phase: { t: 'Moving' } }
    ts = tickTurns(ts, ['p1', 'p2'], frogs)
    expect((ts as any).ticksRemaining).toBe(9)
  })

  it('transitions PlayerTurn to Retreat when timer hits 0', () => {
    const frogs = stubFrogs(['p1', 'p2'])
    let ts: TurnState = { t: 'PlayerTurn', playerId: 'p1', ticksRemaining: 1, phase: { t: 'Moving' } }
    ts = tickTurns(ts, ['p1', 'p2'], frogs)
    expect(ts.t).toBe('Retreat')
    expect((ts as any).playerId).toBe('p1')
  })

  it('transitions Retreat to ResolvingPhysics when timer hits 0', () => {
    const frogs = stubFrogs(['p1', 'p2'])
    let ts: TurnState = { t: 'Retreat', playerId: 'p1', ticksRemaining: 1 }
    ts = tickTurns(ts, ['p1', 'p2'], frogs)
    expect(ts.t).toBe('ResolvingPhysics')
  })

  it('skips dead players in rotation', () => {
    const frogs = stubFrogs(['p1', 'p2', 'p3'])
    frogs.get('p2')!.state = { t: 'Dead' }
    let ts: TurnState = { t: 'ResolvingPhysics', ticksRemaining: 1 }
    ts = tickTurns(ts, ['p1', 'p2', 'p3'], frogs, 'p1')
    expect((ts as any).playerId).toBe('p3')
  })

  it('triggers GameOver when only one player remains', () => {
    const frogs = stubFrogs(['p1', 'p2'])
    frogs.get('p2')!.state = { t: 'Dead' }
    let ts: TurnState = { t: 'ResolvingPhysics', ticksRemaining: 1 }
    ts = tickTurns(ts, ['p1', 'p2'], frogs, 'p1')
    expect(ts).toMatchObject({ t: 'GameOver', winner: 'p1' })
  })
})

describe('applyForfeit', () => {
  it('marks frog as Dead', () => {
    const frogs = stubFrogs(['p1', 'p2'])
    applyForfeit('p1', frogs)
    expect(frogs.get('p1')!.state.t).toBe('Dead')
  })
})
```

- [ ] **Step 2: Run — expect FAIL**

```bash
npm test tests/systems/turns.test.ts
```

- [ ] **Step 3: Implement turns system**

`src/systems/turns.ts`:

```ts
import type { TurnState, TurnPhase, Frog, WeaponType, InputFrame } from '../core/types'
import type { World } from '../core/world'
import { TURN_TICKS, RETREAT_TICKS, MAX_RESOLVE_TICKS } from '../core/loop'

export function startPlayerTurn(playerId: string): TurnState {
  return { t: 'PlayerTurn', playerId, ticksRemaining: TURN_TICKS, phase: { t: 'Moving' } }
}

export function tickTurns(
  ts: TurnState,
  playerOrder: string[],
  frogs: Map<string, Frog>,
  currentPlayerId?: string,
): TurnState {
  if (ts.t === 'WaitingForInputs' || ts.t === 'GameOver') return ts

  if (ts.t === 'PlayerTurn') {
    const next = { ...ts, ticksRemaining: ts.ticksRemaining - 1 }
    if (next.phase.t === 'Fired') {
      const resolveAt = next.phase.resolveAtTick
      // resolveAtTick is checked by weapons system; turn system just decrements timer
    }
    if (next.ticksRemaining <= 0) {
      return { t: 'Retreat', playerId: ts.playerId, ticksRemaining: RETREAT_TICKS }
    }
    return next
  }

  if (ts.t === 'Retreat') {
    const next = { ...ts, ticksRemaining: ts.ticksRemaining - 1 }
    if (next.ticksRemaining <= 0) return { t: 'ResolvingPhysics', ticksRemaining: MAX_RESOLVE_TICKS }
    return next
  }

  if (ts.t === 'ResolvingPhysics') {
    const next = { ...ts, ticksRemaining: ts.ticksRemaining - 1 }
    if (next.ticksRemaining > 0) return next
    // Find next player
    return advanceTurn(playerOrder, frogs, currentPlayerId ?? '')
  }

  return ts
}

export function advanceTurn(
  playerOrder: string[],
  frogs: Map<string, Frog>,
  currentPlayerId: string,
): TurnState {
  const living = playerOrder.filter(id => frogs.get(id)?.state.t !== 'Dead')
  if (living.length <= 1) {
    return { t: 'GameOver', winner: living[0] ?? 'nobody' }
  }
  const idx = playerOrder.indexOf(currentPlayerId)
  for (let i = 1; i <= playerOrder.length; i++) {
    const candidate = playerOrder[(idx + i) % playerOrder.length]
    if (frogs.get(candidate)?.state.t !== 'Dead') {
      return startPlayerTurn(candidate)
    }
  }
  return { t: 'GameOver', winner: living[0] }
}

export function applyForfeit(playerId: string, frogs: Map<string, Frog>): void {
  const frog = frogs.get(playerId)
  if (frog) frog.state = { t: 'Dead' }
}

export function applyTurnInputs(world: World, inputs: Map<string, InputFrame>): void {
  const ts = world.turnState
  if (ts.t !== 'PlayerTurn') return

  const input = inputs.get(ts.playerId)
  if (!input) return

  if (input.forfeit) {
    applyForfeit(ts.playerId, world.frogs)
    return
  }

  const phase = ts.phase
  if (phase.t === 'WeaponSelected') {
    if (input.fire) {
      phase.chargeFrames = Math.min(phase.chargeFrames + 1, 120)
    }
  }
}

export function onCrateCollected(world: World, playerId: string, weapon: WeaponType): void {
  const ts = world.turnState
  if (ts.t !== 'PlayerTurn') return
  if (ts.playerId !== playerId) return
  if (ts.phase.t !== 'Moving' && ts.phase.t !== 'WeaponSelected') return
  ts.phase = { t: 'WeaponSelected', weapon, chargeFrames: 0 }
  const frog = [...world.frogs.values()].find(f => f.playerId === playerId)
  if (frog) frog.weapon = weapon
}

export function onWeaponFired(world: World, resolveAtTick: number | null): void {
  const ts = world.turnState
  if (ts.t !== 'PlayerTurn' || ts.phase.t !== 'WeaponSelected') return
  ts.phase = { t: 'Fired', resolveAtTick }
}

export function onProjectileResolved(world: World): void {
  const ts = world.turnState
  if (ts.t !== 'PlayerTurn' || ts.phase.t !== 'Fired') return
  ts.phase.resolveAtTick = world.tick
}

export function checkFiredResolution(world: World): void {
  const ts = world.turnState
  if (ts.t !== 'PlayerTurn' || ts.phase.t !== 'Fired') return
  const resolveAt = ts.phase.resolveAtTick
  if (resolveAt !== null && world.tick >= resolveAt) {
    world.turnState = { t: 'Retreat', playerId: ts.playerId, ticksRemaining: RETREAT_TICKS }
  }
}

export function runTurnSystem(world: World, inputs: Map<string, InputFrame>): void {
  applyTurnInputs(world, inputs)
  checkFiredResolution(world)

  const ts = world.turnState
  const prev = ts.t === 'PlayerTurn' || ts.t === 'Retreat' || ts.t === 'ResolvingPhysics'
    ? (ts as any).playerId ?? ''
    : ''

  world.turnState = tickTurns(world.turnState, world.playerOrder, world.frogs, prev)
}
```

- [ ] **Step 4: Run tests — expect PASS**

```bash
npm test tests/systems/turns.test.ts
```

- [ ] **Step 5: Commit**

```bash
git add src/systems/turns.ts tests/systems/turns.test.ts
git commit -m "feat: turn system — timer, phases, rotation, forfeit, GameOver detection"
```

---

## Task 12: Crate Entity + Spawning

**Files:**
- Create: `src/entities/crate.ts`

- [ ] **Step 1: Implement crate factory**

`src/entities/crate.ts`:

```ts
import RAPIER from '@dimforge/rapier2d-compat'
import type { Crate } from '../core/types'
import type { World } from '../core/world'
import { randInt, pick } from '../core/prng'
import type { WeaponType } from '../core/types'
import { onCrateCollected } from '../systems/turns'

const CRATE_RADIUS = 12
const WEAPONS: WeaponType[] = ['bazooka', 'grenade', 'shotgun', 'dynamite', 'golfclub']

let crateSeq = 0

export function spawnCrate(world: World, mapWidth: number): Crate {
  const x = randInt(world.prng, 50, mapWidth - 50)
  const y = -30  // above map top

  const body = world.rapier.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(x, y)
  )
  world.rapier.createCollider(
    RAPIER.ColliderDesc.ball(CRATE_RADIUS)
      .setMass(0.5)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
    body,
  )

  const crate: Crate = {
    id: `crate-${crateSeq++}`,
    state: { t: 'Falling' },
    rapierBodyHandle: body.handle,
  }
  world.crates.set(crate.id, crate)
  return crate
}

export function collectCrate(crateId: string, playerId: string, world: World): void {
  const crate = world.crates.get(crateId)
  if (!crate || crate.state.t !== 'Falling' && crate.state.t !== 'Landed') return

  const weapon = pick(world.prng, WEAPONS)
  crate.state = { t: 'Collected', byPlayer: playerId }

  // Remove physics body
  const body = world.rapier.getRigidBody(crate.rapierBodyHandle)
  if (body) world.rapier.removeRigidBody(body)

  // Notify turn system
  onCrateCollected(world, playerId, weapon)

  // Synchronous cleanup — deterministic, no async side-effects
  world.crates.delete(crateId)
}
```

- [ ] **Step 2: Commit**

```bash
git add src/entities/crate.ts
git commit -m "feat: crate entity factory, spawn logic, collection and weapon assignment"
```

---

## Task 13: Weapons System

**Files:**
- Create: `src/entities/projectile.ts`
- Create: `src/entities/dynamite.ts`
- Create: `src/systems/weapons.ts`
- Create: `tests/systems/weapons.test.ts`

- [ ] **Step 1: Write failing tests**

`tests/systems/weapons.test.ts`:

```ts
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
```

- [ ] **Step 2: Run — expect FAIL**

```bash
npm test tests/systems/weapons.test.ts
```

- [ ] **Step 3: Implement projectile + dynamite factories**

`src/entities/projectile.ts`:

```ts
import RAPIER from '@dimforge/rapier2d-compat'
import type { Projectile } from '../core/types'
import type { World } from '../core/world'

let projSeq = 0

export function spawnProjectile(
  weapon: 'bazooka' | 'grenade',
  pos: { x: number; y: number },
  vel: { x: number; y: number },
  world: World,
): Projectile {
  const body = world.rapier.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y).setLinvel(vel.x, vel.y, true)
  )
  world.rapier.createCollider(
    RAPIER.ColliderDesc.ball(6)
      .setMass(0.1)
      .setRestitution(weapon === 'grenade' ? 0.6 : 0.1)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
    body,
  )
  const proj: Projectile = {
    id: `proj-${projSeq++}`,
    weapon,
    state: { t: 'Flying', fuseRemaining: weapon === 'grenade' ? 360 : null },
    rapierBodyHandle: body.handle,
  }
  world.projectiles.set(proj.id, proj)
  return proj
}
```

`src/entities/dynamite.ts`:

```ts
import type { Dynamite } from '../core/types'
import type { World } from '../core/world'
import type { Vec2 } from '../core/types'

let dynSeq = 0

export function placeDynamite(pos: Vec2, world: World): Dynamite {
  const dyn: Dynamite = {
    id: `dyn-${dynSeq++}`,
    state: { t: 'Placed', fuseRemaining: 600 },
    pos: { ...pos },
  }
  world.dynamites.set(dyn.id, dyn)
  return dyn
}
```

- [ ] **Step 4: Implement weapons system**

`src/systems/weapons.ts`:

```ts
import RAPIER from '@dimforge/rapier2d-compat'
import type { Vec2, Frog, Projectile, InputFrame, WeaponType } from '../core/types'
import type { World } from '../core/world'
import { spawnProjectile } from '../entities/projectile'
import { placeDynamite } from '../entities/dynamite'
import { onWeaponFired, onProjectileResolved } from './turns'
import { transitionPawn } from '../entities/frog'
import { MAX_GOLF_CHARGE_TICKS } from '../core/loop'

const BLAST_FORCE = 8
const MAX_DAMAGE = 50
const LAUNCH_SPEED = 600
const SHOTGUN_PELLETS = 5
const SHOTGUN_SPREAD = 0.15  // radians

/** Pure: decrement fuses, call explodeCb when fuse hits 0 */
export function tickFuses(
  projectiles: Projectile[],
  explodeCb: (id: string) => void,
): void {
  for (const proj of projectiles) {
    if (proj.state.t !== 'Flying') continue
    if (proj.state.fuseRemaining === null) continue
    proj.state.fuseRemaining--
    if (proj.state.fuseRemaining <= 0) {
      explodeCb(proj.id)
    }
  }
}

/** Pure: compute and apply explosion damage + mark frog dead if hp <= 0 */
export function explodeAt(
  pos: Vec2,
  radius: number,
  maxDamage: number,
  frogs: Frog[],
  frogPositions: Map<string, Vec2>,
  applyImpulseCb: (frogId: string, impulse: Vec2) => void,
): void {
  for (const frog of frogs) {
    if (frog.state.t === 'Dead') continue
    const fp = frogPositions.get(frog.id)
    if (!fp) continue
    const dx = fp.x - pos.x, dy = fp.y - pos.y
    const dist = Math.hypot(dx, dy)
    if (dist >= radius) continue
    const t = 1 - dist / radius
    frog.hp -= maxDamage * t
    const len = dist || 1
    applyImpulseCb(frog.id, { x: (dx / len) * BLAST_FORCE * t, y: (dy / len) * BLAST_FORCE * t })
    if (frog.hp <= 0) transitionPawn(frog, 'hpZero')
  }
}

export function runWeaponsSystem(world: World, inputs: Map<string, InputFrame>): void {
  const ts = world.turnState
  if (ts.t !== 'PlayerTurn') {
    tickFusesInWorld(world)
    return
  }

  const activeFrog = [...world.frogs.values()].find(f => f.playerId === ts.playerId)
  if (!activeFrog || activeFrog.state.t === 'Dead') { tickFusesInWorld(world); return }

  const input = inputs.get(ts.playerId)
  if (!input) { tickFusesInWorld(world); return }

  const phase = ts.phase
  if (phase.t === 'WeaponSelected' && input.fire && phase.chargeFrames === 0) {
    fireWeapon(activeFrog, phase.weapon, input, phase.chargeFrames, world)
  }

  tickFusesInWorld(world)
}

function fireWeapon(frog: Frog, weapon: WeaponType, input: InputFrame, chargeFrames: number, world: World): void {
  const body = world.rapier.getRigidBody(frog.rapierBodyHandle)
  const pos = body.translation()
  const angle = (input.aimAngle / 65536) * 2 * Math.PI

  switch (weapon) {
    case 'bazooka':
    case 'grenade': {
      const proj = spawnProjectile(weapon, pos, {
        x: Math.cos(angle) * LAUNCH_SPEED,
        y: Math.sin(angle) * LAUNCH_SPEED,
      }, world)
      onWeaponFired(world, null)  // resolveAtTick set dynamically on explosion
      break
    }
    case 'shotgun': {
      const frogs = [...world.frogs.values()]
      const positions = new Map(frogs.map(f => [f.id, world.rapier.getRigidBody(f.rapierBodyHandle).translation() as Vec2]))
      for (let i = 0; i < SHOTGUN_PELLETS; i++) {
        const pelletAngle = angle + (i - 2) * SHOTGUN_SPREAD
        const dir = { x: Math.cos(pelletAngle), y: Math.sin(pelletAngle) }
        const hit = world.rapier.castRay(new RAPIER.Ray(pos, dir), 400, true)
        if (hit && hit.collider) {
          const hitPos = { x: pos.x + dir.x * hit.timeOfImpact, y: pos.y + dir.y * hit.timeOfImpact }
          explodeAt(hitPos, 30, MAX_DAMAGE * 0.4, frogs, positions, (frogId, impulse) => {
            world.rapier.getRigidBody(world.frogs.get(frogId)!.rapierBodyHandle).applyImpulse(impulse, true)
          })
        }
      }
      onWeaponFired(world, world.tick + 5)
      break
    }
    case 'dynamite': {
      placeDynamite(pos, world)
      onWeaponFired(world, world.tick + 5)
      break
    }
    case 'golfclub': {
      const capped = Math.min(chargeFrames, MAX_GOLF_CHARGE_TICKS)
      const strength = capped / MAX_GOLF_CHARGE_TICKS
      const dir = { x: Math.cos(angle), y: Math.sin(angle) }
      for (const other of world.frogs.values()) {
        if (other.id === frog.id || other.state.t === 'Dead') continue
        const op = world.rapier.getRigidBody(other.rapierBodyHandle).translation()
        const dist = Math.hypot(op.x - pos.x, op.y - pos.y)
        if (dist < 40) {
          world.rapier.getRigidBody(other.rapierBodyHandle)
            .applyImpulse({ x: dir.x * BLAST_FORCE * 3 * strength, y: dir.y * BLAST_FORCE * 3 * strength }, true)
        }
      }
      onWeaponFired(world, world.tick + capped + 10)
      break
    }
  }
}

function tickFusesInWorld(world: World): void {
  const frogs = [...world.frogs.values()]
  const positions = new Map(frogs.map(f => [f.id, world.rapier.getRigidBody(f.rapierBodyHandle).translation() as Vec2]))

  tickFuses([...world.projectiles.values()], (projId) => {
    doExplodeProjectile(projId, world, frogs, positions)
  })

  for (const dyn of world.dynamites.values()) {
    if (dyn.state.t !== 'Placed') continue
    dyn.state.fuseRemaining--
    if (dyn.state.fuseRemaining <= 0) {
      dyn.state = { t: 'Exploded', tick: world.tick }
      explodeAt(dyn.pos, 120, MAX_DAMAGE * 1.5, frogs, positions, (id, impulse) => {
        world.rapier.getRigidBody(world.frogs.get(id)!.rapierBodyHandle).applyImpulse(impulse, true)
      })
    }
  }
}

function doExplodeProjectile(
  projId: string,
  world: World,
  frogs: Frog[],
  positions: Map<string, Vec2>,
): void {
  const proj = world.projectiles.get(projId)
  if (!proj || proj.state.t === 'Exploded') return
  const body = world.rapier.getRigidBody(proj.rapierBodyHandle)
  const pos = body.translation()
  proj.state = { t: 'Exploded', tick: world.tick }
  world.rapier.removeRigidBody(body)

  explodeAt(pos, 100, MAX_DAMAGE, frogs, positions, (id, impulse) => {
    const fb = world.frogs.get(id)
    if (fb) world.rapier.getRigidBody(fb.rapierBodyHandle).applyImpulse(impulse, true)
  })

  onProjectileResolved(world)
}
```

- [ ] **Step 5: Run tests — expect PASS**

```bash
npm test tests/systems/weapons.test.ts
```

- [ ] **Step 6: Commit**

```bash
git add src/entities/projectile.ts src/entities/dynamite.ts src/systems/weapons.ts tests/systems/weapons.test.ts
git commit -m "feat: weapons system — fuse tick-down, explodeAt, all 5 weapon types"
```

---

## Task 14: Collision Handling

**Files:**
- Create: `src/systems/collisions.ts`
- Create: `tests/systems/collisions.test.ts`

- [ ] **Step 1: Write failing tests**

`tests/systems/collisions.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { processCollisionEvents } from '../../src/systems/collisions'
import type { Frog, Crate, Projectile } from '../../src/core/types'

type CollisionEvent = { handle1: number; handle2: number; started: boolean }

const stubFrog = (handle: number, playerId = 'p1'): Frog => ({
  id: `f-${handle}`, playerId, hp: 100, state: { t: 'Idle' },
  weapon: null, rapierBodyHandle: handle, color: 0,
})

const stubCrate = (handle: number): Crate => ({
  id: `c-${handle}`, state: { t: 'Landed' }, rapierBodyHandle: handle,
})

const stubProjectile = (handle: number): Projectile => ({
  id: `pr-${handle}`, weapon: 'bazooka',
  state: { t: 'Flying', fuseRemaining: null },
  rapierBodyHandle: handle,
})

describe('processCollisionEvents', () => {
  it('crate + active frog during PlayerTurn/Moving -> calls onCrateCollect', () => {
    const frog = stubFrog(1)
    const crate = stubCrate(2)
    const events: CollisionEvent[] = [{ handle1: 1, handle2: 2, started: true }]
    const collected: string[] = []
    processCollisionEvents(events, [frog], [crate], [], [], {
      activeFrogId: 'f-1',
      onCrateCollect: (crateId) => collected.push(crateId),
      onProjectileExplode: () => {},
      turnPhase: 'Moving',
    })
    expect(collected).toContain('c-2')
  })

  it('crate + non-active frog -> does NOT collect', () => {
    const frog = stubFrog(1)
    const crate = stubCrate(2)
    const events: CollisionEvent[] = [{ handle1: 1, handle2: 2, started: true }]
    const collected: string[] = []
    processCollisionEvents(events, [frog], [crate], [], [], {
      activeFrogId: 'f-99',  // different frog is active
      onCrateCollect: (id) => collected.push(id),
      onProjectileExplode: () => {},
      turnPhase: 'Moving',
    })
    expect(collected).toHaveLength(0)
  })

  it('crate + active frog during Retreat phase -> does NOT collect', () => {
    const frog = stubFrog(1)
    const crate = stubCrate(2)
    const events: CollisionEvent[] = [{ handle1: 1, handle2: 2, started: true }]
    const collected: string[] = []
    processCollisionEvents(events, [frog], [crate], [], [], {
      activeFrogId: 'f-1',
      onCrateCollect: (id) => collected.push(id),
      onProjectileExplode: () => {},
      turnPhase: 'Retreat',
    })
    expect(collected).toHaveLength(0)
  })

  it('armed projectile + terrain -> calls onProjectileExplode', () => {
    const proj = stubProjectile(3)
    const events: CollisionEvent[] = [{ handle1: 3, handle2: 999, started: true }]
    const exploded: string[] = []
    processCollisionEvents(events, [], [], [proj], [], {
      activeFrogId: null,
      onCrateCollect: () => {},
      onProjectileExplode: (id) => exploded.push(id),
      turnPhase: 'Moving',
    })
    expect(exploded).toContain('pr-3')
  })

  it('unarmed grenade + terrain -> does NOT explode', () => {
    const proj: Projectile = {
      id: 'gr-1', weapon: 'grenade',
      state: { t: 'Flying', fuseRemaining: 100 },  // still armed
      rapierBodyHandle: 3,
    }
    const events: CollisionEvent[] = [{ handle1: 3, handle2: 999, started: true }]
    const exploded: string[] = []
    processCollisionEvents(events, [], [], [proj], [], {
      activeFrogId: null,
      onCrateCollect: () => {},
      onProjectileExplode: (id) => exploded.push(id),
      turnPhase: 'Moving',
    })
    expect(exploded).toHaveLength(0)
  })

  it('skips events involving dead frogs', () => {
    const frog = stubFrog(1)
    frog.state = { t: 'Dead' }
    const crate = stubCrate(2)
    const events: CollisionEvent[] = [{ handle1: 1, handle2: 2, started: true }]
    const collected: string[] = []
    processCollisionEvents(events, [frog], [crate], [], [], {
      activeFrogId: 'f-1',
      onCrateCollect: (id) => collected.push(id),
      onProjectileExplode: () => {},
      turnPhase: 'Moving',
    })
    expect(collected).toHaveLength(0)
  })
})
```

- [ ] **Step 2: Run — expect FAIL**

```bash
npm test tests/systems/collisions.test.ts
```

- [ ] **Step 3: Implement collision handler**

`src/systems/collisions.ts`:

```ts
import type { Frog, Crate, Projectile, Dynamite } from '../core/types'
import type { World } from '../core/world'
import { collectCrate } from '../entities/crate'

type CollisionEvent = { handle1: number; handle2: number; started: boolean }

type CollisionContext = {
  activeFrogId: string | null
  onCrateCollect: (crateId: string) => void
  onProjectileExplode: (projId: string) => void
  turnPhase: 'Moving' | 'WeaponSelected' | 'Fired' | 'Retreat' | 'other'
}

export function processCollisionEvents(
  events: CollisionEvent[],
  frogs: Frog[],
  crates: Crate[],
  projectiles: Projectile[],
  dynamites: Dynamite[],
  ctx: CollisionContext,
): void {
  const frogByHandle = new Map(frogs.map(f => [f.rapierBodyHandle, f]))
  const crateByHandle = new Map(crates.map(c => [c.rapierBodyHandle, c]))
  const projByHandle = new Map(projectiles.map(p => [p.rapierBodyHandle, p]))

  for (const ev of events) {
    if (!ev.started) continue

    const handles = [ev.handle1, ev.handle2]

    // --- Crate collection ---
    for (const [crateHandle, crate] of crateByHandle) {
      if (!handles.includes(crateHandle)) continue
      if (crate.state.t !== 'Falling' && crate.state.t !== 'Landed') continue

      const otherHandle = handles.find(h => h !== crateHandle)
      const frog = otherHandle !== undefined ? frogByHandle.get(otherHandle) : undefined
      if (!frog) continue
      if (frog.state.t === 'Dead') continue
      if (frog.id !== ctx.activeFrogId) continue
      if (ctx.turnPhase !== 'Moving' && ctx.turnPhase !== 'WeaponSelected') continue

      ctx.onCrateCollect(crate.id)
      break
    }

    // --- Projectile explosion ---
    for (const [projHandle, proj] of projByHandle) {
      if (!handles.includes(projHandle)) continue
      if (proj.state.t !== 'Flying') continue

      // Bazooka: explode on any contact (fuseRemaining null)
      // Grenade: explode only when fuse <= 0
      const fuse = proj.state.fuseRemaining
      if (fuse !== null && fuse > 0) continue

      // Check the other body is not another projectile (skip proj-proj)
      const otherHandle = handles.find(h => h !== projHandle)
      if (otherHandle !== undefined && projByHandle.has(otherHandle)) continue

      // If hit a dead frog, skip
      const hitFrog = otherHandle !== undefined ? frogByHandle.get(otherHandle) : undefined
      if (hitFrog && hitFrog.state.t === 'Dead') continue

      ctx.onProjectileExplode(proj.id)
      break
    }
  }
}

export function handleCollisions(world: World): void {
  const ts = world.turnState
  const activeFrogId = ts.t === 'PlayerTurn' || ts.t === 'Retreat'
    ? ([...world.frogs.values()].find(f => f.playerId === (ts as any).playerId)?.id ?? null)
    : null

  const turnPhase: CollisionContext['turnPhase'] =
    ts.t === 'PlayerTurn'
      ? ts.phase.t === 'Moving' ? 'Moving'
        : ts.phase.t === 'WeaponSelected' ? 'WeaponSelected'
        : 'Fired'
      : ts.t === 'Retreat' ? 'Retreat'
      : 'other'

  const events: { handle1: number; handle2: number; started: boolean }[] = []
  world.eventQueue.drainCollisionEvents((h1, h2, started) => {
    events.push({ handle1: h1, handle2: h2, started })
  })

  processCollisionEvents(
    events,
    [...world.frogs.values()],
    [...world.crates.values()],
    [...world.projectiles.values()],
    [...world.dynamites.values()],
    {
      activeFrogId,
      turnPhase,
      onCrateCollect: (crateId) => {
        const frog = activeFrogId ? world.frogs.get(activeFrogId) : null
        if (frog) collectCrate(crateId, frog.playerId, world)
      },
      onProjectileExplode: (projId) => {
        // weapons system handles actual explosion; mark for it
        const proj = world.projectiles.get(projId)
        if (proj && proj.state.t === 'Flying') {
          // Set fuse to 0 so weapons tickFuses explodes it this tick
          proj.state.fuseRemaining = 0
        }
      },
    },
  )
}
```

- [ ] **Step 4: Run tests — expect PASS**

```bash
npm test tests/systems/collisions.test.ts
```

- [ ] **Step 5: Commit**

```bash
git add src/systems/collisions.ts tests/systems/collisions.test.ts
git commit -m "feat: collision handler — crate collection rules, projectile explosion trigger"
```

---

## Task 15: Physics System + HUD + Effects

**Files:**
- Create: `src/systems/physics.ts`
- Create: `src/render/hud-gfx.ts`
- Create: `src/render/effects-gfx.ts`
- Create: `src/ui/hud.ts`

- [ ] **Step 1: Physics system**

`src/systems/physics.ts`:

```ts
import type { World } from '../core/world'
import type { InputFrame } from '../core/types'
import { handleCollisions } from './collisions'

export function runPhysicsSystem(world: World, _inputs: Map<string, InputFrame>): void {
  world.rapier.step(world.eventQueue)
  handleCollisions(world)

  // Sync Rapier sleep state → check for ResolvingPhysics completion
  // (handled in turns system via rapier body sleep checks)
}
```

- [ ] **Step 2: HUD graphics**

`src/render/hud-gfx.ts`:

```ts
import * as PIXI from 'pixi.js'
import type { Frog, TurnState } from '../core/types'

export type HudGfx = {
  root: PIXI.Container
  healthBars: Map<string, PIXI.Container>
  timerText: PIXI.Text
  weaponBadge: PIXI.Text
  retreatBanner: PIXI.Text
}

export function createHudGfx(parent: PIXI.Container): HudGfx {
  const root = new PIXI.Container()
  parent.addChild(root)

  const timerText = new PIXI.Text('30', { fontSize: 28, fill: 0xffffff, fontWeight: 'bold' })
  timerText.anchor.set(0.5, 0)
  root.addChild(timerText)

  const weaponBadge = new PIXI.Text('', { fontSize: 16, fill: 0xffdd00 })
  weaponBadge.anchor.set(1, 1)
  root.addChild(weaponBadge)

  const retreatBanner = new PIXI.Text('RETREAT', { fontSize: 32, fill: 0xff4444, fontWeight: 'bold' })
  retreatBanner.anchor.set(0.5, 0.5)
  retreatBanner.visible = false
  root.addChild(retreatBanner)

  return { root, healthBars: new Map(), timerText, weaponBadge, retreatBanner }
}

export function updateHud(
  hud: HudGfx,
  frogs: Map<string, Frog>,
  turnState: TurnState,
  screenW: number,
  screenH: number,
): void {
  // Timer
  hud.timerText.x = screenW / 2
  hud.timerText.y = 10

  if (turnState.t === 'PlayerTurn') {
    const secs = Math.ceil(turnState.ticksRemaining / 120)
    hud.timerText.text = String(secs)
    hud.timerText.style.fill = secs <= 10 ? 0xff4444 : 0xffffff

    const phase = turnState.phase
    if (phase.t === 'WeaponSelected' || phase.t === 'Fired') {
      hud.weaponBadge.text = phase.t === 'WeaponSelected' ? phase.weapon.toUpperCase() : ''
      hud.weaponBadge.visible = true
    } else {
      hud.weaponBadge.visible = false
    }
  } else {
    hud.timerText.text = ''
    hud.weaponBadge.visible = false
  }

  hud.weaponBadge.x = screenW - 16
  hud.weaponBadge.y = screenH - 16

  hud.retreatBanner.visible = turnState.t === 'Retreat'
  hud.retreatBanner.x = screenW / 2
  hud.retreatBanner.y = screenH / 2 - 60

  // Health bars (one per player, top row)
  const frogArr = [...frogs.values()]
  frogArr.forEach((frog, i) => {
    let bar = hud.healthBars.get(frog.id)
    if (!bar) {
      bar = createHealthBar(frog.color)
      hud.root.addChild(bar)
      hud.healthBars.set(frog.id, bar)
    }
    const barW = Math.min(120, (screenW - 20) / frogArr.length - 10)
    bar.x = 10 + i * (barW + 8)
    bar.y = 10
    updateHealthBar(bar, frog.hp, barW,
      turnState.t === 'PlayerTurn' && frog.playerId === turnState.playerId)
  })
}

function createHealthBar(color: number): PIXI.Container {
  const c = new PIXI.Container()
  const bg = new PIXI.Graphics()
  bg.beginFill(0x333333); bg.drawRect(0, 0, 120, 14); bg.endFill()
  const fill = new PIXI.Graphics()
  fill.name = 'fill'
  const label = new PIXI.Text('100', { fontSize: 10, fill: 0xffffff })
  label.name = 'label'
  c.addChild(bg, fill, label)
  return c
}

function updateHealthBar(bar: PIXI.Container, hp: number, barW: number, active: boolean): void {
  const fill = bar.getChildByName('fill') as PIXI.Graphics
  fill.clear()
  const pct = Math.max(0, hp / 100)
  const col = pct > 0.5 ? 0x2ecc71 : pct > 0.25 ? 0xf39c12 : 0xe74c3c
  fill.beginFill(col); fill.drawRect(0, 0, barW * pct, 14); fill.endFill()
  ;(bar.getChildByName('label') as PIXI.Text).text = String(Math.max(0, Math.round(hp)))
  bar.alpha = active ? 1.0 : 0.7
}
```

- [ ] **Step 3: Effects**

`src/render/effects-gfx.ts`:

```ts
import * as PIXI from 'pixi.js'
import type { Vec2 } from '../core/types'

type DamageNumber = {
  text: PIXI.Text
  vy: number
  life: number
}

const pool: DamageNumber[] = []
const active: DamageNumber[] = []

export function spawnDamageNumber(parent: PIXI.Container, pos: Vec2, damage: number): void {
  let dn = pool.pop()
  if (!dn) {
    dn = { text: new PIXI.Text('', { fontSize: 16, fill: 0xffffff, fontWeight: 'bold' }), vy: 0, life: 0 }
  }
  dn.text.text = `-${Math.round(damage)}`
  dn.text.x = pos.x
  dn.text.y = pos.y
  dn.text.alpha = 1
  dn.vy = -2
  dn.life = 40
  parent.addChild(dn.text)
  active.push(dn)
}

type ExplosionOverlay = { g: PIXI.Graphics; radius: number; maxRadius: number; life: number }
const explosions: ExplosionOverlay[] = []

export function spawnExplosion(parent: PIXI.Container, pos: Vec2, radius: number): void {
  const g = new PIXI.Graphics()
  g.x = pos.x; g.y = pos.y
  parent.addChild(g)
  explosions.push({ g, radius: 0, maxRadius: radius, life: 20 })
}

export function updateEffects(): void {
  for (let i = active.length - 1; i >= 0; i--) {
    const dn = active[i]
    dn.text.y += dn.vy
    dn.text.alpha = dn.life / 40
    dn.life--
    if (dn.life <= 0) {
      dn.text.parent?.removeChild(dn.text)
      active.splice(i, 1)
      pool.push(dn)
    }
  }
  for (let i = explosions.length - 1; i >= 0; i--) {
    const ex = explosions[i]
    ex.radius = ex.maxRadius * (1 - ex.life / 20)
    ex.g.clear()
    ex.g.lineStyle(2, 0xff8800, ex.life / 20)
    ex.g.drawCircle(0, 0, ex.radius)
    ex.life--
    if (ex.life <= 0) {
      ex.g.parent?.removeChild(ex.g)
      explosions.splice(i, 1)
    }
  }
}
```

- [ ] **Step 4: Commit**

```bash
git add src/systems/physics.ts src/render/hud-gfx.ts src/render/effects-gfx.ts
git commit -m "feat: physics system, HUD graphics, explosion/damage number effects"
```

---

## Task 16: MVP Map Asset + Local Input

**Files:**
- Create: `public/maps/dome.png` (drawn manually or with canvas script)
- Create: `public/maps/dome.json`
- Create: `src/systems/input.ts`

- [ ] **Step 1: Create dome map**

Use any image editor (or the browser canvas) to create a ~1200×700px PNG.
The map should be a bowl/dome shape: solid ground forming a curved floor and two walls, open at the top.
Save as `public/maps/dome.png`.

`public/maps/dome.json`:

```json
{
  "name": "Dome",
  "image": "/maps/dome.png",
  "gravity": 600
}
```

Note: `gravity` in pixel units/s², tuned to feel right at the map scale.

- [ ] **Step 2: Local input system**

`src/systems/input.ts`:

```ts
import type { InputFrame } from '../core/types'
import { EMPTY_INPUT } from '../core/types'

export type PlayerKeyMap = {
  left: string; right: string; jump: string
  fire: string; release: string
  elongate: string; contract: string
}

export const DEFAULT_KEYS: PlayerKeyMap = {
  left: 'ArrowLeft', right: 'ArrowRight', jump: 'ArrowUp',
  fire: 'z', release: 'x', elongate: 'ArrowUp', contract: 'ArrowDown',
}

const held = new Set<string>()

export function initInputListeners(): void {
  window.addEventListener('keydown', e => { held.add(e.key); e.preventDefault() })
  window.addEventListener('keyup', e => held.delete(e.key))
}

export function captureInput(
  keyMap: PlayerKeyMap,
  aimAngle: number,
  forfeit = false,
): InputFrame {
  return {
    left: held.has(keyMap.left),
    right: held.has(keyMap.right),
    jump: held.has(keyMap.jump),
    fire: held.has(keyMap.fire),
    release: held.has(keyMap.release),
    aimAngle: Math.round((aimAngle / (2 * Math.PI)) * 65536) % 65536,
    elongate: held.has(keyMap.elongate),
    contract: held.has(keyMap.contract),
    forfeit,
  }
}

export function getMouseAimAngle(
  mouseX: number, mouseY: number,
  frogScreenX: number, frogScreenY: number,
): number {
  return Math.atan2(mouseY - frogScreenY, mouseX - frogScreenX)
}
```

- [ ] **Step 3: Commit**

```bash
git add public/maps/dome.png public/maps/dome.json src/systems/input.ts
git commit -m "feat: dome map asset, map metadata, local keyboard input capture"
```

---

## Task 17: Local Integration (Offline Playable)

**Files:**
- Create: `src/main.ts` (full rewrite — wire everything together)

This task wires all systems into a running game loop with two local players sharing a keyboard. It is the first "playable" milestone.

- [ ] **Step 1: Write main.ts**

`src/main.ts`:

```ts
import RAPIER from '@dimforge/rapier2d-compat'
import { createWorld, initRapier } from './core/world'
import { startLoop } from './core/loop'
import { makePrng } from './core/prng'
import { loadMap } from './maps/loader'
import { createFrog } from './entities/frog'
import { createPixiApp, createViewport, createCamera } from './render/pixi-setup'
import { syncRender } from './systems/render'
import { updateAnimation, registerFrogGfx } from './systems/animation'
import { createFrogGfx } from './render/frog-gfx'
import { updateTongue } from './systems/tongue'
import { runWeaponsSystem } from './systems/weapons'
import { runPhysicsSystem } from './systems/physics'
import { runTurnSystem, startPlayerTurn } from './systems/turns'
import { spawnCrate } from './entities/crate'
import { createHudGfx, updateHud } from './render/hud-gfx'
import { updateEffects } from './render/effects-gfx'
import { initInputListeners, captureInput, DEFAULT_KEYS, getMouseAimAngle } from './systems/input'
import type { InputFrame } from './core/types'
import * as PIXI from 'pixi.js'

async function main() {
  await initRapier()

  const canvas = document.getElementById('canvas') as HTMLCanvasElement
  const app = createPixiApp(canvas)
  const vp = createViewport(app)
  const hud = createHudGfx(vp.hud)

  const mapMeta = await fetch('/maps/dome.json').then(r => r.json())
  const prng = makePrng(Date.now())
  const playerOrder = ['p1', 'p2']
  const world = createWorld(mapMeta.gravity ?? 600, playerOrder, prng)

  const loadedMap = await loadMap(mapMeta, world.rapier)

  // Add terrain sprite
  const terrainTex = PIXI.Texture.from(mapMeta.image)
  const terrainSprite = new PIXI.Sprite(terrainTex)
  vp.layers[0].addChild(terrainSprite)

  const cam = createCamera(loadedMap.widthPx, loadedMap.heightPx)

  // Spawn frogs
  const spawns = loadedMap.spawnCandidates
  const frogIds: string[] = []
  for (let i = 0; i < playerOrder.length; i++) {
    const spawn = spawns[i % spawns.length]
    const frog = createFrog(`frog-${i}`, playerOrder[i], i, spawn, world.rapier)
    world.frogs.set(frog.id, frog)
    frogIds.push(frog.id)

    const gfx = createFrogGfx(frog.color)
    vp.layers[4].addChild(gfx.root)
    registerFrogGfx(frog.id, gfx)
  }

  world.turnState = startPlayerTurn(playerOrder[0])
  spawnCrate(world, loadedMap.widthPx)

  initInputListeners()

  let mouseX = 0, mouseY = 0
  canvas.addEventListener('mousemove', e => { mouseX = e.clientX; mouseY = e.clientY })

  // Two local players share the keyboard with the same keys (demo mode)
  // In networked mode this is replaced by lockstep inputs
  function getLocalInputs(tick: number): Map<string, InputFrame> | null {
    const ts = world.turnState
    const activePlayerId = ts.t === 'PlayerTurn' ? ts.playerId
      : ts.t === 'Retreat' ? ts.playerId : null

    const allInputs = new Map<string, InputFrame>()
    for (const pid of playerOrder) {
      if (pid === activePlayerId) {
        const activeFrog = [...world.frogs.values()].find(f => f.playerId === pid)
        const frogScreenX = activeFrog
          ? (world.rapier.getRigidBody(activeFrog.rapierBodyHandle).translation().x * cam.zoom + vp.layers[0].parent.x)
          : mouseX
        const angle = getMouseAimAngle(mouseX, mouseY, frogScreenX, mouseY)
        allInputs.set(pid, captureInput(DEFAULT_KEYS, angle))
      } else {
        allInputs.set(pid, { left:false, right:false, jump:false, fire:false, release:false, aimAngle:0, elongate:false, contract:false, forfeit:false })
      }
    }
    return allInputs
  }

  const systems = [
    (w: typeof world, inputs: Map<string, InputFrame>) => {
      for (const frog of w.frogs.values()) {
        const input = inputs.get(frog.playerId)
        if (input) updateTongue(frog, input, w)
      }
    },
    runWeaponsSystem,
    runPhysicsSystem,
    runTurnSystem,
  ]

  const stop = startLoop({
    world,
    systems,
    getInputs: getLocalInputs,
    onStall: () => {},
    render: (alpha) => {
      syncRender(world, vp, cam)
      updateAnimation(world)
      updateEffects()
      const sw = app.renderer.width / app.renderer.resolution
      const sh = app.renderer.height / app.renderer.resolution
      updateHud(hud, world.frogs, world.turnState, sw, sh)
    },
  })

  // Hook per-turn crate spawning: after each ResolvingPhysics→PlayerTurn transition
  // the turns system calls startPlayerTurn — we detect the transition by watching
  // turnState changes between ticks. Wrap the turns system to intercept:
  let prevTurnPlayerId: string | null = null
  systems.push((_w) => {
    const ts = _w.turnState
    if (ts.t === 'PlayerTurn' && ts.playerId !== prevTurnPlayerId) {
      prevTurnPlayerId = ts.playerId
      spawnCrate(_w, loadedMap.widthPx)
    }
  })
}

main().catch(console.error)
```

Also update `index.html` to have a canvas:

```html
<!DOCTYPE html>
<html>
  <head><title>Rebate Attack Force 4</title><style>body{margin:0;overflow:hidden}</style></head>
  <body><canvas id="canvas"></canvas><script type="module" src="/src/main.ts"></script></body>
</html>
```

- [ ] **Step 2: Run dev server and verify manually**

```bash
npm run dev
```

Expected: Two frogs appear on the dome map. Arrow keys swing tongue, Z fires, X releases.

- [ ] **Step 3: Commit**

```bash
git add src/main.ts index.html
git commit -m "feat: local integration — offline playable with two keyboard players"
```

---

## Task 18: Partykit Server

**Files:**
- Create: `party/server.ts`

- [ ] **Step 1: Install Partykit**

```bash
npm install partykit --save-dev
```

Add to `package.json`:

```json
{
  "scripts": {
    "party:dev": "partykit dev",
    "party:deploy": "partykit deploy"
  },
  "partykit": {
    "name": "cba-game",
    "main": "party/server.ts"
  }
}
```

- [ ] **Step 2: Implement relay server with host enforcement**

`party/server.ts`:

```ts
import type * as Party from 'partykit/server'

export default class Server implements Party.Server {
  private hostConnectionId: string | null = null

  constructor(readonly room: Party.Room) {}

  onConnect(conn: Party.Connection): void {
    const isHost = this.hostConnectionId === null
    if (isHost) this.hostConnectionId = conn.id

    // Send welcome to the new connection
    conn.send(JSON.stringify({
      t: 'welcome',
      hostId: this.hostConnectionId,
      yourId: conn.id,
    }))

    // Broadcast join event to others
    this.room.broadcast(
      JSON.stringify({ t: 'peerJoined', peerId: conn.id }),
      [conn.id],
    )
  }

  onMessage(message: string, sender: Party.Connection): void {
    let msg: { t: string }
    try { msg = JSON.parse(message) } catch { return }

    // Only host may send start/restart
    if (msg.t === 'start' || msg.t === 'restart') {
      if (sender.id !== this.hostConnectionId) return
    }

    // Relay to all other connections
    this.room.broadcast(message, [sender.id])
  }

  onClose(conn: Party.Connection): void {
    this.room.broadcast(JSON.stringify({ t: 'peerLeft', peerId: conn.id }), [conn.id])
    if (conn.id === this.hostConnectionId) {
      // Transfer host to next connection if any
      const next = [...this.room.getConnections()][0]
      this.hostConnectionId = next?.id ?? null
      if (next) {
        this.room.broadcast(JSON.stringify({ t: 'hostChanged', hostId: this.hostConnectionId }))
      }
    }
  }
}
```

- [ ] **Step 3: Verify server starts**

```bash
npm run party:dev
```

Expected: Partykit dev server starts on localhost:1999.

- [ ] **Step 4: Commit**

```bash
git add party/server.ts package.json
git commit -m "feat: Partykit relay server with host enforcement and join/leave events"
```

---

## Task 19: Lockstep Client + Network System

**Files:**
- Create: `src/net/party.ts`
- Create: `src/net/lockstep.ts`
- Create: `tests/net/lockstep.test.ts`
- Create: `src/systems/network.ts`

- [ ] **Step 1: Write failing lockstep tests**

`tests/net/lockstep.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { createLockstepBuffer, addInputFrame, getInputsForTick, markPlayerDisconnected } from '../../src/net/lockstep'
import type { InputFrame } from '../../src/core/types'
import { EMPTY_INPUT } from '../../src/core/types'

const frame = (fire = false): InputFrame => ({ ...EMPTY_INPUT, fire })

describe('createLockstepBuffer', () => {
  it('returns null for tick 0 before any frames added', () => {
    const buf = createLockstepBuffer(['p1', 'p2'])
    expect(getInputsForTick(buf, 0)).toBeNull()
  })
})

describe('addInputFrame + getInputsForTick', () => {
  it('returns inputs once all players have submitted for a tick', () => {
    const buf = createLockstepBuffer(['p1', 'p2'])
    addInputFrame(buf, 'p1', 0, frame(true))
    expect(getInputsForTick(buf, 0)).toBeNull()  // p2 not yet submitted
    addInputFrame(buf, 'p2', 0, frame(false))
    const result = getInputsForTick(buf, 0)
    expect(result).not.toBeNull()
    expect(result!.get('p1')!.fire).toBe(true)
    expect(result!.get('p2')!.fire).toBe(false)
  })

  it('returns null for a future tick even if one player submitted', () => {
    const buf = createLockstepBuffer(['p1', 'p2'])
    addInputFrame(buf, 'p1', 5, frame())
    expect(getInputsForTick(buf, 5)).toBeNull()
  })
})

describe('markPlayerDisconnected', () => {
  it('after marking p2 disconnected, tick resolves with only p1', () => {
    const buf = createLockstepBuffer(['p1', 'p2'])
    markPlayerDisconnected(buf, 'p2')
    addInputFrame(buf, 'p1', 0, frame(true))
    const result = getInputsForTick(buf, 0)
    expect(result).not.toBeNull()
    expect(result!.has('p2')).toBe(false)
  })

  it('disconnected player gets empty input in returned map', () => {
    const buf = createLockstepBuffer(['p1', 'p2'])
    addInputFrame(buf, 'p1', 0, frame())
    addInputFrame(buf, 'p2', 0, frame())
    markPlayerDisconnected(buf, 'p2')
    // p2 is already in for tick 0, but future ticks should not require p2
    const buf2 = createLockstepBuffer(['p1', 'p2'])
    markPlayerDisconnected(buf2, 'p2')
    addInputFrame(buf2, 'p1', 1, frame())
    expect(getInputsForTick(buf2, 1)).not.toBeNull()
  })
})
```

- [ ] **Step 2: Run — expect FAIL**

```bash
npm test tests/net/lockstep.test.ts
```

- [ ] **Step 3: Implement lockstep buffer**

`src/net/lockstep.ts`:

```ts
import type { InputFrame } from '../core/types'
import { EMPTY_INPUT } from '../core/types'

export type LockstepBuffer = {
  playerOrder: string[]
  disconnected: Set<string>
  buffer: Map<number, Map<string, InputFrame>>
}

export function createLockstepBuffer(playerOrder: string[]): LockstepBuffer {
  return { playerOrder: [...playerOrder], disconnected: new Set(), buffer: new Map() }
}

export function addInputFrame(buf: LockstepBuffer, playerId: string, tick: number, frame: InputFrame): void {
  if (!buf.buffer.has(tick)) buf.buffer.set(tick, new Map())
  buf.buffer.get(tick)!.set(playerId, frame)
}

export function getInputsForTick(buf: LockstepBuffer, tick: number): Map<string, InputFrame> | null {
  const required = buf.playerOrder.filter(id => !buf.disconnected.has(id))
  const tickMap = buf.buffer.get(tick)
  if (!tickMap) return null

  for (const id of required) {
    if (!tickMap.has(id)) return null
  }

  const result = new Map<string, InputFrame>()
  for (const id of required) result.set(id, tickMap.get(id)!)
  return result
}

export function markPlayerDisconnected(buf: LockstepBuffer, playerId: string): void {
  buf.disconnected.add(playerId)
}

export function pruneOldTicks(buf: LockstepBuffer, beforeTick: number): void {
  for (const tick of buf.buffer.keys()) {
    if (tick < beforeTick) buf.buffer.delete(tick)
  }
}
```

- [ ] **Step 4: Run tests — expect PASS**

```bash
npm test tests/net/lockstep.test.ts
```

- [ ] **Step 5: Implement Partykit client**

`src/net/party.ts`:

```ts
import PartySocket from 'partysocket'
import type { Msg, InputFrame } from '../core/types'
import type { LockstepBuffer } from './lockstep'
import { addInputFrame, markPlayerDisconnected } from './lockstep'

export type RoomState = {
  socket: PartySocket
  hostId: string | null
  myId: string | null
  playerOrder: string[]
  players: Map<string, { name: string; ready: boolean }>
  onStart: (seed: number, map: string, playerOrder: string[]) => void
  onRestart: (seed: number) => void
}

export function connectToRoom(
  roomCode: string,
  onStart: RoomState['onStart'],
  onRestart: RoomState['onRestart'],
  buf: LockstepBuffer | null,
): RoomState {
  const socket = new PartySocket({ host: location.host, room: roomCode })
  const state: RoomState = {
    socket, hostId: null, myId: null, playerOrder: [], players: new Map(), onStart, onRestart,
  }

  socket.addEventListener('message', (ev) => {
    const msg: Msg = JSON.parse(ev.data)
    switch (msg.t) {
      case 'welcome':
        state.hostId = msg.hostId
        state.myId = msg.yourId
        break
      case 'start':
        state.playerOrder = msg.playerOrder
        state.onStart(msg.seed, msg.map, msg.playerOrder)
        break
      case 'restart':
        state.onRestart(msg.seed)
        break
      case 'input':
        if (buf) addInputFrame(buf, msg.playerId, msg.tick, msg.frame)
        break
    }
  })

  socket.addEventListener('close', () => {
    if (buf && state.myId) markPlayerDisconnected(buf, state.myId)
  })

  return state
}

export function sendInput(state: RoomState, playerId: string, tick: number, frame: InputFrame): void {
  state.socket.send(JSON.stringify({ t: 'input', tick, playerId, frame }))
}

export function sendReady(state: RoomState, name: string): void {
  state.socket.send(JSON.stringify({ t: 'ready', name }))
}

export function sendStart(state: RoomState, seed: number, map: string, playerOrder: string[]): void {
  if (state.myId !== state.hostId) return
  state.socket.send(JSON.stringify({ t: 'start', seed, map, playerOrder }))
}

export function sendRestart(state: RoomState, seed: number): void {
  if (state.myId !== state.hostId) return
  state.socket.send(JSON.stringify({ t: 'restart', seed }))
}
```

- [ ] **Step 6: Commit**

```bash
git add src/net/lockstep.ts tests/net/lockstep.test.ts src/net/party.ts
git commit -m "feat: lockstep input buffer with disconnect handling, Partykit client"
```

---

## Task 20: Lobby UI + Full Network Integration

**Files:**
- Create: `src/ui/lobby.ts`
- Modify: `src/main.ts` — replace local input with networked lockstep

- [ ] **Step 1: Lobby screen**

`src/ui/lobby.ts`:

```ts
import type { RoomState } from '../net/party'
import { sendReady, sendStart } from '../net/party'

export function showLobby(onGameStart: (seed: number, map: string, playerOrder: string[]) => void): void {
  const div = document.createElement('div')
  div.id = 'lobby'
  div.style.cssText = 'position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#1a1a2e;color:white;font-family:monospace;gap:16px'

  div.innerHTML = `
    <h1 style="font-size:2rem;margin:0">Rebate Attack Force 4</h1>
    <div id="lobby-create-join" style="display:flex;gap:12px">
      <button id="btn-create" style="padding:12px 24px;font-size:1rem;cursor:pointer">Create Game</button>
      <input id="input-code" placeholder="Room code" style="padding:12px;font-size:1rem;width:120px;text-transform:uppercase">
      <button id="btn-join" style="padding:12px 24px;font-size:1rem;cursor:pointer">Join</button>
    </div>
    <div id="lobby-room" style="display:none;text-align:center">
      <div id="room-code-display" style="font-size:1.5rem;letter-spacing:4px;margin:8px 0"></div>
      <div id="player-list" style="margin:12px 0;min-height:60px"></div>
      <input id="player-name" placeholder="Your name" style="padding:8px;font-size:1rem">
      <button id="btn-ready" style="padding:8px 16px;font-size:1rem;cursor:pointer;margin-left:8px">Ready</button>
      <button id="btn-start" style="padding:8px 16px;font-size:1rem;cursor:pointer;margin-left:8px;display:none">Start Game</button>
    </div>
  `
  document.body.appendChild(div)

  let roomState: RoomState | null = null

  document.getElementById('btn-create')!.onclick = () => {
    const code = Math.random().toString(36).slice(2, 8).toUpperCase()
    showRoomUI(code)
  }

  document.getElementById('btn-join')!.onclick = () => {
    const code = (document.getElementById('input-code') as HTMLInputElement).value.trim().toUpperCase()
    if (code.length >= 4) showRoomUI(code)
  }

  function showRoomUI(code: string): void {
    document.getElementById('lobby-create-join')!.style.display = 'none'
    document.getElementById('lobby-room')!.style.display = 'block'
    document.getElementById('room-code-display')!.textContent = `Room: ${code}`

    import('../net/party').then(({ connectToRoom }) => {
    roomState = connectToRoom(code, (seed, map, playerOrder) => {
      div.remove()
      onGameStart(seed, map, playerOrder)
    }, (seed) => {
      // restart handled in game
    }, null)

    document.getElementById('btn-start')!.onclick = () => {
      if (roomState) {
        const seed = crypto.getRandomValues(new Uint32Array(1))[0]
        sendStart(roomState, seed, 'dome', roomState.playerOrder)
      }
    }
    document.getElementById('btn-ready')!.onclick = () => {
      const name = (document.getElementById('player-name') as HTMLInputElement).value.trim() || 'Frog'
      if (roomState) {
        sendReady(roomState, name)
        document.getElementById('btn-start')!.style.display = roomState.myId === roomState.hostId ? '' : 'none'
      }
    }
  }
}
```

- [ ] **Step 2: Update main.ts for networked mode**

Add an `?online` query param check to `main.ts` — if present, show lobby and use lockstep; otherwise use local input. The key change in `main.ts`:

```ts
// After imports, at top of main():
const isOnline = new URLSearchParams(location.search).has('online')

if (isOnline) {
  // Show lobby, get seed + playerOrder from server, then init world
  const { showLobby } = await import('./ui/lobby')
  showLobby(async (seed, map, playerOrder) => {
    const prng = makePrng(seed)
    // ... init world, frogs, loop with lockstep inputs
  })
  return
}
// Otherwise fall through to local mode
```

For the lockstep network path, replace `getLocalInputs` with:

```ts
function getNetworkInputs(tick: number): Map<string, InputFrame> | null {
  // Add local player's frame for this tick
  const localInput = captureInput(DEFAULT_KEYS, localAimAngle)
  addInputFrame(lockstepBuf, myPlayerId, tick, localInput)
  sendInput(roomState, tick, localInput)
  return getInputsForTick(lockstepBuf, tick)
}
```

- [ ] **Step 3: Run full integration test**

```bash
npm run dev        # in one terminal
npm run party:dev  # in another terminal
```

Open `http://localhost:5173?online` in two browser tabs. Create a game in one, join in the other. Verify:
- Both frogs appear
- Inputs are synchronized
- Turn timer advances for all players
- Weapons affect both clients identically

- [ ] **Step 4: Run all tests**

```bash
npm test
```

Expected: all tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/ui/lobby.ts src/main.ts
git commit -m "feat: lobby UI, Partykit + lockstep integration, online mode via ?online param"
```

---

## All Tasks Summary

| # | Task | Key output |
|---|------|-----------|
| 1 | Scaffolding | Vite + TS + Pixi + Rapier + Vitest running |
| 2 | Core types | All TypeScript types for entities, state machines, messages |
| 3 | PRNG | Seeded mulberry32, tested |
| 4 | Marching squares | Integer-only contour extraction, tested |
| 5 | Map loader | PNG → Rapier polylines |
| 6 | World + loop | Rapier world factory, 120Hz fixed-tick loop |
| 7 | Frog entity | Factory, PawnState transitions, tested |
| 8 | Tongue system | Tip travel, bungee, wrap points, swing, tested |
| 9 | Pixi + camera | Layered viewport, camera tracking, position sync |
| 10 | Animation | Squash/stretch, eye tracking, tongue polyline |
| 11 | Turns | TurnState machine, timer, rotation, forfeit, tested |
| 12 | Crates | Factory, spawning, collection |
| 13 | Weapons | All 5 weapons, fuse tick-down, explodeAt, tested |
| 14 | Collisions | Crate pickup rules, projectile triggers, tested |
| 15 | HUD + effects | Health bars, timer, damage numbers, explosion overlays |
| 16 | Map + input | Dome PNG, JSON metadata, keyboard input capture |
| 17 | Local integration | **Offline playable milestone** |
| 18 | Partykit server | Relay + host enforcement |
| 19 | Lockstep client | Input buffer, stall handling, Partykit client, tested |
| 20 | Lobby + online | Lobby UI, networked game, **online multiplayer milestone** |
