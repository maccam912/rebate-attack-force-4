import type { Vec2 } from '../core/types'
import type { World } from '../core/world'
import { transitionPawn } from '../entities/frog'
import { deterministicHypot } from '../core/math'

export const BLAST_FORCE = 600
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

    // Check if this is the active turn team's frog taking damage
    const ts = world.turnState
    if ((ts.t === 'PlayerTurn' || ts.t === 'Retreat') && frog.playerId === ts.teamId) {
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
