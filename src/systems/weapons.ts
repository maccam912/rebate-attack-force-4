import RAPIER from '@dimforge/rapier2d-compat'
import type { Vec2, Frog, Projectile, InputFrame, WeaponType } from '../core/types'
import type { World } from '../core/world'
import { spawnProjectile } from '../entities/projectile'
import { placeDynamite } from '../entities/dynamite'
import { onWeaponFired, onProjectileResolved } from './turns'
import { transitionPawn } from '../entities/frog'
import { MAX_GOLF_CHARGE_TICKS } from '../core/loop'
import { deterministicSin, deterministicCos, deterministicHypot } from '../core/math'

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

/** Compute and apply explosion damage + blast frogs into hurt flight */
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
    const dist = deterministicHypot(dx, dy)
    const t = 1 - dist / radius
    if (t <= 0) continue  // outside blast radius
    frog.hp -= maxDamage * t
    const len = dist || 1
    applyImpulseCb(frog.id, { x: (dx / len) * BLAST_FORCE * t, y: (dy / len) * BLAST_FORCE * t })
    if (frog.hp <= 0) transitionPawn(frog, 'hpZero')
    else transitionPawn(frog, 'blasted')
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
      spawnProjectile(weapon, pos, {
        x: deterministicCos(angle) * LAUNCH_SPEED,
        y: deterministicSin(angle) * LAUNCH_SPEED,
      }, world)
      onWeaponFired(world, null)  // resolveAtTick set dynamically on explosion
      break
    }
    case 'shotgun': {
      const frogs = [...world.frogs.values()]
      const positions = new Map(frogs.map(f => [f.id, world.rapier.getRigidBody(f.rapierBodyHandle).translation() as Vec2]))
      const pellets: { endPos: Vec2 }[] = []
      for (let i = 0; i < SHOTGUN_PELLETS; i++) {
        const pelletAngle = angle + (i - 2) * SHOTGUN_SPREAD
        const dir = { x: deterministicCos(pelletAngle), y: deterministicSin(pelletAngle) }
        const hit = world.rapier.castRay(new RAPIER.Ray(pos, dir), 400, true)
        if (hit && hit.collider) {
          const hitPos = { x: pos.x + dir.x * hit.timeOfImpact, y: pos.y + dir.y * hit.timeOfImpact }
          pellets.push({ endPos: { ...hitPos } })
          explodeAt(hitPos, 30, MAX_DAMAGE * 0.4, frogs, positions, (frogId, impulse) => {
            world.rapier.getRigidBody(world.frogs.get(frogId)!.rapierBodyHandle).applyImpulse(impulse, true)
          })
        } else {
          pellets.push({ endPos: { x: pos.x + dir.x * 400, y: pos.y + dir.y * 400 } })
        }
      }
      world.visualEvents.push({ t: 'shotgunBlast', pos: { ...pos }, pellets })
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
        const op = world.rapier.getRigidBody(other.rapierBodyHandle).translation()
        const dist = deterministicHypot(op.x - pos.x, op.y - pos.y)
        if (dist < 40) {
          world.rapier.getRigidBody(other.rapierBodyHandle)
            .applyImpulse({ x: dir.x * BLAST_FORCE * 3 * strength, y: dir.y * BLAST_FORCE * 3 * strength }, true)
        }
      }
      world.visualEvents.push({ t: 'golfSwing', pos: { ...pos }, angle, strength })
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
      world.visualEvents.push({ t: 'explosion', pos: { ...dyn.pos }, radius: 120 })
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
  world.visualEvents.push({ t: 'explosion', pos: { x: pos.x, y: pos.y }, radius: 100 })

  onProjectileResolved(world)
}
