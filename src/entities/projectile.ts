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
    RAPIER.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y).setLinvel(vel.x, vel.y)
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
