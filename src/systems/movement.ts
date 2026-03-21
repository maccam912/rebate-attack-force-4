import RAPIER from '@dimforge/rapier2d-compat'
import type { World } from '../core/world'
import type { InputFrame } from '../core/types'
import { activeFrogForTeam } from '../core/team'
import { FROG_RADIUS } from '../entities/frog'

const WALK_SPEED = 200   // px/s horizontal
const JUMP_SPEED = 500   // px/s upward (negative y)
const GROUND_TOI = FROG_RADIUS + 4  // ray distance threshold for ground detection
const JUMP_CHARGE_TICKS = 60        // ticks of squat before launching

export function runMovementSystem(world: World, inputs: Map<string, InputFrame>): void {
  const ts = world.turnState
  if (ts.t !== 'PlayerTurn' && ts.t !== 'Retreat') {
    // Cancel any pending jump charge if turn ended
    for (const frog of world.frogs.values()) {
      if (frog.state.t === 'ChargingJump') frog.state = { t: 'Idle' }
    }
    return
  }
  const team = world.teams.get(ts.teamId)
  if (!team) return
  const activeFrog = activeFrogForTeam(team, world.frogs)
  if (!activeFrog || activeFrog.state.t === 'Dead') return

  // Swing impulse handled by tongue.ts — skip velocity override when grappling
  if (activeFrog.state.t === 'Tongue') return

  const input = inputs.get(team.connectionId ?? '')
  if (!input) return

  const body = world.rapier.getRigidBody(activeFrog.rapierBodyHandle)
  const pos = body.translation()
  const vel = body.linvel()

  // Ground detection: short ray cast straight down, excluding frog's own body
  const ray = new RAPIER.Ray(pos, { x: 0, y: 1 })
  const hit = world.rapier.castRay(ray, GROUND_TOI, true, undefined, undefined, undefined, body)
  const onGround = hit !== null

  // Jump charge-up
  if (activeFrog.state.t === 'ChargingJump') {
    activeFrog.state.ticksLeft--
    if (activeFrog.state.ticksLeft <= 0) {
      activeFrog.state = { t: 'Flight', hurt: false }
      body.setLinvel({ x: vel.x, y: -JUMP_SPEED }, true)
      body.wakeUp()
    }
    return  // no other movement while charging
  }

  // Begin charge when Enter pressed on ground
  if (input.jump && onGround) {
    activeFrog.state = { t: 'ChargingJump', ticksLeft: JUMP_CHARGE_TICKS }
    return
  }

  let vx = vel.x
  if (input.right) vx = WALK_SPEED
  else if (input.left) vx = -WALK_SPEED

  body.setLinvel({ x: vx, y: vel.y }, true)
  body.wakeUp()
}
