import * as PIXI from 'pixi.js'
import type { Vec2 } from '../core/types'
import { FROG_RADIUS } from '../entities/frog'

const EYE_R = 5, PUPIL_R = 3

export type FrogGfx = {
  root: PIXI.Container
  body: PIXI.Graphics
  lEye: PIXI.Graphics
  rEye: PIXI.Graphics
  lLeg: PIXI.Graphics
  rLeg: PIXI.Graphics
}

export function createFrogGfx(color: number): FrogGfx {
  const root = new PIXI.Container()
  const body = new PIXI.Graphics()
  const lEye = new PIXI.Graphics(), rEye = new PIXI.Graphics()
  const lLeg = new PIXI.Graphics(), rLeg = new PIXI.Graphics()
  root.addChild(lLeg, rLeg, body, lEye, rEye)
  redrawBody(body, color)
  lEye.x = -FROG_RADIUS * 0.4; lEye.y = -FROG_RADIUS * 0.3
  rEye.x =  FROG_RADIUS * 0.4; rEye.y = -FROG_RADIUS * 0.3
  return { root, body, lEye, rEye, lLeg, rLeg }
}

export function updateFrogGfx(
  gfx: FrogGfx,
  color: number,
  vel: Vec2,
  danger: Vec2 | null,
  rootPos: Vec2,
  hurt: boolean,
  mouseDir: Vec2 | null,
  tick: number,
  jumpCharge?: number,  // 0..1 fraction of charge complete
): void {
  const speed = Math.hypot(vel.x, vel.y)
  const K = 0.0006
  if (jumpCharge !== undefined) {
    // Squat: compress vertically, widen horizontally
    gfx.body.scale.set(1 + jumpCharge * 0.35, 1 - jumpCharge * 0.4)
  } else {
    gfx.body.scale.set(1 + speed * K, 1 - speed * K * 0.5)
  }

  // Eyes follow mouse aim for active frog; otherwise track nearest threat
  const eyeDir = mouseDir
    ? mouseDir
    : danger
      ? norm({ x: danger.x - rootPos.x, y: danger.y - rootPos.y })
      : { x: 0, y: -1 }
  drawEye(gfx.lEye, eyeDir, hurt)
  drawEye(gfx.rEye, eyeDir, hurt)

  void color  // reserved for weapon-selection tint

  updateLegs(gfx.lLeg, gfx.rLeg, vel, tick)
}

function updateLegs(lLeg: PIXI.Graphics, rLeg: PIXI.Graphics, vel: Vec2, tick: number): void {
  const THIGH = FROG_RADIUS * 0.85
  const SHIN  = FROG_RADIUS * 0.80
  const HIP_X = FROG_RADIUS * 0.38
  const HIP_Y = FROG_RADIUS * 0.45

  const walkSpeed = Math.abs(vel.x)
  const airborne  = Math.abs(vel.y) > 80
  // Walk cycle: speed-scaled phase advance each tick
  const cycleRate = Math.min(walkSpeed * 0.0022, 0.48)
  const walkPhase = walkSpeed > 12 ? tick * cycleRate : 0

  for (const [g, side, phOff] of [[lLeg, -1, 0], [rLeg, 1, Math.PI]] as [PIXI.Graphics, number, number][]) {
    g.clear()

    // Swing angle from neutral (straight down = π/2)
    const swing = airborne
      ? side * 0.4                                     // splay when airborne
      : Math.sin(walkPhase + phOff) * 0.42            // stride when walking, near-zero when idle

    const hx = side * HIP_X
    const hy = HIP_Y

    // Thigh
    const ta  = Math.PI / 2 + swing
    const kx  = hx + Math.cos(ta) * THIGH
    const ky  = hy + Math.sin(ta) * THIGH

    // Shin: knee bends outward from body centre
    const sa  = ta + 0.6 * side
    const fx  = kx + Math.cos(sa) * SHIN
    const fy  = ky + Math.sin(sa) * SHIN

    g.moveTo(hx, hy).lineTo(kx, ky).lineTo(fx, fy)
      .stroke({ width: 3.5, color: 0x888888, cap: 'round', join: 'round' })
    g.circle(kx, ky, 2.5).fill(0x777777)   // knee knob
    g.circle(fx, fy, 3.5).fill(0x555555)   // foot pad
  }
}

function redrawBody(g: PIXI.Graphics, color: number): void {
  g.clear()
  g.circle(0, 0, FROG_RADIUS).fill(color)
}

function drawEye(g: PIXI.Graphics, dir: Vec2, closed: boolean): void {
  g.clear()
  g.circle(0, 0, EYE_R).fill(0xffffff)
  if (closed) {
    g.moveTo(-EYE_R, 0).lineTo(EYE_R, 0).stroke({ width: 2, color: 0x333333 })
  } else {
    const clampedDir = clampPupil(dir)
    g.circle(clampedDir.x * PUPIL_R, clampedDir.y * PUPIL_R, PUPIL_R - 1).fill(0x111111)
  }
}

/** Keep pupil inside eye white */
function clampPupil(dir: Vec2): Vec2 {
  const l = Math.hypot(dir.x, dir.y) || 1
  return { x: dir.x / l, y: dir.y / l }
}

function norm(v: Vec2): Vec2 {
  const l = Math.hypot(v.x, v.y) || 1
  return { x: v.x / l, y: v.y / l }
}
