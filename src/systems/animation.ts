import type { World } from '../core/world'
import type { FrogGfx } from '../render/frog-gfx'
import { updateFrogGfx } from '../render/frog-gfx'
import type { Vec2 } from '../core/types'

const frogGfxMap = new Map<string, FrogGfx>()

export function registerFrogGfx(frogId: string, gfx: FrogGfx): void {
  frogGfxMap.set(frogId, gfx)
}

export function updateAnimation(world: World): void {
  for (const [id, frog] of world.frogs) {
    const gfx = frogGfxMap.get(id)
    if (!gfx || frog.state.t === 'Dead') continue

    const body = world.rapier.getRigidBody(frog.rapierBodyHandle)
    const vel = body.linvel()
    const pos = body.translation()

    let danger: Vec2 | null = null
    let dangerDist = Infinity
    for (const [oid, other] of world.frogs) {
      if (oid === id || other.state.t === 'Dead') continue
      const op = world.rapier.getRigidBody(other.rapierBodyHandle).translation()
      const d = Math.hypot(op.x - pos.x, op.y - pos.y)
      if (d < dangerDist) { dangerDist = d; danger = op }
    }
    for (const proj of world.projectiles.values()) {
      if (proj.state.t === 'Exploded') continue
      const pp = world.rapier.getRigidBody(proj.rapierBodyHandle).translation()
      const d = Math.hypot(pp.x - pos.x, pp.y - pos.y)
      if (d < dangerDist) { dangerDist = d; danger = pp }
    }

    const tonguePoints: Vec2[] = []
    if (frog.state.t === 'Tongue') {
      const ph = frog.state.phase
      if (ph.t === 'Attached') {
        tonguePoints.push(pos, ...ph.wrapPoints, ph.anchorPos)
      } else if (ph.t === 'Travelling') {
        tonguePoints.push(pos, ph.tipPos)
      }
    }

    const hurt = frog.state.t === 'Flight' && frog.state.hurt
    updateFrogGfx(gfx, frog.color, vel, danger, pos, hurt, tonguePoints)
  }
}
