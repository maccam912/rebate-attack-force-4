import RAPIER from '@dimforge/rapier2d-compat'
import type { Vec2, InputFrame, Frog } from '../core/types'
import type { World } from '../core/world'
import { PHYSICS_STEP, TONGUE_SPEED, MAX_TONGUE_LENGTH, BUNGEE_FACTOR } from '../core/loop'
import { FROG_RADIUS } from '../entities/frog'
import { deterministicSin, deterministicCos, deterministicHypot } from '../core/math'

const BUNGEE_SPRING = 0.08
const ELONGATE_RATE = 3
const SWING_IMPULSE = 12
const WRAP_EPSILON = 3   // px — ignore terrain hits within this distance of the target anchor
const MAX_WRAP_POINTS = 10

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
  if (deterministicHypot(nx, ny) >= maxLength) return null
  return { x: nx, y: ny }
}

/** Returns updated wrap points array (immutable-style — returns new array).
 *  Unwraps when the frog has clear line-of-sight to the point before the outermost
 *  wrap point; wraps when the straight line to the current effective anchor is blocked. */
export function computeWrapPoints(
  frogPos: Vec2,
  anchorPos: Vec2,
  existing: Vec2[],
  castRay: (a: Vec2, b: Vec2) => Vec2 | null,
): Vec2[] {
  const pts = [...existing]
  const topAnchor = pts.length > 0 ? pts[pts.length - 1] : anchorPos

  // Unwrap: if frog has clear LOS to the point before the outermost wrap point, pop it
  if (pts.length > 0) {
    const beforeTop = pts.length >= 2 ? pts[pts.length - 2] : anchorPos
    if (!castRay(frogPos, beforeTop)) {
      pts.pop()
      return pts
    }
  }

  // Wrap: if the straight line to the current top anchor is blocked, add a wrap point
  if (pts.length < MAX_WRAP_POINTS) {
    const hit = castRay(frogPos, topAnchor)
    if (hit) pts.push(hit)
  }
  return pts
}

const jointHandles = new Map<string, RAPIER.ImpulseJoint>()
const anchorBodies = new Map<string, RAPIER.RigidBody>()

function getEffectiveAnchor(anchorPos: Vec2, wrapPoints: Vec2[]): Vec2 {
  return wrapPoints.length > 0 ? wrapPoints[wrapPoints.length - 1] : anchorPos
}

function getChainLength(anchorPos: Vec2, wrapPoints: Vec2[]): number {
  let len = 0
  let prev = anchorPos
  for (const wp of wrapPoints) { len += deterministicHypot(wp.x - prev.x, wp.y - prev.y); prev = wp }
  return len
}

export function updateTongue(frog: Frog, input: InputFrame, world: World): void {
  if (frog.state.t === 'Dead') return

  if (frog.state.t !== 'Tongue') {
    if (!input.mouseDown) return
    // Don't fire tongue while a shot is already in flight, or during brief post-fire cooldown
    const ts = world.turnState
    if (ts.t === 'PlayerTurn' && ts.phase.t === 'Fired') return
    if (world.tick - world.lastWeaponFiredTick < 30) return
    const angle = (input.aimAngle / 65536) * 2 * Math.PI
    const dir: Vec2 = { x: deterministicCos(angle), y: deterministicSin(angle) }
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
      const dist = deterministicHypot(hitPt.x - frogPos.x, hitPt.y - frogPos.y)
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
    const anchor = getEffectiveAnchor(phase.anchorPos, phase.wrapPoints)
    const dx = anchor.x - frogPos.x, dy = anchor.y - frogPos.y
    const len = deterministicHypot(dx, dy) || 1
    const tx = -dy / len, ty = dx / len
    if (input.left)  frogBody.applyImpulse({ x: -tx * SWING_IMPULSE, y: -ty * SWING_IMPULSE }, true)
    if (input.right) frogBody.applyImpulse({ x:  tx * SWING_IMPULSE, y:  ty * SWING_IMPULSE }, true)

    // Update wrap points each tick so the tongue hugs terrain instead of cutting through it.
    // Excluding the frog's own rigid body prevents false self-hit rays.
    const newWrapPoints = computeWrapPoints(
      frogPos,
      phase.anchorPos,
      phase.wrapPoints,
      (a, b) => castSegmentExcludeFrog(a, b, frogBody, world),
    )
    if (newWrapPoints.length !== phase.wrapPoints.length) {
      phase.wrapPoints = newWrapPoints
      refreshJoint(frog, phase, world)
    }
  }
}

/** Cast a segment from a to b excluding the frog's rigid body. Returns hit point or null.
 *  Hits within WRAP_EPSILON of b are ignored to avoid false positives at the target anchor. */
function castSegmentExcludeFrog(a: Vec2, b: Vec2, frogBody: RAPIER.RigidBody, world: World): Vec2 | null {
  const dx = b.x - a.x, dy = b.y - a.y
  const dist = deterministicHypot(dx, dy)
  if (dist < 0.001) return null
  const dir = { x: dx / dist, y: dy / dist }
  const ray = new RAPIER.Ray(a, dir)
  const hit = world.rapier.castRay(ray, dist, true, undefined, undefined, undefined, frogBody)
  if (!hit || hit.timeOfImpact >= dist - WRAP_EPSILON) return null
  return { x: a.x + dir.x * hit.timeOfImpact, y: a.y + dir.y * hit.timeOfImpact }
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

function refreshJoint(frog: Frog, phase: { anchorPos: Vec2; restLength: number; wrapPoints: Vec2[] }, world: World): void {
  const effectiveAnchor = getEffectiveAnchor(phase.anchorPos, phase.wrapPoints)
  const chainLen = getChainLength(phase.anchorPos, phase.wrapPoints)
  const effectiveRestLength = Math.max(1, phase.restLength - chainLen)
  detachJoint(frog, world)
  attachJoint(frog, effectiveAnchor, effectiveRestLength, world)
}
