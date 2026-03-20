import * as PIXI from 'pixi.js'
import type { Vec2 } from '../core/types'
import { FROG_RADIUS } from '../entities/frog'
import {
  solveTwoBoneIK, updateFootAnchors, createLegState,
  type LegState, THIGH, SHIN, HIP_X, HIP_Y, LEG_REACH,
} from './frog-ik'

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
  legState: LegState
  tongueRetractTimer: number
  tongueRetractFrom: Vec2 | null
  mouth: PIXI.Graphics
  healthLabel: PIXI.Text
  bodyGroup: PIXI.Container
  tumbleAngle: number
  tumbleSpeed: number
}

export function createFrogGfx(color: number, frogIndex: number): FrogGfx {
  const root = new PIXI.Container()
  const body = new PIXI.Graphics()
  const lEye = new PIXI.Graphics(), rEye = new PIXI.Graphics()
  const lLeg = new PIXI.Graphics(), rLeg = new PIXI.Graphics()
  const mouth = new PIXI.Graphics()
  const healthLabel = new PIXI.Text({
    text: '100',
    style: { fontSize: 11, fill: 0xffffff, fontWeight: 'bold', stroke: { color: 0x000000, width: 3 } },
  })
  healthLabel.anchor.set(0.5, 1)
  healthLabel.y = -FROG_RADIUS * 1.6
  const bodyGroup = new PIXI.Container()
  bodyGroup.addChild(lLeg, rLeg, body, mouth, lEye, rEye)
  root.addChild(bodyGroup, healthLabel)
  redrawBody(body, color)
  lEye.x = -FROG_RADIUS * 0.5; lEye.y = -FROG_RADIUS * 0.75
  rEye.x =  FROG_RADIUS * 0.5; rEye.y = -FROG_RADIUS * 0.75
  return {
    root, body, lEye, rEye, lLeg, rLeg, mouth, healthLabel, bodyGroup,
    blinkTimer: 360 + frogIndex * 47,
    blinkInterval: 360 + Math.floor(Math.random() * 240),
    prevStateT: 'Idle',
    landSquashTimer: 0,
    legState: createLegState({ x: 0, y: 0 }),
    tongueRetractTimer: 0,
    tongueRetractFrom: null,
    tumbleAngle: 0,
    tumbleSpeed: 0,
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
  _tick: number,
  jumpCharge?: number,
): void {
  // Tumble rotation
  if (hurtFlight) {
    if (gfx.tumbleSpeed === 0) {
      gfx.tumbleSpeed = vel.x > 0 ? 0.15 : -0.15
      gfx.tumbleSpeed += (vel.y < 0 ? -0.05 : 0.05)
    }
    gfx.tumbleAngle += gfx.tumbleSpeed
  } else if (stateT === 'Idle' || stateT === 'Walk' || stateT === 'Dead') {
    gfx.tumbleAngle *= 0.85
    if (Math.abs(gfx.tumbleAngle) < 0.01) gfx.tumbleAngle = 0
    gfx.tumbleSpeed = 0
  }
  gfx.bodyGroup.rotation = gfx.tumbleAngle

  // Detect state transitions
  const prevState = gfx.prevStateT
  gfx.prevStateT = stateT

  // Land squash: triggered when Flight → Idle
  if (prevState === 'Flight' && stateT === 'Idle') {
    gfx.landSquashTimer = 20
  }
  if (gfx.landSquashTimer > 0) gfx.landSquashTimer--

  // Squash & stretch
  let scaleX = 1, scaleY = 1
  if (stateT === 'Dead') {
    // No squash/stretch for dead frogs
  } else if (jumpCharge !== undefined) {
    scaleX = 1 + jumpCharge * 0.35
    scaleY = 1 - jumpCharge * 0.4
  } else if (stateT === 'Flight' && vel.y < -200) {
    scaleX = 0.7
    scaleY = 1.4
  } else if (gfx.landSquashTimer > 0) {
    const t = gfx.landSquashTimer
    if (t > 12) {
      scaleX = 1.25
      scaleY = 0.75
    } else {
      const progress = 1 - t / 12
      const elastic = 1 + Math.sin(progress * Math.PI * 2.5) * 0.15 * (1 - progress)
      scaleX = elastic
      scaleY = 2 - elastic
    }
  } else {
    const speed = Math.hypot(vel.x, vel.y)
    const K = 0.0006
    scaleX = 1 + speed * K
    scaleY = 1 - speed * K * 0.5
  }
  gfx.body.scale.set(scaleX, scaleY)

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

  // Override leg positions during jump phases
  if (jumpCharge !== undefined) {
    const tuck = jumpCharge
    gfx.legState.leftFoot = {
      x: rootPos.x - HIP_X * (1 - tuck * 0.5),
      y: rootPos.y + LEG_REACH * (1 - tuck * 0.4),
    }
    gfx.legState.rightFoot = {
      x: rootPos.x + HIP_X * (1 - tuck * 0.5),
      y: rootPos.y + LEG_REACH * (1 - tuck * 0.4),
    }
  }

  updateLegs(gfx.lLeg, gfx.rLeg, gfx.legState, rootPos, vel, color, stateT)
}

export function drawMouth(
  g: PIXI.Graphics, open: boolean, direction: Vec2 | null, bodyColor: number,
): void {
  g.clear()
  if (!open || !direction) {
    g.moveTo(-FROG_RADIUS * 0.2, FROG_RADIUS * 0.15)
    g.quadraticCurveTo(0, FROG_RADIUS * 0.35, FROG_RADIUS * 0.2, FROG_RADIUS * 0.15)
    g.stroke({ width: 1.5, color: darkenColor(bodyColor, 0.3) })
    return
  }
  const mx = direction.x * FROG_RADIUS * 0.5
  const my = direction.y * FROG_RADIUS * 0.3 + FROG_RADIUS * 0.1
  g.ellipse(mx, my, 4, 3).fill(darkenColor(bodyColor, 0.5))
}

function updateLegs(
  lLeg: PIXI.Graphics, rLeg: PIXI.Graphics,
  legState: LegState, bodyPos: Vec2, vel: Vec2, color: number, stateT: string,
): void {
  const airborne = Math.abs(vel.y) > 80
    || stateT === 'Tongue' || stateT === 'Flight' || stateT === 'ChargingJump'
  updateFootAnchors(legState, bodyPos, airborne)

  const legColor = darkenColor(color, 0.25)

  for (const [g, side, foot] of [
    [lLeg, -1, legState.leftFoot],
    [rLeg, 1, legState.rightFoot],
  ] as [PIXI.Graphics, number, Vec2][]) {
    g.clear()

    const hx = side * HIP_X
    const hy = HIP_Y

    // Foot in local coords (root is at bodyPos)
    const localFootX = foot.x - bodyPos.x
    const localFootY = foot.y - bodyPos.y

    const knee = solveTwoBoneIK(
      { x: hx, y: hy },
      { x: localFootX, y: localFootY },
      THIGH, SHIN, side,
    )

    // Bendy tube thigh: hip → knee
    const thighCtrlX = (hx + knee.x) / 2 + side * 2
    const thighCtrlY = (hy + knee.y) / 2
    g.moveTo(hx, hy)
    g.quadraticCurveTo(thighCtrlX, thighCtrlY, knee.x, knee.y)
    g.stroke({ width: 4.5, color: legColor, cap: 'round' })

    // Bendy tube shin: knee → foot
    const shinCtrlX = (knee.x + localFootX) / 2 + side * 1.5
    const shinCtrlY = (knee.y + localFootY) / 2
    g.moveTo(knee.x, knee.y)
    g.quadraticCurveTo(shinCtrlX, shinCtrlY, localFootX, localFootY)
    g.stroke({ width: 4, color: legColor, cap: 'round' })

    // Oval pad foot
    g.ellipse(localFootX, localFootY, 5, 3.5).fill(darkenColor(color, 0.35))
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
