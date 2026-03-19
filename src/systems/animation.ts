import type { World } from '../core/world'
import type { FrogGfx } from '../render/frog-gfx'
import { updateFrogGfx } from '../render/frog-gfx'
import type { Vec2 } from '../core/types'

const frogGfxMap = new Map<string, FrogGfx>()

export function registerFrogGfx(frogId: string, gfx: FrogGfx): void {
  frogGfxMap.set(frogId, gfx)
}

export function updateAnimation(world: World, activeAimAngle?: number): void {
  const activePlayerId =
    world.turnState.t === 'PlayerTurn' ? world.turnState.playerId
    : world.turnState.t === 'Retreat'  ? world.turnState.playerId
    : null

  for (const [id, frog] of world.frogs) {
    const gfx = frogGfxMap.get(id)
    if (!gfx || frog.state.t === 'Dead') continue

    const body = world.rapier.getRigidBody(frog.rapierBodyHandle)
    const vel  = body.linvel()
    const pos  = body.translation()

    // Active frog: eyes follow mouse aim angle
    let mouseDir: Vec2 | null = null
    if (frog.playerId === activePlayerId && activeAimAngle !== undefined) {
      mouseDir = { x: Math.cos(activeAimAngle), y: Math.sin(activeAimAngle) }
    }

    // Inactive frogs: eyes track nearest threat
    let danger: Vec2 | null = null
    if (!mouseDir) {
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
    }

    gfx.root.x = pos.x
    gfx.root.y = pos.y

    const hurt = frog.state.t === 'Flight' && frog.state.hurt
    const jumpCharge = frog.state.t === 'ChargingJump'
      ? 1 - frog.state.ticksLeft / 60
      : undefined
    updateFrogGfx(gfx, frog.color, vel, danger, pos, hurt, mouseDir, world.tick, jumpCharge)
  }
}
