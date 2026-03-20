import RAPIER from '@dimforge/rapier2d-compat'
import type { World } from '../core/world'
import type { InputFrame } from '../core/types'
import { handleCollisions } from './collisions'
import { transitionPawn, FROG_RADIUS } from '../entities/frog'

const GROUND_TOI = FROG_RADIUS + 4

export function runPhysicsSystem(world: World, _inputs: Map<string, InputFrame>): void {
  world.rapier.step(world.eventQueue)
  handleCollisions(world)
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
