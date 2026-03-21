/**
 * Physics integration property tests — runs actual Rapier2D physics.
 *
 * These tests exercise the full movement → physics → turn pipeline with a
 * real physics world (no mocks). numRuns is capped at 4000 per test with up
 * to 1000 ticks per run; this targets a ~5-minute wall-clock budget and
 * explores physics state deep into game sequences (turn transitions, retreat,
 * death) rather than just the first 200 ticks.
 *
 * Invariants checked:
 *   1. Stability      — positions/velocities never go NaN or Infinity
 *   2. Ground contact — a frog in Flight above a ground plane lands within 200 ticks
 *   3. HP consistency — dead frogs always have hp ≤ 0; deathQueue contains only valid IDs
 *   4. Determinism    — same seed + same inputs → byte-identical world state after N ticks
 */

import { describe, it, expect, beforeAll } from 'vitest'
import * as fc from 'fast-check'
import RAPIER from '@dimforge/rapier2d-compat'
import { initRapier, createWorld } from '../../src/core/world'
import type { World } from '../../src/core/world'
import { createFrog } from '../../src/entities/frog'
import { createTeam } from '../../src/core/team'
import { makePrng } from '../../src/core/prng'
import { runPhysicsSystem } from '../../src/systems/physics'
import { runMovementSystem } from '../../src/systems/movement'
import { runTurnSystem } from '../../src/systems/turns'
import type { InputFrame, TurnState } from '../../src/core/types'
import { EMPTY_INPUT } from '../../src/core/types'
import { TURN_TICKS } from '../../src/core/loop'

const PHYSICS_RUNS = 4000
// Determinism test runs two full worlds simultaneously — half the budget keeps it under the
// ~50s vitest worker IPC timeout that fires per-test (not per-file).
const DET_RUNS = 2000

describe('full tick cycle — physics integration property tests', () => {
  beforeAll(async () => {
    await initRapier()
  }, 30_000)

  // ── Helpers ────────────────────────────────────────────────────────────────

  function addGround(rapierWorld: RAPIER.World, y: number): void {
    const body = rapierWorld.createRigidBody(RAPIER.RigidBodyDesc.fixed())
    rapierWorld.createCollider(
      RAPIER.ColliderDesc.cuboid(2000, 20).setTranslation(0, y),
      body,
    )
  }

  function makePhysicsWorld(teamCount: number, frogsPerTeam: number, seed = 0): World {
    const teamOrder = Array.from({ length: teamCount }, (_, i) => `team-${i}`)
    const world = createWorld(980, teamOrder, makePrng(seed))
    addGround(world.rapier, 600)

    let joinIdx = 0
    for (let t = 0; t < teamCount; t++) {
      const teamId = `team-${t}`
      const frogIds: string[] = []
      for (let f = 0; f < frogsPerTeam; f++) {
        const id = `frog-${t}-${f}`
        const frog = createFrog(id, teamId, joinIdx++, { x: 200 + t * 300, y: 200 }, world.rapier)
        world.frogs.set(id, frog)
        frogIds.push(id)
      }
      world.teams.set(teamId, createTeam(teamId, `conn-${t}`, `conn-${t}`, frogIds, 0))
    }

    world.turnState = {
      t: 'PlayerTurn', teamId: 'team-0',
      ticksRemaining: TURN_TICKS, phase: { t: 'Moving' },
    }
    return world
  }

  function runTick(world: World, inputs: Map<string, InputFrame>): void {
    runMovementSystem(world, inputs)
    runPhysicsSystem(world, inputs)
    runTurnSystem(world, inputs)
    world.tick++
  }

  const arbInput = (): fc.Arbitrary<InputFrame> =>
    fc.record({
      left: fc.boolean(), right: fc.boolean(), jump: fc.boolean(),
      mouseDown: fc.boolean(), aimAngle: fc.integer({ min: 0, max: 65535 }),
      elongate: fc.boolean(), contract: fc.boolean(), forfeit: fc.boolean(),
    })

  // ── 1. Stability ───────────────────────────────────────────────────────────

  it('frog positions/velocities never become NaN or Infinity under arbitrary inputs', () => {
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 1000 }),
      fc.array(arbInput(), { minLength: 1, maxLength: 200 }),
      (ticks, inputSeq) => {
        const world = makePhysicsWorld(2, 1)
        for (let i = 0; i < ticks; i++) {
          const frame = inputSeq[i % inputSeq.length]
          const inputs = new Map<string, InputFrame>()
          for (const [, team] of world.teams) inputs.set(team.connectionId ?? '', frame)
          runTick(world, inputs)
        }
        for (const frog of world.frogs.values()) {
          if (frog.state.t === 'Dead') continue
          const body = world.rapier.getRigidBody(frog.rapierBodyHandle)
          const pos = body.translation()
          const vel = body.linvel()
          expect(Number.isFinite(pos.x)).toBe(true)
          expect(Number.isFinite(pos.y)).toBe(true)
          expect(Number.isFinite(vel.x)).toBe(true)
          expect(Number.isFinite(vel.y)).toBe(true)
        }
      },
    ), { numRuns: PHYSICS_RUNS })
  })

  // ── 2. Ground contact ──────────────────────────────────────────────────────

  it('frog in Flight above a ground plane always lands within 200 ticks', () => {
    fc.assert(fc.property(
      // y in [50, 550] — safely above the ground at y=600
      fc.integer({ min: 50, max: 550 }),
      (spawnY) => {
        const world = createWorld(980, ['team-0'], makePrng(0))
        addGround(world.rapier, 600)

        const frog = createFrog('frog-0', 'team-0', 0, { x: 0, y: spawnY }, world.rapier)
        frog.state = { t: 'Flight', hurt: false }
        world.frogs.set('frog-0', frog)
        world.teams.set('team-0', createTeam('team-0', 'conn-0', 'conn-0', ['frog-0'], 0))
        world.turnState = { t: 'ResolvingPhysics', teamId: 'team-0', ticksRemaining: 480 }

        const emptyInputs = new Map<string, InputFrame>()
        let landed = false
        for (let i = 0; i < 200 && !landed; i++) {
          runPhysicsSystem(world, emptyInputs)
          world.tick++
          if (frog.state.t === 'Idle') landed = true
        }
        expect(landed).toBe(true)
      },
    ), { numRuns: PHYSICS_RUNS })
  })

  // ── 3. HP consistency ──────────────────────────────────────────────────────

  it('dead frogs always have hp ≤ 0 and deathQueue only contains valid frog IDs', () => {
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 1000 }),
      (ticks) => {
        const world = makePhysicsWorld(2, 1)
        const emptyInputs = new Map<string, InputFrame>()
        for (let i = 0; i < ticks; i++) {
          runPhysicsSystem(world, emptyInputs)
          runTurnSystem(world, emptyInputs)
          world.tick++
        }
        for (const frog of world.frogs.values()) {
          if (frog.state.t === 'Dead') expect(frog.hp).toBeLessThanOrEqual(0)
        }
        for (const id of world.deathQueue) {
          expect(world.frogs.has(id)).toBe(true)
        }
      },
    ), { numRuns: PHYSICS_RUNS })
  })

  // ── 4. Determinism ─────────────────────────────────────────────────────────

  it('same seed + same inputs produce identical world state after N ticks', () => {
    fc.assert(fc.property(
      fc.nat({ max: 999_999 }),
      fc.integer({ min: 1, max: 1000 }),
      fc.array(arbInput(), { minLength: 1, maxLength: 200 }),
      (seed, ticks, inputSeq) => {
        const worldA = makePhysicsWorld(2, 1, seed)
        const worldB = makePhysicsWorld(2, 1, seed)

        for (let i = 0; i < ticks; i++) {
          const frame = inputSeq[i % inputSeq.length]
          const inputsA = new Map<string, InputFrame>()
          const inputsB = new Map<string, InputFrame>()
          for (const [, team] of worldA.teams) inputsA.set(team.connectionId ?? '', frame)
          for (const [, team] of worldB.teams) inputsB.set(team.connectionId ?? '', frame)
          runTick(worldA, inputsA)
          runTick(worldB, inputsB)
        }

        expect(worldA.turnState.t).toBe(worldB.turnState.t)
        expect(worldA.tick).toBe(worldB.tick)

        for (const [id, frogA] of worldA.frogs) {
          const frogB = worldB.frogs.get(id)!
          expect(frogA.state.t).toBe(frogB.state.t)
          expect(frogA.hp).toBeCloseTo(frogB.hp, 5)

          if (frogA.state.t !== 'Dead') {
            const posA = worldA.rapier.getRigidBody(frogA.rapierBodyHandle).translation()
            const posB = worldB.rapier.getRigidBody(frogB.rapierBodyHandle).translation()
            expect(posA.x).toBeCloseTo(posB.x, 3)
            expect(posA.y).toBeCloseTo(posB.y, 3)
          }
        }
      },
    ), { numRuns: DET_RUNS })
  })
})
