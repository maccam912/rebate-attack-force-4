import type { World } from '../core/world'
import type { FrogGfx } from '../render/frog-gfx'
import { updateFrogGfx, drawMouth } from '../render/frog-gfx'
import type { Vec2 } from '../core/types'

const frogGfxMap = new Map<string, FrogGfx>()

export function registerFrogGfx(frogId: string, gfx: FrogGfx): void {
  frogGfxMap.set(frogId, gfx)
}

export function getFrogGfx(frogId: string): FrogGfx | undefined {
  return frogGfxMap.get(frogId)
}

export function updateAnimation(world: World, activeAimAngle?: number): void {
  // Clean up GFX for frogs removed from world (death explosion vaporized them)
  for (const [id, gfx] of frogGfxMap) {
    if (!world.frogs.has(id)) {
      gfx.root.destroy({ children: true })
      frogGfxMap.delete(id)
    }
  }

  const activePlayerId =
    world.turnState.t === 'PlayerTurn' ? world.turnState.playerId
    : world.turnState.t === 'Retreat'  ? world.turnState.playerId
    : null

  for (const [id, frog] of world.frogs) {
    const gfx = frogGfxMap.get(id)
    if (!gfx) continue

    if (frog.state.t === 'Dead') {
      updateFrogGfx(gfx, frog.color, { x: 0, y: 0 }, null, { x: gfx.root.x, y: gfx.root.y },
        'Dead', false, null, world.tick)
      gfx.root.alpha = 0.5
      gfx.healthLabel.visible = false
      continue
    }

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
    gfx.root.alpha = 1

    // Tongue retract detection — must be before updateFrogGfx which overwrites prevStateT
    const wasTongue = gfx.prevStateT === 'Tongue'

    const hurtFlight = frog.state.t === 'Flight' && frog.state.hurt
    const jumpCharge = frog.state.t === 'ChargingJump'
      ? 1 - frog.state.ticksLeft / 60
      : undefined
    // Pass weapon only for the active frog during WeaponSelected phase
    let activeWeapon = frog.weapon
    if (frog.playerId !== activePlayerId) activeWeapon = null
    if (world.turnState.t === 'PlayerTurn' && world.turnState.phase.t !== 'WeaponSelected') activeWeapon = null

    updateFrogGfx(gfx, frog.color, vel, danger, pos,
      frog.state.t, hurtFlight, mouseDir, world.tick, jumpCharge, activeWeapon)

    // Tongue retract visual trigger
    if (wasTongue && frog.state.t !== 'Tongue') {
      gfx.tongueRetractTimer = 6
    }
    if (gfx.tongueRetractTimer > 0) gfx.tongueRetractTimer--

    // Mouth
    const tongueOut = frog.state.t === 'Tongue'
    let tongueDir: Vec2 | null = null
    if (frog.state.t === 'Tongue') {
      const ph = frog.state.phase
      if (ph.t === 'Travelling') {
        tongueDir = ph.direction
      } else if (ph.t === 'Attached') {
        const dx = ph.anchorPos.x - pos.x, dy = ph.anchorPos.y - pos.y
        const l = Math.hypot(dx, dy) || 1
        tongueDir = { x: dx / l, y: dy / l }
      }
    }
    drawMouth(gfx.mouth, tongueOut, tongueDir, frog.color)

    gfx.healthLabel.visible = true
    gfx.healthLabel.text = String(Math.max(0, Math.round(frog.hp)))
  }
}
