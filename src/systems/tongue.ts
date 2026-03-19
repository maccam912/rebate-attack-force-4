import RAPIER from '@dimforge/rapier2d-compat'
import type { Vec2, InputFrame, Frog } from '../core/types'
import type { World } from '../core/world'
import { PHYSICS_STEP, TONGUE_SPEED, MAX_TONGUE_LENGTH, BUNGEE_FACTOR } from '../core/loop'
import { FROG_RADIUS } from '../entities/frog'

const BUNGEE_SPRING = 0.08
const ELONGATE_RATE = 3
const SWING_IMPULSE = 4.5

/** Returns new tip position, or null if max length exceeded. tipPos is relative to frog mouth (origin). */
export function advanceTongueTip(
  tipPos: Vec2,
  direction: Vec2,
  speed: number,
  dt: number,
  maxLength = MAX_TONGUE_LENGTH,
): Vec2 | null {
  const nx = tipPos.x + direction.x * speed * dt
  const ny = tipPos.y + direction.y * speed * dt
  if (Math.hypot(nx, ny) >= maxLength) return null
  return { x: nx, y: ny }
}

/** Returns updated wrap points array (immutable-style — returns new array). */
export function computeWrapPoints(
  frogPos: Vec2,
  anchorPos: Vec2,
  existing: Vec2[],
  castRay: (a: Vec2, b: Vec2) => Vec2 | null,
): Vec2[] {
  const pts = [...existing]
  const topAnchor = pts.length > 0 ? pts[pts.length - 1] : anchorPos

  if (pts.length >= 2) {
    const secondTop = pts[pts.length - 2]
    if (!castRay(frogPos, secondTop)) {
      pts.pop()
      return pts
    }
  }

  const hit = castRay(frogPos, topAnchor)
  if (hit) pts.push(hit)
  return pts
}

const jointHandles = new Map<string, RAPIER.ImpulseJoint>()
const anchorBodies = new Map<string, RAPIER.RigidBody>()

export function updateTongue(frog: Frog, input: InputFrame, world: World): void {
  if (frog.state.t === 'Dead') return

  if (frog.state.t !== 'Tongue') {
    if (!input.mouseDown) return
    // Don't fire tongue while a shot is already in flight, or during brief post-fire cooldown
    const ts = world.turnState
    if (ts.t === 'PlayerTurn' && ts.phase.t === 'Fired') return
    if (world.tick - world.lastWeaponFiredTick < 30) return
    const angle = (input.aimAngle / 65536) * 2 * Math.PI
    const dir: Vec2 = { x: Math.cos(angle), y: Math.sin(angle) }
    const pos = world.rapier.getRigidBody(frog.rapierBodyHandle).translation()
    // Start tip just outside frog's collider so the first ray cast doesn't hit the frog itself
    const tipStart = { x: pos.x + dir.x * (FROG_RADIUS + 2), y: pos.y + dir.y * (FROG_RADIUS + 2) }
    frog.state = { t: 'Tongue', phase: { t: 'Travelling', tipPos: tipStart, direction: dir } }
    return
  }

  const phase = frog.state.phase

  if (phase.t === 'Travelling') {
    const frogPos = world.rapier.getRigidBody(frog.rapierBodyHandle).translation()
    const rel: Vec2 = { x: phase.tipPos.x - frogPos.x, y: phase.tipPos.y - frogPos.y }
    const next = advanceTongueTip(rel, phase.direction, TONGUE_SPEED, PHYSICS_STEP)

    if (!next) { frog.state = { t: 'Flight', hurt: false }; return }

    const ray = new RAPIER.Ray({ x: phase.tipPos.x, y: phase.tipPos.y }, phase.direction)
    const hit = world.rapier.castRay(ray, TONGUE_SPEED * PHYSICS_STEP, true)

    if (hit) {
      const hitPt: Vec2 = {
        x: phase.tipPos.x + phase.direction.x * hit.timeOfImpact,
        y: phase.tipPos.y + phase.direction.y * hit.timeOfImpact,
      }
      const dist = Math.hypot(hitPt.x - frogPos.x, hitPt.y - frogPos.y)
      const restLength = dist * BUNGEE_FACTOR
      frog.state = { t: 'Tongue', phase: { t: 'Attached', anchorPos: hitPt, restLength, totalLength: dist, wrapPoints: [] } }
      attachJoint(frog, hitPt, restLength, world)
    } else {
      phase.tipPos = { x: frogPos.x + next.x, y: frogPos.y + next.y }
    }
    return
  }

  if (phase.t === 'Attached') {
    if (!input.mouseDown) { detachJoint(frog, world); frog.state = { t: 'Flight', hurt: false }; return }

    if (phase.restLength > phase.totalLength) {
      phase.restLength = Math.max(phase.totalLength, phase.restLength - (phase.restLength - phase.totalLength) * BUNGEE_SPRING)
      refreshJoint(frog, phase, world)
    }
    if (input.elongate) { phase.restLength = Math.min(phase.restLength + ELONGATE_RATE, MAX_TONGUE_LENGTH); refreshJoint(frog, phase, world) }
    if (input.contract) { phase.restLength = Math.max(phase.restLength - ELONGATE_RATE, 20); refreshJoint(frog, phase, world) }

    const frogBody = world.rapier.getRigidBody(frog.rapierBodyHandle)
    const frogPos = frogBody.translation()
    const anchor = phase.wrapPoints.length > 0 ? phase.wrapPoints[phase.wrapPoints.length - 1] : phase.anchorPos
    const dx = anchor.x - frogPos.x, dy = anchor.y - frogPos.y
    const len = Math.hypot(dx, dy) || 1
    const tx = -dy / len, ty = dx / len
    if (input.left)  frogBody.applyImpulse({ x: -tx * SWING_IMPULSE, y: -ty * SWING_IMPULSE }, true)
    if (input.right) frogBody.applyImpulse({ x:  tx * SWING_IMPULSE, y:  ty * SWING_IMPULSE }, true)

    // Wrap points disabled — self-collision with frog body causes false hits
    phase.wrapPoints = []
  }
}

function attachJoint(frog: Frog, anchor: Vec2, restLength: number, world: World): void {
  detachJoint(frog, world)
  const anchorBody = world.rapier.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(anchor.x, anchor.y))
  const frogBody = world.rapier.getRigidBody(frog.rapierBodyHandle)
  const joint = world.rapier.createImpulseJoint(
    RAPIER.JointData.rope(restLength, {x:0,y:0}, {x:0,y:0}),
    frogBody, anchorBody, true,
  )
  jointHandles.set(frog.id, joint)
  anchorBodies.set(frog.id, anchorBody)
}

function detachJoint(frog: Frog, world: World): void {
  const joint = jointHandles.get(frog.id)
  if (joint) { world.rapier.removeImpulseJoint(joint, true); jointHandles.delete(frog.id) }
  const ab = anchorBodies.get(frog.id)
  if (ab) { world.rapier.removeRigidBody(ab); anchorBodies.delete(frog.id) }
}

/** Force-release a frog's tongue (e.g. when the turn/retreat expires mid-swing). */
export function releaseTongue(frog: Frog, world: World): void {
  if (frog.state.t !== 'Tongue') return
  detachJoint(frog, world)
  frog.state = { t: 'Flight', hurt: false }
}

function refreshJoint(frog: Frog, phase: { anchorPos: Vec2; restLength: number }, world: World): void {
  detachJoint(frog, world)
  attachJoint(frog, phase.anchorPos, phase.restLength, world)
}
