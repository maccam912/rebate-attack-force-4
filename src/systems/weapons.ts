import RAPIER from '@dimforge/rapier2d-compat'
import type { Vec2, Frog, Projectile, InputFrame, WeaponType } from '../core/types'
import type { World } from '../core/world'
import { spawnProjectile } from '../entities/projectile'
import { placeDynamite } from '../entities/dynamite'
import { onWeaponFired, onProjectileResolved } from './turns'
import { transitionPawn, FROG_RADIUS } from '../entities/frog'
import { MAX_GOLF_CHARGE_TICKS } from '../core/loop'
import { deterministicSin, deterministicCos, deterministicHypot } from '../core/math'
import { explodeAt, BLAST_FORCE, MAX_DAMAGE } from './damage'
import { activeFrogForTeam } from '../core/team'
const LAUNCH_SPEED = 600
const SHOTGUN_PELLETS = 5
const SHOTGUN_SPREAD = 0.15  // radians
/** Offset projectile spawn along aim to clear frog collider (frog radius + proj radius + margin). */
const PROJ_SPAWN_OFFSET = FROG_RADIUS + 6 + 4  // 24px
/** Offset shotgun ray origin along aim to clear frog collider. */
const RAY_SPAWN_OFFSET = FROG_RADIUS + 4  // 18px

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


export function runWeaponsSystem(world: World, inputs: Map<string, InputFrame>): void {
  const ts = world.turnState
  if (ts.t !== 'PlayerTurn') {
    tickFusesInWorld(world)
    return
  }

  const team = world.teams.get(ts.teamId)
  if (!team) { tickFusesInWorld(world); return }
  const activeFrog = activeFrogForTeam(team, world.frogs)
  if (!activeFrog || activeFrog.state.t === 'Dead') { tickFusesInWorld(world); return }

  const input = inputs.get(team.connectionId ?? '')
  if (!input) { tickFusesInWorld(world); return }

  const phase = ts.phase
  const isGrappling = activeFrog.state.t === 'Tongue' && activeFrog.state.phase.t === 'Attached'
  if (phase.t === 'WeaponSelected' && input.jump && isGrappling) {
    fireWeapon(activeFrog, phase.weapon, input, phase.chargeFrames, world)
  }

  tickFusesInWorld(world)
}

function fireWeapon(frog: Frog, weapon: WeaponType, input: InputFrame, chargeFrames: number, world: World): void {
  const body = world.rapier.getRigidBody(frog.rapierBodyHandle)
  const pos = body.translation()
  const angle = (input.aimAngle / 65536) * 2 * Math.PI

  world.lastWeaponFiredTick = world.tick

  switch (weapon) {
    case 'bazooka':
    case 'grenade': {
      const dx = deterministicCos(angle), dy = deterministicSin(angle)
      const spawnPos = { x: pos.x + dx * PROJ_SPAWN_OFFSET, y: pos.y + dy * PROJ_SPAWN_OFFSET }
      spawnProjectile(weapon, spawnPos, {
        x: dx * LAUNCH_SPEED,
        y: dy * LAUNCH_SPEED,
      }, world)
      onWeaponFired(world, null)  // resolveAtTick set dynamically on explosion
      break
    }
    case 'shotgun': {
      const pellets: { endPos: Vec2 }[] = []
      for (let i = 0; i < SHOTGUN_PELLETS; i++) {
        const pelletAngle = angle + (i - 2) * SHOTGUN_SPREAD
        const dir = { x: deterministicCos(pelletAngle), y: deterministicSin(pelletAngle) }
        const rayOrigin = { x: pos.x + dir.x * RAY_SPAWN_OFFSET, y: pos.y + dir.y * RAY_SPAWN_OFFSET }
        const hit = world.rapier.castRay(new RAPIER.Ray(rayOrigin, dir), 400 - RAY_SPAWN_OFFSET, true)
        if (hit && hit.collider) {
          const hitPos = { x: rayOrigin.x + dir.x * hit.timeOfImpact, y: rayOrigin.y + dir.y * hit.timeOfImpact }
          pellets.push({ endPos: { ...hitPos } })
          explodeAt(hitPos, 30, MAX_DAMAGE * 0.4, world, 1.5)
        } else {
          pellets.push({ endPos: { x: rayOrigin.x + dir.x * (400 - RAY_SPAWN_OFFSET), y: rayOrigin.y + dir.y * (400 - RAY_SPAWN_OFFSET) } })
        }
      }
      world.visualEvents.push({ t: 'shotgunBlast', pos: { x: pos.x + deterministicCos(angle) * RAY_SPAWN_OFFSET, y: pos.y + deterministicSin(angle) * RAY_SPAWN_OFFSET }, pellets })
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
      const dir = { x: deterministicCos(angle), y: deterministicSin(angle) }
      for (const other of world.frogs.values()) {
        if (other.id === frog.id || other.state.t === 'Dead') continue
        const otherBody = world.rapier.getRigidBody(other.rapierBodyHandle)
        const op = otherBody.translation()
        const dist = deterministicHypot(op.x - pos.x, op.y - pos.y)
        if (dist < 40) {
          otherBody.applyImpulse(
            { x: dir.x * BLAST_FORCE * 3 * strength, y: dir.y * BLAST_FORCE * 3 * strength },
            true,
          )
          const damage = 15 * strength
          other.hp -= damage
          world.visualEvents.push({ t: 'damage', pos: { x: op.x, y: op.y }, amount: damage })

          const ts = world.turnState
          if ((ts.t === 'PlayerTurn' || ts.t === 'Retreat') && other.playerId === ts.teamId) {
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
  }
}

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
