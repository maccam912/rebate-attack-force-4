import RAPIER from '@dimforge/rapier2d-compat'
import type { Crate, WeaponType } from '../core/types'
import type { World } from '../core/world'
import { randInt, pick } from '../core/prng'
import { onCrateCollected } from '../systems/turns'

const CRATE_HALF = 10  // matches the 20×20 visual square
const WEAPONS: WeaponType[] = ['bazooka', 'grenade', 'shotgun', 'dynamite', 'golfclub']

let crateSeq = 0

export function spawnCrate(world: World, mapWidth: number): Crate {
  const x = randInt(world.prng, 100, mapWidth - 100)
  const y = -30  // spawn above map, fall onto terrain

  const body = world.rapier.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(x, y)
      .setLinearDamping(4.0)
      .setAngularDamping(3.0)
  )
  world.rapier.createCollider(
    RAPIER.ColliderDesc.cuboid(CRATE_HALF, CRATE_HALF)
      .setMass(2.0)
      .setFriction(8.0)
      .setRestitution(0.05)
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
