import type { World } from '../core/world'
import type { InputFrame } from '../core/types'
import { handleCollisions } from './collisions'

export function runPhysicsSystem(world: World, _inputs: Map<string, InputFrame>): void {
  world.rapier.step(world.eventQueue)
  handleCollisions(world)

  // Sync Rapier sleep state → check for ResolvingPhysics completion
  // (handled in turns system via rapier body sleep checks)
}
