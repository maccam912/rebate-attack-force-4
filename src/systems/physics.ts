import RAPIER from '@dimforge/rapier2d-compat'
import type { World } from '../core/world'
import type { InputFrame, Vec2 } from '../core/types'
import { handleCollisions } from './collisions'
import { transitionPawn, FROG_RADIUS } from '../entities/frog'
import { deterministicHypot } from '../core/math'

const GROUND_TOI = FROG_RADIUS + 4

export const IMPACT_THRESHOLD = 300
export const IMPACT_DAMAGE_SCALE = 0.05

export function computeImpactDamage(deltaV: number): number {
  if (deltaV <= IMPACT_THRESHOLD) return 0
  return (deltaV - IMPACT_THRESHOLD) * IMPACT_DAMAGE_SCALE
}

export function runPhysicsSystem(world: World, _inputs: Map<string, InputFrame>): void {
  // Snapshot velocity and state for impact damage detection.
  // Skip the active turn player's frog during PlayerTurn/Retreat — their position
  // is authoritative-snapped on non-active clients, so Rapier produces different
  // collision responses across clients, causing desync at the IMPACT_THRESHOLD edge.
  // Impact damage still applies to everyone during ResolvingPhysics/DeathQueue
  // (no snap running → all clients agree on physics).
  const ts = world.turnState
  const skipPlayerId = (ts.t === 'PlayerTurn' || ts.t === 'Retreat') ? ts.playerId : null

  const velSnapshots = new Map<string, { vx: number; vy: number }>()
  for (const frog of world.frogs.values()) {
    if (frog.state.t === 'Dead') continue
    if (frog.playerId === skipPlayerId) continue
    const inFlight = frog.state.t === 'Flight' || frog.state.t === 'Jump'
    if (!inFlight) continue
    const body = world.rapier.getRigidBody(frog.rapierBodyHandle)
    const vel = body.linvel()
    velSnapshots.set(frog.id, { vx: vel.x, vy: vel.y })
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

/** Transition frogs from Flight/Jump → Idle when they touch the ground. */
function updateGroundContact(world: World): void {
  for (const frog of world.frogs.values()) {
    if (frog.state.t !== 'Flight' && frog.state.t !== 'Jump') continue
    const body = world.rapier.getRigidBody(frog.rapierBodyHandle)
    const pos = body.translation()
    const ray = new RAPIER.Ray(pos, { x: 0, y: 1 })
    const hit = world.rapier.castRay(ray, GROUND_TOI, true, undefined, undefined, undefined, body)
    if (hit !== null) transitionPawn(frog, 'groundContact')
  }
}
