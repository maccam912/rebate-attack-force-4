# Knockback, Impact Damage & Death Queue Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add universal weapon knockback, velocity-based impact damage, turn interruption on self-damage, and sequential death explosions with chain reactions.

**Architecture:** Extend the existing turn state machine with a `DeathQueue` state. Refactor `explodeAt` to accept `World` directly for death queue + turn interruption side effects. Add impact damage detection in the physics system by comparing pre/post-step velocities.

**Tech Stack:** TypeScript, Rapier2D, Vitest

**Spec:** `docs/superpowers/specs/2026-03-20-knockback-impact-deathqueue-design.md`

---

### Task 1: Add new types and world fields

**Files:**
- Modify: `src/core/types.ts`
- Modify: `src/core/world.ts`

- [ ] **Step 1: Add `DeathQueue` to `TurnState` union and `deathExplosion` to `VisualEvent` union**

In `src/core/types.ts`, add to the `TurnState` type union:

```typescript
| { t: 'DeathQueue'; playerId: string; settleTicksRemaining: number; currentFrogId: string | null }
```

The `playerId` tracks whose turn triggered the deaths, so `advanceTurn` can correctly rotate to the next player after the queue drains.

Add to the `VisualEvent` type union:

```typescript
| { t: 'deathExplosion'; pos: Vec2; radius: number }
```

- [ ] **Step 2: Add `deathQueue` and `activeFrogDamaged` to World**

In `src/core/world.ts`, add to the `World` type:

```typescript
deathQueue: string[]
activeFrogDamaged: boolean
```

In `createWorld`, initialize them:

```typescript
deathQueue: [],
activeFrogDamaged: false,
```

- [ ] **Step 3: Commit**

```bash
git add src/core/types.ts src/core/world.ts
git commit -m "feat: add DeathQueue turn state, deathExplosion visual event, and world fields"
```

---

### Task 2: Extract `damage.ts` and refactor `explodeAt` to accept World

**Files:**
- Create: `src/systems/damage.ts`
- Modify: `src/systems/weapons.ts`
- Modify: `tests/systems/weapons.test.ts`

This task creates `damage.ts` upfront to avoid circular dependencies later (both `weapons.ts` and `turns.ts` will need `explodeAt`).

- [ ] **Step 1: Update the `explodeAt` test to use the new signature and import path**

In `tests/systems/weapons.test.ts`, change the import:

```typescript
import { explodeAt } from '../../src/systems/damage'
```

Create a minimal stub:

```typescript
const stubWorld = (frogs: Frog[], positions: Map<string, { x: number; y: number }>): any => ({
  turnState: { t: 'ResolvingPhysics', playerId: 'nobody', ticksRemaining: 100 },
  deathQueue: [],
  activeFrogDamaged: false,
  frogs: new Map(frogs.map(f => [f.id, f])),
  rapier: {
    getRigidBody: (handle: number) => ({
      translation: () => positions.get(frogs.find(f => f.rapierBodyHandle === handle)?.id ?? '') ?? { x: 0, y: 0 },
      applyImpulse: () => {},
    }),
  },
  visualEvents: [],
})
```

Update the existing tests to use this stub:

```typescript
it('applies damage proportional to distance', () => {
  const frogs: Frog[] = [
    { id: 'f1', playerId: 'p1', hp: 100, state: { t: 'Idle' }, weapon: null, rapierBodyHandle: 0, color: 0 },
    { id: 'f2', playerId: 'p2', hp: 100, state: { t: 'Idle' }, weapon: null, rapierBodyHandle: 1, color: 0 },
  ]
  const positions = new Map([['f1', { x: 0, y: 0 }], ['f2', { x: 200, y: 0 }]])
  const world = stubWorld(frogs, positions)
  explodeAt({ x: 0, y: 0 }, 150, 50, world)
  expect(frogs[0].hp).toBeLessThan(100)
  expect(frogs[1].hp).toBe(100)
})

it('kills frog and pushes to deathQueue', () => {
  const frog: Frog = { id: 'f1', playerId: 'p1', hp: 10, state: { t: 'Idle' }, weapon: null, rapierBodyHandle: 0, color: 0 }
  const positions = new Map([['f1', { x: 0, y: 0 }]])
  const world = stubWorld([frog], positions)
  explodeAt({ x: 0, y: 0 }, 150, 100, world)
  expect(frog.hp).toBeLessThanOrEqual(0)
  expect(world.deathQueue).toContain('f1')
})
```

Add a new test for `activeFrogDamaged`:

```typescript
it('sets activeFrogDamaged when active player frog takes damage', () => {
  const frog: Frog = { id: 'f1', playerId: 'p1', hp: 100, state: { t: 'Idle' }, weapon: null, rapierBodyHandle: 0, color: 0 }
  const positions = new Map([['f1', { x: 0, y: 0 }]])
  const world = stubWorld([frog], positions)
  world.turnState = { t: 'PlayerTurn', playerId: 'p1', ticksRemaining: 100, phase: { t: 'Moving' } }
  explodeAt({ x: 0, y: 0 }, 150, 30, world)
  expect(world.activeFrogDamaged).toBe(true)
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/systems/weapons.test.ts`
Expected: FAIL — `damage.ts` does not exist yet

- [ ] **Step 3: Create `src/systems/damage.ts`**

Create `src/systems/damage.ts` with `explodeAt`, `BLAST_FORCE`, and `MAX_DAMAGE` moved from `weapons.ts`:

```typescript
import type { Vec2 } from '../core/types'
import type { World } from '../core/world'
import { transitionPawn } from '../entities/frog'
import { deterministicHypot } from '../core/math'

export const BLAST_FORCE = 8
export const MAX_DAMAGE = 50

export function explodeAt(
  pos: Vec2, radius: number, maxDamage: number,
  world: World, blastForceMultiplier = 1.0,
): void {
  const frogs = [...world.frogs.values()]
  for (const frog of frogs) {
    if (frog.state.t === 'Dead') continue
    const body = world.rapier.getRigidBody(frog.rapierBodyHandle)
    const fp = body.translation()
    const dx = fp.x - pos.x, dy = fp.y - pos.y
    const dist = deterministicHypot(dx, dy)
    const t = 1 - dist / radius
    if (t <= 0) continue
    frog.hp -= maxDamage * t
    const len = dist || 1
    const force = BLAST_FORCE * blastForceMultiplier * t
    body.applyImpulse({ x: (dx / len) * force, y: (dy / len) * force }, true)
    world.visualEvents.push({ t: 'damage', pos: { x: fp.x, y: fp.y }, amount: maxDamage * t })

    // Check if this is the active turn player taking damage
    const ts = world.turnState
    if ((ts.t === 'PlayerTurn' || ts.t === 'Retreat') && frog.playerId === ts.playerId) {
      world.activeFrogDamaged = true
    }

    if (frog.hp <= 0) {
      transitionPawn(frog, 'hpZero')
      world.deathQueue.push(frog.id)
    } else {
      transitionPawn(frog, 'blasted')
    }
  }
}
```

- [ ] **Step 4: Update `weapons.ts` to import from `damage.ts`**

In `src/systems/weapons.ts`:
- Remove `BLAST_FORCE`, `MAX_DAMAGE` constants and the `explodeAt` function
- Add import: `import { explodeAt, BLAST_FORCE, MAX_DAMAGE } from './damage'`

Update all `explodeAt` call sites:

**`fireWeapon` shotgun case** (around line 114): replace the `explodeAt` call:
```typescript
explodeAt(hitPos, 30, MAX_DAMAGE * 0.4, world, 1.5)
```

**`tickFusesInWorld` dynamite case** (around line 163): replace:
```typescript
explodeAt(dyn.pos, 120, MAX_DAMAGE * 1.5, world)
```

**`doExplodeProjectile`** (around line 184): replace:
```typescript
explodeAt(pos, 100, MAX_DAMAGE, world)
```

Simplify `doExplodeProjectile` signature (no longer needs frogs/positions):

```typescript
function doExplodeProjectile(projId: string, world: World): void {
  const proj = world.projectiles.get(projId)
  if (!proj || proj.state.t === 'Exploded') return
  const body = world.rapier.getRigidBody(proj.rapierBodyHandle)
  const pos = body.translation()
  proj.state = { t: 'Exploded', tick: world.tick }
  world.rapier.removeRigidBody(body)
  explodeAt(pos, 100, MAX_DAMAGE, world)
  world.visualEvents.push({ t: 'explosion', pos: { x: pos.x, y: pos.y }, radius: 100 })
  onProjectileResolved(world)
}
```

Simplify `tickFusesInWorld` (remove frogs/positions locals):

```typescript
function tickFusesInWorld(world: World): void {
  tickFuses([...world.projectiles.values()], (projId) => {
    doExplodeProjectile(projId, world)
  })

  for (const dyn of world.dynamites.values()) {
    if (dyn.state.t !== 'Placed') continue
    dyn.state.fuseRemaining--
    if (dyn.state.fuseRemaining <= 0) {
      dyn.state = { t: 'Exploded', tick: world.tick }
      explodeAt(dyn.pos, 120, MAX_DAMAGE * 1.5, world)
      world.visualEvents.push({ t: 'explosion', pos: { ...dyn.pos }, radius: 120 })
    }
  }
}
```

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx vitest run tests/systems/weapons.test.ts`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/systems/damage.ts src/systems/weapons.ts tests/systems/weapons.test.ts
git commit -m "refactor: extract damage.ts, explodeAt takes World directly, pushes to deathQueue"
```

---

### Task 3: Golf club knockback + damage increase

**Files:**
- Modify: `src/systems/weapons.ts`

- [ ] **Step 1: Increase golf club knockback and add damage**

In `src/systems/weapons.ts`, in the `golfclub` case of `fireWeapon`, replace the inner loop body:

```typescript
case 'golfclub': {
  const capped = Math.min(chargeFrames, MAX_GOLF_CHARGE_TICKS)
  const strength = capped / MAX_GOLF_CHARGE_TICKS
  const dir = { x: deterministicCos(angle), y: deterministicSin(angle) }
  for (const other of world.frogs.values()) {
    if (other.id === frog.id || other.state.t === 'Dead') continue
    const otherBody = world.rapier.getRigidBody(other.rapierBodyHandle)
    const op = otherBody.translation()
    const dist = deterministicHypot(op.x - pos.x, op.y - pos.y)
    if (dist < 40) {
      otherBody.applyImpulse(
        { x: dir.x * BLAST_FORCE * 6 * strength, y: dir.y * BLAST_FORCE * 6 * strength },
        true,
      )
      const damage = 15 * strength
      other.hp -= damage
      world.visualEvents.push({ t: 'damage', pos: { x: op.x, y: op.y }, amount: damage })

      // Check if this is the active turn player taking damage
      const ts = world.turnState
      if ((ts.t === 'PlayerTurn' || ts.t === 'Retreat') && other.playerId === ts.playerId) {
        world.activeFrogDamaged = true
      }

      if (other.hp <= 0) {
        transitionPawn(other, 'hpZero')
        world.deathQueue.push(other.id)
      } else {
        transitionPawn(other, 'blasted')
      }
    }
  }
  world.visualEvents.push({ t: 'golfSwing', pos: { ...pos }, angle, strength })
  onWeaponFired(world, world.tick + capped + 10)
  break
}
```

- [ ] **Step 2: Run all tests**

Run: `npx vitest run`
Expected: PASS

- [ ] **Step 3: Commit**

```bash
git add src/systems/weapons.ts
git commit -m "feat: golf club deals damage and has 2x stronger knockback"
```

---

### Task 4: Impact damage in physics system

**Files:**
- Modify: `src/systems/physics.ts`
- Create: `tests/systems/physics.test.ts`

- [ ] **Step 1: Write failing tests for impact damage**

Create `tests/systems/physics.test.ts`:

```typescript
import { describe, it, expect } from 'vitest'
import { computeImpactDamage, IMPACT_THRESHOLD, IMPACT_DAMAGE_SCALE } from '../../src/systems/physics'

describe('computeImpactDamage', () => {
  it('returns 0 when deltaV is below threshold', () => {
    expect(computeImpactDamage(200)).toBe(0)
    expect(computeImpactDamage(IMPACT_THRESHOLD)).toBe(0)
  })

  it('returns scaled damage above threshold', () => {
    const damage = computeImpactDamage(500)
    expect(damage).toBeCloseTo((500 - IMPACT_THRESHOLD) * IMPACT_DAMAGE_SCALE)
  })

  it('returns higher damage for faster impacts', () => {
    expect(computeImpactDamage(1000)).toBeGreaterThan(computeImpactDamage(500))
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/systems/physics.test.ts`
Expected: FAIL — `computeImpactDamage` not exported

- [ ] **Step 3: Add `computeImpactDamage` and impact detection to physics system**

In `src/systems/physics.ts`, extend existing imports and add new ones. The file already imports `{ transitionPawn, FROG_RADIUS }` from `'../entities/frog'` — keep that. Add:

```typescript
import { deterministicHypot } from '../core/math'
import type { Vec2 } from '../core/types'

export const IMPACT_THRESHOLD = 300
export const IMPACT_DAMAGE_SCALE = 0.05
```

Add the pure function:

```typescript
export function computeImpactDamage(deltaV: number): number {
  if (deltaV <= IMPACT_THRESHOLD) return 0
  return (deltaV - IMPACT_THRESHOLD) * IMPACT_DAMAGE_SCALE
}
```

Modify `runPhysicsSystem` to snapshot velocities and check impacts:

```typescript
export function runPhysicsSystem(world: World, _inputs: Map<string, InputFrame>): void {
  // Snapshot velocity and state for impact damage detection
  const velSnapshots = new Map<string, { vx: number; vy: number; inFlight: boolean }>()
  for (const frog of world.frogs.values()) {
    if (frog.state.t === 'Dead') continue
    const inFlight = frog.state.t === 'Flight' || frog.state.t === 'Jump'
    if (!inFlight) continue
    const body = world.rapier.getRigidBody(frog.rapierBodyHandle)
    const vel = body.linvel()
    velSnapshots.set(frog.id, { vx: vel.x, vy: vel.y, inFlight })
  }

  world.rapier.step(world.eventQueue)
  handleCollisions(world)

  // Impact damage: check before updateGroundContact transitions Flight/Jump → Idle
  for (const [frogId, snap] of velSnapshots) {
    const frog = world.frogs.get(frogId)
    if (!frog || frog.state.t === 'Dead') continue
    const body = world.rapier.getRigidBody(frog.rapierBodyHandle)
    const vel = body.linvel()
    const deltaV = deterministicHypot(snap.vx - vel.x, snap.vy - vel.y)
    const damage = computeImpactDamage(deltaV)
    if (damage <= 0) continue

    frog.hp -= damage
    world.visualEvents.push({ t: 'damage', pos: body.translation() as Vec2, amount: damage })

    const ts = world.turnState
    if ((ts.t === 'PlayerTurn' || ts.t === 'Retreat') && frog.playerId === ts.playerId) {
      world.activeFrogDamaged = true
    }

    if (frog.hp <= 0) {
      transitionPawn(frog, 'hpZero')
      world.deathQueue.push(frog.id)
    } else {
      transitionPawn(frog, 'blasted')
    }
  }

  updateGroundContact(world)
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/systems/physics.test.ts`
Expected: PASS

- [ ] **Step 5: Run all tests**

Run: `npx vitest run`
Expected: PASS

- [ ] **Step 6: Commit**

```bash
git add src/systems/physics.ts tests/systems/physics.test.ts
git commit -m "feat: impact damage based on velocity change for frogs in Flight/Jump"
```

---

### Task 5: Turn interruption on active frog damage

**Files:**
- Modify: `src/systems/turns.ts`
- Modify: `tests/systems/turns.test.ts`

- [ ] **Step 1: Write failing tests for turn interruption**

In `tests/systems/turns.test.ts`, add import for `MAX_RESOLVE_TICKS` (already imported as `RETREAT_TICKS`, add `MAX_RESOLVE_TICKS`). Add a minimal World stub and tests:

```typescript
import { MAX_RESOLVE_TICKS } from '../../src/core/loop'
```

Add a `stubWorld` helper and tests:

```typescript
const stubWorld = (playerIds: string[], turnState: TurnState): any => ({
  frogs: stubFrogs(playerIds),
  turnState,
  playerOrder: playerIds,
  activeFrogDamaged: false,
  deathQueue: [],
  visualEvents: [],
  tick: 0,
})

describe('turn interruption on damage', () => {
  it('skips to ResolvingPhysics when activeFrogDamaged is true during PlayerTurn', () => {
    const world = stubWorld(['p1', 'p2'], {
      t: 'PlayerTurn', playerId: 'p1', ticksRemaining: 100, phase: { t: 'Moving' },
    })
    world.activeFrogDamaged = true
    runTurnSystem(world, new Map())
    expect(world.turnState.t).toBe('ResolvingPhysics')
    expect(world.turnState.playerId).toBe('p1')
    expect(world.turnState.ticksRemaining).toBe(MAX_RESOLVE_TICKS)
    expect(world.activeFrogDamaged).toBe(false)
  })

  it('skips to ResolvingPhysics when activeFrogDamaged is true during Retreat', () => {
    const world = stubWorld(['p1', 'p2'], {
      t: 'Retreat', playerId: 'p1', ticksRemaining: 100,
    })
    world.activeFrogDamaged = true
    runTurnSystem(world, new Map())
    expect(world.turnState.t).toBe('ResolvingPhysics')
    expect(world.turnState.playerId).toBe('p1')
    expect(world.activeFrogDamaged).toBe(false)
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/systems/turns.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement turn interruption in `runTurnSystem`**

In `src/systems/turns.ts`, at the top of `runTurnSystem`, before `applyTurnInputs`:

```typescript
export function runTurnSystem(world: World, inputs: Map<string, InputFrame>): void {
  // Turn interruption: active frog took damage → skip to ResolvingPhysics
  if (world.activeFrogDamaged) {
    world.activeFrogDamaged = false
    const ts = world.turnState
    if (ts.t === 'PlayerTurn' || ts.t === 'Retreat') {
      // Release tongue if mid-swing
      const frog = [...world.frogs.values()].find(f => f.playerId === ts.playerId)
      if (frog) releaseTongue(frog, world)
      world.turnState = { t: 'ResolvingPhysics', playerId: ts.playerId, ticksRemaining: MAX_RESOLVE_TICKS }
      return
    }
  }

  applyTurnInputs(world, inputs)
  // ... rest unchanged
```

Add `MAX_RESOLVE_TICKS` to the imports from `../core/loop` if not already present.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/systems/turns.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/systems/turns.ts tests/systems/turns.test.ts
git commit -m "feat: turn interruption — active frog damage skips to ResolvingPhysics"
```

---

### Task 6: Death queue turn state and processing

**Files:**
- Modify: `src/systems/turns.ts`
- Modify: `tests/systems/turns.test.ts`

Note: `damage.ts` was already extracted in Task 2, so `turns.ts` can import `explodeAt` from `./damage` without circular dependencies.

- [ ] **Step 1: Write failing tests for DeathQueue**

In `tests/systems/turns.test.ts`, add:

```typescript
describe('DeathQueue', () => {
  it('transitions from ResolvingPhysics to DeathQueue when deathQueue is non-empty', () => {
    const world = stubWorld(['p1', 'p2'], {
      t: 'ResolvingPhysics', playerId: 'p1', ticksRemaining: 1,
    })
    world.deathQueue = ['frog-1']
    runTurnSystem(world, new Map())
    expect(world.turnState.t).toBe('DeathQueue')
    expect((world.turnState as any).playerId).toBe('p1')
  })

  it('advances to next player turn when ResolvingPhysics ends and deathQueue is empty', () => {
    const world = stubWorld(['p1', 'p2'], {
      t: 'ResolvingPhysics', playerId: 'p1', ticksRemaining: 1,
    })
    runTurnSystem(world, new Map())
    expect(world.turnState.t).toBe('PlayerTurn')
    expect((world.turnState as any).playerId).toBe('p2')
  })

  it('counts down settleTicksRemaining when processing a death', () => {
    const world = stubWorld(['p1', 'p2'], {
      t: 'DeathQueue', playerId: 'p1', settleTicksRemaining: 50, currentFrogId: 'frog-1',
    })
    runTurnSystem(world, new Map())
    expect(world.turnState.t).toBe('DeathQueue')
    expect((world.turnState as any).settleTicksRemaining).toBe(49)
  })

  it('advances to next player turn when queue empty and settle done', () => {
    const world = stubWorld(['p1', 'p2', 'p3'], {
      t: 'DeathQueue', playerId: 'p1', settleTicksRemaining: 1, currentFrogId: 'frog-1',
    })
    // p2 died (frog-1), p1 and p3 alive — next turn should go to p2... but p2 dead, so p3
    frogFor(world.frogs, 'p2')!.state = { t: 'Dead' }
    runTurnSystem(world, new Map())
    expect(world.turnState.t).toBe('PlayerTurn')
    expect((world.turnState as any).playerId).toBe('p2')
  })

  it('triggers GameOver when only one player survives death queue', () => {
    const world = stubWorld(['p1', 'p2'], {
      t: 'DeathQueue', playerId: 'p1', settleTicksRemaining: 1, currentFrogId: 'frog-1',
    })
    frogFor(world.frogs, 'p2')!.state = { t: 'Dead' }
    runTurnSystem(world, new Map())
    expect(world.turnState.t).toBe('GameOver')
    expect((world.turnState as any).winner).toBe('p1')
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/systems/turns.test.ts`
Expected: FAIL

- [ ] **Step 3: Implement DeathQueue in `runTurnSystem`**

In `src/systems/turns.ts`, add constants and import:

```typescript
import { explodeAt } from './damage'

const DEATH_SETTLE_TICKS = 120
const DEATH_EXPLOSION_RADIUS = 80
const DEATH_EXPLOSION_DAMAGE = 35
```

Update `runTurnSystem` (full replacement):

```typescript
export function runTurnSystem(world: World, inputs: Map<string, InputFrame>): void {
  // Turn interruption: active frog took damage → skip to ResolvingPhysics
  if (world.activeFrogDamaged) {
    world.activeFrogDamaged = false
    const ts = world.turnState
    if (ts.t === 'PlayerTurn' || ts.t === 'Retreat') {
      const frog = [...world.frogs.values()].find(f => f.playerId === ts.playerId)
      if (frog) releaseTongue(frog, world)
      world.turnState = { t: 'ResolvingPhysics', playerId: ts.playerId, ticksRemaining: MAX_RESOLVE_TICKS }
      return
    }
  }

  // DeathQueue processing
  if (world.turnState.t === 'DeathQueue') {
    tickDeathQueue(world)
    return
  }

  applyTurnInputs(world, inputs)
  checkFiredResolution(world)

  const wasRetreat = world.turnState.t === 'Retreat'
  const prevState = world.turnState
  world.turnState = tickTurns(world.turnState, world.playerOrder, world.frogs)

  // If retreat just ended, force-release any frog still swinging on their tongue
  if (wasRetreat && world.turnState.t !== 'Retreat') {
    for (const frog of world.frogs.values()) releaseTongue(frog, world)
  }

  // Intercept: if ResolvingPhysics just ended, check death queue before advancing
  if (prevState.t === 'ResolvingPhysics' && world.turnState.t !== 'ResolvingPhysics') {
    if (world.deathQueue.length > 0) {
      world.turnState = {
        t: 'DeathQueue',
        playerId: (prevState as any).playerId,
        settleTicksRemaining: 0,
        currentFrogId: null,
      }
    }
  }
}
```

Add `tickDeathQueue`:

```typescript
function tickDeathQueue(world: World): void {
  const ts = world.turnState
  if (ts.t !== 'DeathQueue') return

  if (ts.currentFrogId === null) {
    // Pop next frog from queue and explode
    const frogId = world.deathQueue.shift()
    if (!frogId) {
      // Queue empty — advance to next player's turn using the stored playerId
      world.turnState = advanceTurn(world.playerOrder, world.frogs, ts.playerId)
      return
    }

    const frog = world.frogs.get(frogId)
    if (frog) {
      const body = world.rapier.getRigidBody(frog.rapierBodyHandle)
      const pos = body.translation()
      const explodePos = { x: pos.x, y: pos.y }

      // Remove frog from physics and world
      world.rapier.removeRigidBody(body)
      world.frogs.delete(frogId)

      // Explode at resting position — this may kill more frogs, pushing to deathQueue
      explodeAt(explodePos, DEATH_EXPLOSION_RADIUS, DEATH_EXPLOSION_DAMAGE, world)
      world.visualEvents.push({ t: 'deathExplosion', pos: explodePos, radius: DEATH_EXPLOSION_RADIUS })
    }

    world.turnState = {
      t: 'DeathQueue',
      playerId: ts.playerId,
      settleTicksRemaining: DEATH_SETTLE_TICKS,
      currentFrogId: frogId ?? null,
    }
    return
  }

  // Counting down settle time
  ts.settleTicksRemaining--
  if (ts.settleTicksRemaining <= 0) {
    ts.currentFrogId = null
    // Will pop next or advance on next tick
  }
}
```

- [ ] **Step 4: Run all tests**

Run: `npx vitest run`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/systems/turns.ts tests/systems/turns.test.ts
git commit -m "feat: death queue processing with sequential explosions and chain reactions"
```

---

### Task 7: Handle `deathExplosion` visual event and frog cleanup in animation

**Files:**
- Modify: `src/main.ts`
- Modify: `src/systems/animation.ts`

- [ ] **Step 1: Handle `deathExplosion` visual event in main.ts**

In `src/main.ts`, in the visual event drain loop (around line 324), add a case:

```typescript
case 'deathExplosion':
  spawnExplosion(vp.layers[2], ev.pos, ev.radius)
  addTrauma(cam.shake, 0.5)
  break
```

- [ ] **Step 2: Clean up frog GFX when frog removed from world**

In `src/systems/animation.ts`, at the start of `updateAnimation`, detect frogs that were removed from the world and clean up their GFX:

```typescript
export function updateAnimation(world: World, activeAimAngle?: number): void {
  // Clean up GFX for frogs removed from world (death explosion vaporized them)
  for (const [id, gfx] of frogGfxMap) {
    if (!world.frogs.has(id)) {
      gfx.root.destroy({ children: true })
      frogGfxMap.delete(id)
    }
  }

  // ... rest of existing code unchanged
```

- [ ] **Step 3: Run all tests**

Run: `npx vitest run`
Expected: PASS

- [ ] **Step 4: Commit**

```bash
git add src/main.ts src/systems/animation.ts
git commit -m "feat: death explosion visuals, camera shake, and frog sprite cleanup"
```

---

### Task 8: Integration testing and tuning

**Files:**
- All modified files from previous tasks

- [ ] **Step 1: Run full test suite**

Run: `npx vitest run`
Expected: All PASS

- [ ] **Step 2: Type check**

Run: `npx tsc --noEmit`
Expected: No errors

- [ ] **Step 3: Build check**

Run: `npm run build`
Expected: Build succeeds

- [ ] **Step 4: Commit any fixes**

If any type errors or build issues were found and fixed:

```bash
git add -u
git commit -m "fix: resolve type errors and build issues from knockback/deathqueue feature"
```
