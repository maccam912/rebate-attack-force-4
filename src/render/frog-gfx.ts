import * as PIXI from 'pixi.js'
import type { Vec2 } from '../core/types'
import { FROG_RADIUS } from '../entities/frog'

export function lighten(hex: number, amount: number): number {
  const r = Math.min(255, ((hex >> 16) & 0xff) + (255 - ((hex >> 16) & 0xff)) * amount) | 0
  const g = Math.min(255, ((hex >> 8) & 0xff) + (255 - ((hex >> 8) & 0xff)) * amount) | 0
  const b = Math.min(255, (hex & 0xff) + (255 - (hex & 0xff)) * amount) | 0
  return (r << 16) | (g << 8) | b
}

export function darkenColor(hex: number, amount: number): number {
  const r = Math.max(0, ((hex >> 16) & 0xff) * (1 - amount)) | 0
  const g = Math.max(0, ((hex >> 8) & 0xff) * (1 - amount)) | 0
  const b = Math.max(0, (hex & 0xff) * (1 - amount)) | 0
  return (r << 16) | (g << 8) | b
}

const EYE_RX = 7, EYE_RY = 6, PUPIL_R = 3

export type EyeExpression = 'normal' | 'blink' | 'scared' | 'squint' | 'hurt' | 'dead'

export type FrogGfx = {
  root: PIXI.Container
  body: PIXI.Graphics
  lEye: PIXI.Graphics
  rEye: PIXI.Graphics
  lLeg: PIXI.Graphics
  rLeg: PIXI.Graphics
  blinkTimer: number
  blinkInterval: number
  prevStateT: string
  landSquashTimer: number
}

export function createFrogGfx(color: number, frogIndex: number): FrogGfx {
  const root = new PIXI.Container()
  const body = new PIXI.Graphics()
  const lEye = new PIXI.Graphics(), rEye = new PIXI.Graphics()
  const lLeg = new PIXI.Graphics(), rLeg = new PIXI.Graphics()
  root.addChild(lLeg, rLeg, body, lEye, rEye)
  redrawBody(body, color)
  lEye.x = -FROG_RADIUS * 0.5; lEye.y = -FROG_RADIUS * 0.75
  rEye.x =  FROG_RADIUS * 0.5; rEye.y = -FROG_RADIUS * 0.75
  return {
    root, body, lEye, rEye, lLeg, rLeg,
    blinkTimer: 360 + frogIndex * 47,
    blinkInterval: 360 + Math.floor(Math.random() * 240),
    prevStateT: 'Idle',
    landSquashTimer: 0,
  }
}

export function updateFrogGfx(
  gfx: FrogGfx,
  color: number,
  vel: Vec2,
  danger: Vec2 | null,
  rootPos: Vec2,
  stateT: string,
  hurtFlight: boolean,
  mouseDir: Vec2 | null,
  tick: number,
  jumpCharge?: number,
): void {
  const speed = Math.hypot(vel.x, vel.y)
  const K = 0.0006
  if (jumpCharge !== undefined) {
    gfx.body.scale.set(1 + jumpCharge * 0.35, 1 - jumpCharge * 0.4)
  } else {
    gfx.body.scale.set(1 + speed * K, 1 - speed * K * 0.5)
  }

  // Blink timer
  gfx.blinkTimer--
  if (gfx.blinkTimer <= 0) {
    gfx.blinkInterval = 360 + Math.floor(Math.random() * 240)
    gfx.blinkTimer = gfx.blinkInterval
  }
  const blinking = gfx.blinkTimer > 0 && gfx.blinkTimer <= 6

  // Determine eye expression
  let expression: EyeExpression = 'normal'
  if (stateT === 'Dead') {
    expression = 'dead'
  } else if (hurtFlight) {
    expression = 'hurt'
  } else if (stateT === 'ChargingJump') {
    expression = 'squint'
  } else if (blinking) {
    expression = 'blink'
  } else if (danger) {
    const dangerDist = Math.hypot(danger.x - rootPos.x, danger.y - rootPos.y)
    if (dangerDist < 150) expression = 'scared'
  }

  // Eyes follow mouse aim for active frog; otherwise track nearest threat
  const eyeDir = mouseDir
    ? mouseDir
    : danger
      ? norm({ x: danger.x - rootPos.x, y: danger.y - rootPos.y })
      : { x: 0, y: -1 }
  drawEye(gfx.lEye, eyeDir, expression, color)
  drawEye(gfx.rEye, eyeDir, expression, color)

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
  const R = FROG_RADIUS
  g.clear()
  // Egg/pear shape: narrower at top, wider at bottom
  g.moveTo(0, -R * 0.9)
  g.bezierCurveTo(-R * 1.1, -R * 0.9, -R * 1.3, -R * 0.1, -R * 1.15, R * 0.5)
  g.bezierCurveTo(-R * 1.0, R * 1.1, R * 1.0, R * 1.1, R * 1.15, R * 0.5)
  g.bezierCurveTo(R * 1.3, -R * 0.1, R * 1.1, -R * 0.9, 0, -R * 0.9)
  g.fill(color)

  // Lighter belly patch
  g.ellipse(0, R * 0.25, R * 0.65, R * 0.55)
  g.fill({ color: lighten(color, 0.4), alpha: 0.6 })
}

function drawEye(
  g: PIXI.Graphics, dir: Vec2, expression: EyeExpression, bodyColor: number,
): void {
  g.clear()

  const rx = expression === 'scared' ? EYE_RX + 1.5 : EYE_RX
  const ry = expression === 'scared' ? EYE_RY + 1.5 : EYE_RY

  // Eye white (elliptical with body-color stroke)
  g.ellipse(0, 0, rx, ry).fill(0xffffff)
  g.ellipse(0, 0, rx, ry).stroke({ width: 1.5, color: bodyColor })

  switch (expression) {
    case 'blink':
      g.moveTo(-EYE_RX, 0).lineTo(EYE_RX, 0).stroke({ width: 2, color: 0x333333 })
      break
    case 'hurt':
      g.moveTo(-4, -3).lineTo(4, 3).stroke({ width: 2.5, color: 0x111111, cap: 'round' })
      g.moveTo(-4, 3).lineTo(4, -3).stroke({ width: 2.5, color: 0x111111, cap: 'round' })
      break
    case 'dead':
      g.moveTo(-EYE_RX + 2, 0).lineTo(EYE_RX - 2, 0).stroke({ width: 2, color: 0x333333 })
      break
    case 'squint': {
      const clampedDir = clampPupil(dir)
      g.circle(clampedDir.x * (PUPIL_R + 0.5), clampedDir.y * (PUPIL_R + 0.5) + 1, PUPIL_R).fill(0x111111)
      g.circle(-1.5, -2, 1.8).fill({ color: 0xffffff, alpha: 0.7 })
      // Half-lid covering top of eye
      g.moveTo(-rx, -ry * 0.1)
      g.bezierCurveTo(-rx, -ry, rx, -ry, rx, -ry * 0.1)
      g.lineTo(rx, -ry * 0.4)
      g.bezierCurveTo(rx * 0.5, -ry * 0.1, -rx * 0.5, -ry * 0.1, -rx, -ry * 0.4)
      g.closePath()
      g.fill(bodyColor)
      break
    }
    case 'scared': {
      const cd = clampPupil(dir)
      g.circle(cd.x * (PUPIL_R + 0.5), cd.y * (PUPIL_R + 0.5), PUPIL_R - 1).fill(0x111111)
      g.circle(-1.5, -2, 1.8).fill({ color: 0xffffff, alpha: 0.7 })
      break
    }
    default: {
      const cd = clampPupil(dir)
      g.circle(cd.x * (PUPIL_R + 0.5), cd.y * (PUPIL_R + 0.5), PUPIL_R).fill(0x111111)
      g.circle(-1.5, -2, 1.8).fill({ color: 0xffffff, alpha: 0.7 })
      break
    }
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
