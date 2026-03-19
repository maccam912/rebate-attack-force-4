# Frog Polish Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Polish frog rendering from placeholder circles into cute, expressive vector-graphic frogs with egg-shaped bodies, bulging eyes, IK-anchored bendy legs, squash & stretch jump animations, and a curling tongue with mouth opening.

**Architecture:** All visual-only state (blink timers, leg anchors, land-squash timers, tongue retract state, previous pawn state) lives in the extended `FrogGfx` type in `src/render/frog-gfx.ts`. Pure math for IK solving and foot stepping is extracted to a new `src/render/frog-ik.ts` for testability. The animation system (`src/systems/animation.ts`) orchestrates state passing and transition detection. Tongue rendering stays in `src/systems/render.ts` using the existing sprite-segment pattern.

**Tech Stack:** PixiJS v8 (Graphics API for body/eyes/legs), Vitest for tests, TypeScript.

**Spec:** `docs/superpowers/specs/2026-03-18-frog-polish-design.md`

---

### Task 1: Extract IK Solver and Foot Stepping Logic

**Files:**
- Create: `src/render/frog-ik.ts`
- Create: `tests/render/frog-ik.test.ts`

This task extracts the pure-math pieces that the leg system needs — two-bone IK solver and foot anchor stepping — into a standalone testable module. No rendering code, no PixiJS dependency.

- [ ] **Step 1: Write failing tests for two-bone IK solver**

```typescript
// tests/render/frog-ik.test.ts
import { describe, it, expect } from 'vitest'
import { solveTwoBoneIK } from '../../src/render/frog-ik'

describe('solveTwoBoneIK', () => {
  it('places knee when foot is directly below hip', () => {
    // Hip at origin, foot straight down, thigh=10, shin=10
    const knee = solveTwoBoneIK({ x: 0, y: 0 }, { x: 0, y: 20 }, 10, 10, 1)
    // Knee should be offset to the right (side=1) at roughly (x>0, y~10)
    expect(knee.x).toBeGreaterThan(0)
    expect(knee.y).toBeCloseTo(10, 0)
  })

  it('mirrors knee for left side (side=-1)', () => {
    const knee = solveTwoBoneIK({ x: 0, y: 0 }, { x: 0, y: 20 }, 10, 10, -1)
    expect(knee.x).toBeLessThan(0)
  })

  it('clamps when foot is beyond reach', () => {
    // Foot at distance 25, but thigh+shin = 20 — unreachable
    const knee = solveTwoBoneIK({ x: 0, y: 0 }, { x: 0, y: 25 }, 10, 10, 1)
    // Should still return a valid knee position (clamped to straight leg)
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/render/frog-ik.test.ts`
Expected: FAIL — module `../../src/render/frog-ik` not found

- [ ] **Step 3: Implement the two-bone IK solver**

```typescript
// src/render/frog-ik.ts
import type { Vec2 } from '../core/types'

/**
 * Two-bone IK: given hip and foot positions, bone lengths, and a side hint,
 * returns the knee position. Side: 1 = knee bends right, -1 = knee bends left.
 */
export function solveTwoBoneIK(
  hip: Vec2, foot: Vec2, thigh: number, shin: number, side: number,
): Vec2 {
  const dx = foot.x - hip.x
  const dy = foot.y - hip.y
  const dist = Math.hypot(dx, dy) || 0.001
  const maxReach = thigh + shin

  // Clamp distance to reachable range
  const d = Math.min(dist, maxReach - 0.01)

  // Law of cosines for knee angle
  const cosAngle = (thigh * thigh + d * d - shin * shin) / (2 * thigh * d)
  const angle = Math.acos(Math.max(-1, Math.min(1, cosAngle)))

  // Angle from hip to foot
  const baseAngle = Math.atan2(dy, dx)

  // Knee position — side determines which way the knee bends
  const kneeAngle = baseAngle + angle * side
  return {
    x: hip.x + Math.cos(kneeAngle) * thigh,
    y: hip.y + Math.sin(kneeAngle) * thigh,
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/render/frog-ik.test.ts`
Expected: PASS

- [ ] **Step 5: Write failing tests for foot stepping**

Add to `tests/render/frog-ik.test.ts`:

```typescript
import { updateFootAnchors, createLegState, type LegState } from '../../src/render/frog-ik'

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
    // Move body 25px to the right — exceeds 18px threshold
    updateFootAnchors(state, { x: 125, y: 200 }, false)
    // One foot should be lifting (stepT > 0 or target changed)
    const leftMoved = state.leftLifted
    const rightMoved = state.rightLifted
    expect(leftMoved || rightMoved).toBe(true)
    expect(leftMoved && rightMoved).toBe(false) // only one at a time
  })

  it('both feet dangle when airborne', () => {
    const state = createLegState({ x: 100, y: 200 })
    updateFootAnchors(state, { x: 100, y: 150 }, true)
    // When airborne, feet should be at splay positions, not anchored
    expect(state.leftLifted).toBe(false)
    expect(state.rightLifted).toBe(false)
    // Feet should have moved to splay positions
  })

  it('completes a step over multiple frames', () => {
    const state = createLegState({ x: 100, y: 200 })
    updateFootAnchors(state, { x: 125, y: 200 }, false)
    // Step should be in progress
    const liftedFoot = state.leftLifted ? 'left' : 'right'
    // Run 8 more frames at same position to complete the step
    for (let i = 0; i < 8; i++) {
      updateFootAnchors(state, { x: 125, y: 200 }, false)
    }
    // Step should be complete
    if (liftedFoot === 'left') expect(state.leftLifted).toBe(false)
    else expect(state.rightLifted).toBe(false)
  })
})
```

- [ ] **Step 6: Run test to verify it fails**

Run: `npx vitest run tests/render/frog-ik.test.ts`
Expected: FAIL — `updateFootAnchors` and `createLegState` not found

- [ ] **Step 7: Implement foot stepping logic**

Add to `src/render/frog-ik.ts`:

```typescript
import { FROG_RADIUS } from '../entities/frog'

const THIGH = FROG_RADIUS * 0.85
const SHIN = FROG_RADIUS * 0.80
const HIP_X = FROG_RADIUS * 0.38
const HIP_Y = FROG_RADIUS * 0.45
const LEG_REACH = THIGH + SHIN
const STEP_THRESHOLD = 18
const STEP_FRAMES = 8

export { THIGH, SHIN, HIP_X, HIP_Y, LEG_REACH }

export type LegState = {
  leftFoot: Vec2
  rightFoot: Vec2
  leftTarget: Vec2
  rightTarget: Vec2
  leftLifted: boolean
  rightLifted: boolean
  leftStepT: number
  rightStepT: number
  leftStepFrom: Vec2
  rightStepFrom: Vec2
}

export function createLegState(bodyPos: Vec2): LegState {
  const lx = bodyPos.x - HIP_X
  const rx = bodyPos.x + HIP_X
  const fy = bodyPos.y + LEG_REACH
  return {
    leftFoot: { x: lx, y: fy }, rightFoot: { x: rx, y: fy },
    leftTarget: { x: lx, y: fy }, rightTarget: { x: rx, y: fy },
    leftLifted: false, rightLifted: false,
    leftStepT: 0, rightStepT: 0,
    leftStepFrom: { x: lx, y: fy }, rightStepFrom: { x: rx, y: fy },
  }
}

export function updateFootAnchors(state: LegState, bodyPos: Vec2, airborne: boolean): void {
  const idealL: Vec2 = { x: bodyPos.x - HIP_X, y: bodyPos.y + LEG_REACH }
  const idealR: Vec2 = { x: bodyPos.x + HIP_X, y: bodyPos.y + LEG_REACH }

  if (airborne) {
    // Dangle: snap feet to splay positions relative to body
    state.leftFoot = { x: bodyPos.x - HIP_X * 2.5, y: bodyPos.y + LEG_REACH * 0.6 }
    state.rightFoot = { x: bodyPos.x + HIP_X * 2.5, y: bodyPos.y + LEG_REACH * 0.6 }
    state.leftLifted = false
    state.rightLifted = false
    state.leftStepT = 0
    state.rightStepT = 0
    return
  }

  // Advance any in-progress steps
  if (state.leftLifted) {
    state.leftStepT = Math.min(state.leftStepT + 1 / STEP_FRAMES, 1)
    const t = state.leftStepT
    state.leftFoot = lerpArc(state.leftStepFrom, state.leftTarget, t)
    if (t >= 1) { state.leftLifted = false; state.leftStepT = 0 }
  }
  if (state.rightLifted) {
    state.rightStepT = Math.min(state.rightStepT + 1 / STEP_FRAMES, 1)
    const t = state.rightStepT
    state.rightFoot = lerpArc(state.rightStepFrom, state.rightTarget, t)
    if (t >= 1) { state.rightLifted = false; state.rightStepT = 0 }
  }

  // Check if either foot needs to start a new step (only if the other isn't already stepping)
  if (!state.leftLifted && !state.rightLifted) {
    const distL = Math.hypot(state.leftFoot.x - idealL.x, state.leftFoot.y - idealL.y)
    const distR = Math.hypot(state.rightFoot.x - idealR.x, state.rightFoot.y - idealR.y)

    if (distL > STEP_THRESHOLD && distL >= distR) {
      state.leftLifted = true
      state.leftStepT = 0
      state.leftStepFrom = { ...state.leftFoot }
      state.leftTarget = { ...idealL }
    } else if (distR > STEP_THRESHOLD) {
      state.rightLifted = true
      state.rightStepT = 0
      state.rightStepFrom = { ...state.rightFoot }
      state.rightTarget = { ...idealR }
    }
  }
}

/** Lerp between two points with an upward arc at the midpoint */
function lerpArc(from: Vec2, to: Vec2, t: number): Vec2 {
  const x = from.x + (to.x - from.x) * t
  const y = from.y + (to.y - from.y) * t - Math.sin(t * Math.PI) * 8
  return { x, y }
}

export { lerpArc }
```

- [ ] **Step 8: Run tests to verify they pass**

Run: `npx vitest run tests/render/frog-ik.test.ts`
Expected: PASS

- [ ] **Step 9: Commit**

```bash
git add src/render/frog-ik.ts tests/render/frog-ik.test.ts
git commit -m "feat: add IK solver and foot stepping logic for frog legs"
```

---

### Task 2: Egg Body Shape and Belly Patch

**Files:**
- Modify: `src/render/frog-gfx.ts` — `redrawBody()`, `createFrogGfx()`, `FrogGfx` type

Replace the circle body with an egg-shaped path and lighter belly. This task modifies `redrawBody()` and updates eye positions to sit atop the egg shape.

- [ ] **Step 1: Add lighten helper and update `redrawBody()` to draw egg shape**

In `src/render/frog-gfx.ts`, replace the `redrawBody` function:

```typescript
function lighten(hex: number, amount: number): number {
  const r = Math.min(255, ((hex >> 16) & 0xff) + (255 - ((hex >> 16) & 0xff)) * amount) | 0
  const g = Math.min(255, ((hex >> 8) & 0xff) + (255 - ((hex >> 8) & 0xff)) * amount) | 0
  const b = Math.min(255, (hex & 0xff) + (255 - (hex & 0xff)) * amount) | 0
  return (r << 16) | (g << 8) | b
}

function darkenColor(hex: number, amount: number): number {
  const r = Math.max(0, ((hex >> 16) & 0xff) * (1 - amount)) | 0
  const g = Math.max(0, ((hex >> 8) & 0xff) * (1 - amount)) | 0
  const b = Math.max(0, (hex & 0xff) * (1 - amount)) | 0
  return (r << 16) | (g << 8) | b
}

function redrawBody(g: PIXI.Graphics, color: number): void {
  const R = FROG_RADIUS
  g.clear()
  // Egg/pear shape: narrower at top, wider at bottom
  g.moveTo(0, -R * 0.9)
  g.bezierCurveTo(-R * 1.1, -R * 0.9, -R * 1.3, -R * 0.1, -R * 1.15, R * 0.5)
  g.bezierCurveTo(-R * 1.0, R * 1.1, R * 1.0, R * 1.1, R * 1.15, R * 0.5)
  g.bezierCurveTo(R * 1.3, -R * 0.1, R * 1.1, -R * 0.9, 0, -R * 0.9)
  g.fill(color)

  // Lighter belly patch
  g.ellipse(0, R * 0.25, R * 0.65, R * 0.55)
  g.fill({ color: lighten(color, 0.4), alpha: 0.6 })
}
```

- [ ] **Step 2: Update eye positions for egg shape and add bulging eye strokes**

In `createFrogGfx()`, update eye positions to protrude from the narrower top of the egg:

```typescript
// Replace the old eye position lines:
lEye.x = -FROG_RADIUS * 0.5; lEye.y = -FROG_RADIUS * 0.75
rEye.x =  FROG_RADIUS * 0.5; rEye.y = -FROG_RADIUS * 0.75
```

Update `drawEye` signature to accept `color` and `EYE_RX`/`EYE_RY` for elliptical eyes:

```typescript
const EYE_RX = 7, EYE_RY = 6, PUPIL_R = 3

function drawEye(g: PIXI.Graphics, dir: Vec2, closed: boolean, bodyColor: number): void {
  g.clear()
  // White of eye (elliptical, with body-color stroke for bulge effect)
  g.ellipse(0, 0, EYE_RX, EYE_RY).fill(0xffffff)
  g.ellipse(0, 0, EYE_RX, EYE_RY).stroke({ width: 1.5, color: bodyColor })
  if (closed) {
    g.moveTo(-EYE_RX, 0).lineTo(EYE_RX, 0).stroke({ width: 2, color: 0x333333 })
  } else {
    const clampedDir = clampPupil(dir)
    g.circle(clampedDir.x * (PUPIL_R + 0.5), clampedDir.y * (PUPIL_R + 0.5), PUPIL_R).fill(0x111111)
    // Highlight dot
    g.circle(-1.5, -2, 1.8).fill({ color: 0xffffff, alpha: 0.7 })
  }
}
```

- [ ] **Step 3: Update `updateFrogGfx` to pass `color` to `drawEye`**

Change the two `drawEye` calls:

```typescript
drawEye(gfx.lEye, eyeDir, hurt, color)
drawEye(gfx.rEye, eyeDir, hurt, color)
```

Remove the `void color` line.

- [ ] **Step 4: Run the dev server and visually verify**

Run: `npx vite dev`
Expected: Frogs should appear as egg shapes with belly patches and bulging elliptical eyes.

- [ ] **Step 5: Commit**

```bash
git add src/render/frog-gfx.ts
git commit -m "feat: egg-shaped frog body with belly patch and bulging eyes"
```

---

### Task 3: Eye Expressions — Blink, Scared, Squint, Hurt, Dead

**Files:**
- Modify: `src/render/frog-gfx.ts` — `FrogGfx` type, `drawEye()`, `updateFrogGfx()`
- Modify: `src/systems/animation.ts` — pass `stateT`, handle dead frogs

This task adds the expression system. The `drawEye` function gets a new `expression` parameter instead of the boolean `closed`.

- [ ] **Step 1: Define eye expression type and extend `FrogGfx`**

In `src/render/frog-gfx.ts`, add the expression type and extend `FrogGfx`:

```typescript
export type EyeExpression = 'normal' | 'blink' | 'scared' | 'squint' | 'hurt' | 'dead'

export type FrogGfx = {
  root: PIXI.Container
  body: PIXI.Graphics
  lEye: PIXI.Graphics
  rEye: PIXI.Graphics
  lLeg: PIXI.Graphics
  rLeg: PIXI.Graphics
  // Visual-only state
  blinkTimer: number      // counts down, blink when <= 6
  blinkInterval: number   // ticks until next blink (randomized 360-600)
  prevStateT: string      // for detecting state transitions
  landSquashTimer: number  // countdown for land squash effect
}
```

- [ ] **Step 2: Update `createFrogGfx` to initialize new state**

```typescript
export function createFrogGfx(color: number, frogIndex: number): FrogGfx {
  const root = new PIXI.Container()
  const body = new PIXI.Graphics()
  const lEye = new PIXI.Graphics(), rEye = new PIXI.Graphics()
  const lLeg = new PIXI.Graphics(), rLeg = new PIXI.Graphics()
  root.addChild(lLeg, rLeg, body, lEye, rEye)
  redrawBody(body, color)
  lEye.x = -FROG_RADIUS * 0.5; lEye.y = -FROG_RADIUS * 0.75
  rEye.x =  FROG_RADIUS * 0.5; rEye.y = -FROG_RADIUS * 0.75
  return {
    root, body, lEye, rEye, lLeg, rLeg,
    blinkTimer: 360 + frogIndex * 47,  // offset so frogs don't sync
    blinkInterval: 360 + Math.floor(Math.random() * 240),
    prevStateT: 'Idle',
    landSquashTimer: 0,
  }
}
```

Note: every call site of `createFrogGfx` must be updated to pass `frogIndex`. Search for usages (likely in `src/main.ts` or wherever frogs are spawned into the scene).

- [ ] **Step 3: Rewrite `drawEye` to handle all expressions**

```typescript
function drawEye(
  g: PIXI.Graphics, dir: Vec2, expression: EyeExpression, bodyColor: number,
): void {
  g.clear()

  const rx = expression === 'scared' ? EYE_RX + 1.5 : EYE_RX
  const ry = expression === 'scared' ? EYE_RY + 1.5 : EYE_RY

  // Eye white (elliptical with body-color stroke)
  g.ellipse(0, 0, rx, ry).fill(0xffffff)
  g.ellipse(0, 0, rx, ry).stroke({ width: 1.5, color: bodyColor })

  switch (expression) {
    case 'blink':
      // Flat line
      g.moveTo(-EYE_RX, 0).lineTo(EYE_RX, 0).stroke({ width: 2, color: 0x333333 })
      break
    case 'hurt':
      // X-eyes
      g.moveTo(-4, -3).lineTo(4, 3).stroke({ width: 2.5, color: 0x111111, cap: 'round' })
      g.moveTo(-4, 3).lineTo(4, -3).stroke({ width: 2.5, color: 0x111111, cap: 'round' })
      break
    case 'dead':
      // Flat horizontal line
      g.moveTo(-EYE_RX + 2, 0).lineTo(EYE_RX - 2, 0).stroke({ width: 2, color: 0x333333 })
      break
    case 'squint': {
      // Pupils shifted down + half-lid overlay
      const clampedDir = clampPupil(dir)
      const pr = PUPIL_R
      g.circle(clampedDir.x * (pr + 0.5), clampedDir.y * (pr + 0.5) + 1, pr).fill(0x111111)
      g.circle(-1.5, -2, 1.8).fill({ color: 0xffffff, alpha: 0.7 })
      // Half-lid: filled shape in body color covering top 40% of eye
      g.moveTo(-rx, -ry * 0.1)
      g.bezierCurveTo(-rx, -ry, rx, -ry, rx, -ry * 0.1)
      g.lineTo(rx, -ry * 0.4)
      g.bezierCurveTo(rx * 0.5, -ry * 0.1, -rx * 0.5, -ry * 0.1, -rx, -ry * 0.4)
      g.closePath()
      g.fill(bodyColor)
      break
    }
    case 'scared': {
      // Small pupils (shrunk)
      const cd = clampPupil(dir)
      g.circle(cd.x * (PUPIL_R + 0.5), cd.y * (PUPIL_R + 0.5), PUPIL_R - 1).fill(0x111111)
      g.circle(-1.5, -2, 1.8).fill({ color: 0xffffff, alpha: 0.7 })
      break
    }
    default: {
      // Normal — tracking pupils
      const cd = clampPupil(dir)
      g.circle(cd.x * (PUPIL_R + 0.5), cd.y * (PUPIL_R + 0.5), PUPIL_R).fill(0x111111)
      g.circle(-1.5, -2, 1.8).fill({ color: 0xffffff, alpha: 0.7 })
      break
    }
  }
}
```

- [ ] **Step 4: Update `updateFrogGfx` to determine expression and handle blink timer**

Update the `updateFrogGfx` signature to accept the current pawn state type:

```typescript
export function updateFrogGfx(
  gfx: FrogGfx,
  color: number,
  vel: Vec2,
  danger: Vec2 | null,
  rootPos: Vec2,
  stateT: string,   // current PawnState.t
  hurtFlight: boolean,
  mouseDir: Vec2 | null,
  tick: number,
  jumpCharge?: number,
): void {
```

Inside the function, determine expression:

```typescript
  // Blink timer
  gfx.blinkTimer--
  if (gfx.blinkTimer <= 0) {
    gfx.blinkInterval = 360 + Math.floor(Math.random() * 240)
    gfx.blinkTimer = gfx.blinkInterval
  }
  const blinking = gfx.blinkTimer > 0 && gfx.blinkTimer <= 6

  // Determine eye expression
  let expression: EyeExpression = 'normal'
  if (stateT === 'Dead') {
    expression = 'dead'
  } else if (hurtFlight) {
    expression = 'hurt'
  } else if (stateT === 'ChargingJump') {
    expression = 'squint'
  } else if (blinking) {
    expression = 'blink'
  } else if (danger) {
    const dangerDist = Math.hypot(danger.x - rootPos.x, danger.y - rootPos.y)
    if (dangerDist < 150) expression = 'scared'
  }

  drawEye(gfx.lEye, eyeDir, expression, color)
  drawEye(gfx.rEye, eyeDir, expression, color)
```

- [ ] **Step 5: Update `animation.ts` — pass `stateT`, handle dead frogs**

In `src/systems/animation.ts`, change the dead-frog skip and update the `updateFrogGfx` call:

```typescript
  for (const [id, frog] of world.frogs) {
    const gfx = frogGfxMap.get(id)
    if (!gfx) continue

    if (frog.state.t === 'Dead') {
      // Dead frogs: don't update position, just draw dead expression
      updateFrogGfx(gfx, frog.color, { x: 0, y: 0 }, null, { x: gfx.root.x, y: gfx.root.y },
        'Dead', false, null, world.tick)
      gfx.root.alpha = 0.5  // grey out
      continue
    }

    const body = world.rapier.getRigidBody(frog.rapierBodyHandle)
    const vel  = body.linvel()
    const pos  = body.translation()

    // ... existing mouseDir and danger code ...

    gfx.root.x = pos.x
    gfx.root.y = pos.y
    gfx.root.alpha = 1

    const hurtFlight = frog.state.t === 'Flight' && frog.state.hurt
    const jumpCharge = frog.state.t === 'ChargingJump'
      ? 1 - frog.state.ticksLeft / 60
      : undefined
    updateFrogGfx(gfx, frog.color, vel, danger, pos,
      frog.state.t, hurtFlight, mouseDir, world.tick, jumpCharge)
  }
```

- [ ] **Step 6: Update `createFrogGfx` call site in `src/main.ts:91`**

Change:
```typescript
const gfx = createFrogGfx(frog.color)
```
To:
```typescript
const gfx = createFrogGfx(frog.color, i)
```

Search for any other call sites of `createFrogGfx(` to verify this is the only one.

- [ ] **Step 7: Run the dev server and visually verify**

Run: `npx vite dev`
Expected: Frogs blink periodically, show X-eyes when hurt, squint when charging jump, small pupils when a projectile is near, dead frogs show flat-line eyes at 50% alpha.

- [ ] **Step 8: Commit**

```bash
git add src/render/frog-gfx.ts src/systems/animation.ts src/main.ts
git commit -m "feat: expressive frog eyes — blink, scared, squint, hurt, dead"
```

---

### Task 4: IK Legs with Bendy Tubes and Pad Feet

**Files:**
- Modify: `src/render/frog-gfx.ts` — `FrogGfx` type (add `legState`), `updateLegs()`, `createFrogGfx()`

This task replaces the sine-wave FK legs with the IK anchor-walking system from Task 1, drawn as bendy bezier tubes with oval pad feet.

- [ ] **Step 1: Add `legState` to `FrogGfx` and initialize in `createFrogGfx`**

Import from `frog-ik.ts` and add to `FrogGfx`:

```typescript
import { solveTwoBoneIK, updateFootAnchors, createLegState, type LegState,
         THIGH, SHIN, HIP_X, HIP_Y, LEG_REACH } from './frog-ik'
```

Add `legState: LegState` to the `FrogGfx` type. In `createFrogGfx`, initialize:

```typescript
legState: createLegState({ x: 0, y: 0 }),
```

- [ ] **Step 2: Rewrite `updateLegs` to use IK + bezier tubes**

Replace the entire `updateLegs` function.

**IMPORTANT:** The leg `Graphics` objects are children of `FrogGfx.root`, which is already positioned at `bodyPos` in world space. All foot/knee positions from the IK system are in world space, so we must subtract `bodyPos` to convert to local coordinates before drawing.

```typescript
function updateLegs(
  lLeg: PIXI.Graphics, rLeg: PIXI.Graphics,
  legState: LegState, bodyPos: Vec2, vel: Vec2, color: number,
): void {
  const airborne = Math.abs(vel.y) > 80
  updateFootAnchors(legState, bodyPos, airborne)

  const legColor = darkenColor(color, 0.25)

  for (const [g, side, foot] of [
    [lLeg, -1, legState.leftFoot],
    [rLeg, 1, legState.rightFoot],
  ] as [PIXI.Graphics, number, Vec2][]) {
    g.clear()

    // Hip position (local to body — root is at bodyPos)
    const hx = side * HIP_X
    const hy = HIP_Y

    // Foot in local coords
    const localFootX = foot.x - bodyPos.x
    const localFootY = foot.y - bodyPos.y

    // Solve IK for knee in local coords
    const knee = solveTwoBoneIK(
      { x: hx, y: hy },
      { x: localFootX, y: localFootY },
      THIGH, SHIN, side,
    )

    // Draw as bezier curves (bendy tubes)
    // Thigh: hip to knee with slight outward bow
    const thighCtrlX = (hx + knee.x) / 2 + side * 2
    const thighCtrlY = (hy + knee.y) / 2
    g.moveTo(hx, hy)
    g.quadraticCurveTo(thighCtrlX, thighCtrlY, knee.x, knee.y)
    g.stroke({ width: 4.5, color: legColor, cap: 'round' })

    // Shin: knee to foot with slight outward bow
    const shinCtrlX = (knee.x + localFootX) / 2 + side * 1.5
    const shinCtrlY = (knee.y + localFootY) / 2
    g.moveTo(knee.x, knee.y)
    g.quadraticCurveTo(shinCtrlX, shinCtrlY, localFootX, localFootY)
    g.stroke({ width: 4, color: legColor, cap: 'round' })

    // Oval pad foot
    g.ellipse(localFootX, localFootY, 5, 3.5).fill(darkenColor(color, 0.35))
  }
}
```

- [ ] **Step 3: Update `updateFrogGfx` to pass new params to `updateLegs`**

Replace the `updateLegs` call:

```typescript
updateLegs(gfx.lLeg, gfx.rLeg, gfx.legState, rootPos, vel, color)
```

- [ ] **Step 4: Run the dev server and visually verify**

Run: `npx vite dev`
Expected: Frog legs are bendy tubes with oval feet. When the frog walks, one foot stays planted while the other steps forward with a small arc. When airborne, legs splay outward.

- [ ] **Step 5: Commit**

```bash
git add src/render/frog-gfx.ts
git commit -m "feat: IK anchor-walking legs with bendy tubes and pad feet"
```

---

### Task 5: Jump Squash & Stretch Cycle

**Files:**
- Modify: `src/render/frog-gfx.ts` — squash/stretch logic in `updateFrogGfx()`
- Modify: `src/systems/animation.ts` — detect `Flight→Idle` transition for land squash

This task adds the four-phase squash & stretch cycle: squat, launch, flight, and land.

- [ ] **Step 1: Add launch/flight detection and land-squash timer logic**

In `updateFrogGfx`, replace the existing squash/stretch block with the full cycle:

```typescript
  // Detect state transitions
  const prevState = gfx.prevStateT
  gfx.prevStateT = stateT

  // Land squash: triggered when Flight → Idle
  if (prevState === 'Flight' && stateT === 'Idle') {
    gfx.landSquashTimer = 20
  }
  if (gfx.landSquashTimer > 0) gfx.landSquashTimer--

  // Squash & stretch
  let scaleX = 1, scaleY = 1
  if (stateT === 'Dead') {
    // No squash/stretch for dead frogs
  } else if (jumpCharge !== undefined) {
    // Squat: compress vertically, widen horizontally
    scaleX = 1 + jumpCharge * 0.35
    scaleY = 1 - jumpCharge * 0.4
  } else if (stateT === 'Flight' && vel.y < -200) {
    // Launch: stretch vertically, narrow horizontally
    scaleX = 0.7
    scaleY = 1.4
  } else if (gfx.landSquashTimer > 0) {
    const t = gfx.landSquashTimer
    if (t > 12) {
      // First 8 frames: squash
      scaleX = 1.25
      scaleY = 0.75
    } else {
      // Remaining 12 frames: elastic spring back
      const progress = 1 - t / 12
      const elastic = 1 + Math.sin(progress * Math.PI * 2.5) * 0.15 * (1 - progress)
      scaleX = elastic
      scaleY = 2 - elastic  // inverse — when wide, short and vice versa
    }
  } else {
    // Normal: subtle speed-based squish
    const speed = Math.hypot(vel.x, vel.y)
    const K = 0.0006
    scaleX = 1 + speed * K
    scaleY = 1 - speed * K * 0.5
  }
  gfx.body.scale.set(scaleX, scaleY)
```

- [ ] **Step 2: Tuck legs during squat, trail during launch**

In the leg update, add squat/launch overrides before calling `updateLegs`:

```typescript
  // Override leg positions during jump phases
  if (jumpCharge !== undefined) {
    // Squat: tuck legs inward and upward
    const tuck = jumpCharge
    gfx.legState.leftFoot = {
      x: rootPos.x - HIP_X * (1 - tuck * 0.5),
      y: rootPos.y + LEG_REACH * (1 - tuck * 0.4),
    }
    gfx.legState.rightFoot = {
      x: rootPos.x + HIP_X * (1 - tuck * 0.5),
      y: rootPos.y + LEG_REACH * (1 - tuck * 0.4),
    }
  }
```

`LEG_REACH` is already imported from `./frog-ik` in Task 4.

- [ ] **Step 3: Run the dev server and visually verify**

Run: `npx vite dev`
Expected: Charging jump shows progressive squat with legs tucking. Release launches with vertical stretch. Landing has a satisfying re-squash with elastic bounce-back.

- [ ] **Step 4: Commit**

```bash
git add src/render/frog-gfx.ts src/systems/animation.ts
git commit -m "feat: squash & stretch jump cycle — squat, launch, land bounce"
```

---

### Task 6: Tongue — Curling Bezier with Mouth Opening

**Files:**
- Modify: `src/systems/render.ts` — replace `makeLine` tongue rendering with curved segments, add mouth, add tongue tip, add retract visual
- Modify: `src/render/frog-gfx.ts` — add `tongueRetractTimer`, `tongueRetractFrom`, `mouthGfx` to `FrogGfx`
- Modify: `src/systems/animation.ts` — detect tongue detach for retract timer

- [ ] **Step 1: Add tongue retract state and mouth Graphics to `FrogGfx`**

In `src/render/frog-gfx.ts`, extend `FrogGfx`:

```typescript
export type FrogGfx = {
  // ... existing fields ...
  tongueRetractTimer: number
  tongueRetractFrom: Vec2 | null
  mouth: PIXI.Graphics
}
```

In `createFrogGfx`, add the mouth graphics (drawn behind eyes, in front of body):

```typescript
const mouth = new PIXI.Graphics()
root.addChild(lLeg, rLeg, body, mouth, lEye, rEye)
// ... in return:
mouth, tongueRetractTimer: 0, tongueRetractFrom: null,
```

- [ ] **Step 2: Add mouth drawing function**

In `src/render/frog-gfx.ts`:

```typescript
export function drawMouth(
  g: PIXI.Graphics, open: boolean, direction: Vec2 | null, bodyColor: number,
): void {
  g.clear()
  if (!open || !direction) {
    // Closed mouth: small curved line
    g.moveTo(-FROG_RADIUS * 0.2, FROG_RADIUS * 0.15)
    g.quadraticCurveTo(0, FROG_RADIUS * 0.35, FROG_RADIUS * 0.2, FROG_RADIUS * 0.15)
    g.stroke({ width: 1.5, color: darkenColor(bodyColor, 0.3) })
    return
  }
  // Open mouth: filled ellipse on the side facing tongue direction
  const mx = direction.x * FROG_RADIUS * 0.5
  const my = direction.y * FROG_RADIUS * 0.3 + FROG_RADIUS * 0.1
  g.ellipse(mx, my, 4, 3).fill(darkenColor(bodyColor, 0.5))
}
```

- [ ] **Step 3: Update tongue rendering in `render.ts` with curved segments**

Replace the tongue section in `syncRender` with multi-segment curved sprites:

```typescript
function makeCurvedTongue(
  container: PIXI.Container,
  from: { x: number; y: number },
  to: { x: number; y: number },
  sag: number,  // perpendicular offset at midpoint
): void {
  const SEGMENTS = 4
  const dx = to.x - from.x, dy = to.y - from.y
  // Perpendicular direction
  const len = Math.hypot(dx, dy) || 1
  const px = -dy / len, py = dx / len
  // Control point with sag
  const cx = (from.x + to.x) / 2 + px * sag
  const cy = (from.y + to.y) / 2 + py * sag

  for (let i = 0; i < SEGMENTS; i++) {
    const t0 = i / SEGMENTS
    const t1 = (i + 1) / SEGMENTS
    // Quadratic bezier evaluation
    const p0 = evalQuadBezier(from, { x: cx, y: cy }, to, t0)
    const p1 = evalQuadBezier(from, { x: cx, y: cy }, to, t1)
    const seg = new PIXI.Sprite(PIXI.Texture.WHITE)
    seg.tint = 0xff6688
    seg.anchor.set(0, 0.5)
    seg.x = p0.x; seg.y = p0.y
    const sdx = p1.x - p0.x, sdy = p1.y - p0.y
    seg.width = Math.hypot(sdx, sdy)
    seg.height = 3.5
    seg.rotation = Math.atan2(sdy, sdx)
    container.addChild(seg)
  }
  // Tongue tip (circle sprite)
  const tipPos = evalQuadBezier(from, { x: cx, y: cy }, to, 1)
  const tip = new PIXI.Graphics()
  tip.circle(0, 0, 4).fill(0xdd5577)
  tip.x = tipPos.x; tip.y = tipPos.y
  container.addChild(tip)
}

function evalQuadBezier(
  p0: { x: number; y: number },
  cp: { x: number; y: number },
  p1: { x: number; y: number },
  t: number,
): { x: number; y: number } {
  const mt = 1 - t
  return {
    x: mt * mt * p0.x + 2 * mt * t * cp.x + t * t * p1.x,
    y: mt * mt * p0.y + 2 * mt * t * cp.y + t * t * p1.y,
  }
}
```

First, add a `getFrogGfx` export to `src/systems/animation.ts` so `render.ts` can access per-frog gfx state:

```typescript
export function getFrogGfx(id: string): FrogGfx | undefined {
  return frogGfxMap.get(id)
}
```

Then in `src/systems/render.ts`, import it:

```typescript
import { getFrogGfx } from './animation'
```

Replace the tongue rendering loop in `syncRender`:

```typescript
  // Draw tongues
  if (!tongueContainer) { tongueContainer = new PIXI.Container(); vp.layers[5].addChild(tongueContainer) }
  tongueContainer.removeChildren().forEach(c => c.destroy())

  for (const [id, frog] of world.frogs) {
    const frogPos = world.rapier.getRigidBody(frog.rapierBodyHandle).translation()

    if (frog.state.t === 'Tongue') {
      const ph = frog.state.phase
      if (ph.t === 'Attached') {
        track.push(ph.anchorPos)
        const dist = Math.hypot(ph.anchorPos.x - frogPos.x, ph.anchorPos.y - frogPos.y)
        const slack = Math.max(0, ph.restLength - dist)
        const sag = Math.min(slack * 0.3, 30)
        makeCurvedTongue(tongueContainer, frogPos, ph.anchorPos, sag)
        // Store last tip position for retract visual
        const gfx = getFrogGfx(id)
        if (gfx) gfx.tongueRetractFrom = { ...ph.anchorPos }
      } else if (ph.t === 'Travelling') {
        makeCurvedTongue(tongueContainer, frogPos, ph.tipPos, 3)
        const gfx = getFrogGfx(id)
        if (gfx) gfx.tongueRetractFrom = { ...ph.tipPos }
      }
      continue
    }

    // Retract visual: draw a shrinking tongue for a few frames after release
    const gfx = getFrogGfx(id)
    if (gfx && gfx.tongueRetractTimer > 0 && gfx.tongueRetractFrom) {
      const t = gfx.tongueRetractTimer / 6  // 1 → 0 as timer counts down
      const retractPos = {
        x: frogPos.x + (gfx.tongueRetractFrom.x - frogPos.x) * t,
        y: frogPos.y + (gfx.tongueRetractFrom.y - frogPos.y) * t,
      }
      makeCurvedTongue(tongueContainer, frogPos, retractPos, 3 * t)
    }
  }
```

- [ ] **Step 4: Add tongue retract detection and mouth drawing in `animation.ts`**

**IMPORTANT:** `gfx.prevStateT` is updated inside `updateFrogGfx()`, so tongue retract detection must happen **before** the `updateFrogGfx` call. Add this code before the call:

```typescript
    // Tongue retract detection — must be before updateFrogGfx which overwrites prevStateT
    const wasTongue = gfx.prevStateT === 'Tongue'
    // ... (updateFrogGfx call goes here, which updates prevStateT) ...
```

Then after the `updateFrogGfx` call:

```typescript
    // Tongue retract visual trigger
    if (wasTongue && frog.state.t !== 'Tongue' && frog.state.t !== 'Dead') {
      gfx.tongueRetractTimer = 6
      // tongueRetractFrom is set by render.ts each frame the tongue is visible
    }
    if (gfx.tongueRetractTimer > 0) gfx.tongueRetractTimer--
```

Import `drawMouth` from `../render/frog-gfx` and call it:

```typescript
    // Mouth
    const tongueOut = frog.state.t === 'Tongue'
    let tongueDir: Vec2 | null = null
    if (frog.state.t === 'Tongue') {
      const ph = frog.state.phase  // TypeScript narrows PawnState here
      if (ph.t === 'Travelling') {
        tongueDir = ph.direction
      } else if (ph.t === 'Attached') {
        const dx = ph.anchorPos.x - pos.x, dy = ph.anchorPos.y - pos.y
        const l = Math.hypot(dx, dy) || 1
        tongueDir = { x: dx / l, y: dy / l }
      }
    }
    drawMouth(gfx.mouth, tongueOut, tongueDir, frog.color)
```

- [ ] **Step 5: Run the dev server and visually verify**

Run: `npx vite dev`
Expected: Tongue is pink and curved. When attached, it sags based on slack. Mouth opens when tongue is out. Tongue tip has a rounded ball. When tongue releases, there's a brief retract animation.

- [ ] **Step 6: Commit**

```bash
git add src/render/frog-gfx.ts src/systems/render.ts src/systems/animation.ts
git commit -m "feat: curling tongue with mouth opening and rounded tip"
```

---

### Task 7: Final Polish and Integration Testing

**Files:**
- Modify: `src/render/frog-gfx.ts` — any tweaks
- Modify: `src/systems/animation.ts` — any tweaks

- [ ] **Step 1: Run all existing tests to ensure nothing is broken**

Run: `npx vitest run`
Expected: All tests pass. The rendering changes are isolated to the gfx layer and shouldn't affect game logic tests.

- [ ] **Step 2: Run the dev server and do a full playthrough**

Run: `npx vite dev`
Test the following scenarios:
- Frog idle: egg body visible, eyes blink periodically, legs planted
- Walk: one leg steps at a time with arc motion, the other stays anchored
- Jump charge: body squashes, eyes squint, legs tuck
- Jump launch: body stretches, legs trail
- Landing: satisfying re-squash with elastic bounce
- Tongue fire: mouth opens, pink curved tongue shoots out
- Tongue attach: tongue sags, mouth stays open
- Tongue release: tongue retracts, mouth closes
- Take damage: X-eyes
- Near projectile: scared (small pupils, wide eyes)
- Dead: flat-line eyes, 50% alpha, stays at last position

- [ ] **Step 3: Tune any values that don't look right**

Adjust constants as needed:
- Eye sizes, pupil sizes, highlight position
- Leg bone lengths, step threshold, arc height
- Squash/stretch multipliers, elastic overshoot
- Tongue sag amount, tip size, color
- Body shape bezier control points

- [ ] **Step 4: Run all tests one final time**

Run: `npx vitest run`
Expected: All tests pass.

- [ ] **Step 5: Commit**

```bash
git add src/render/frog-gfx.ts src/render/frog-ik.ts src/systems/animation.ts src/systems/render.ts
git commit -m "polish: tune frog animation values and fix integration issues"
```
