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
  tongue: PIXI.Graphics
}

export function createFrogGfx(color: number): FrogGfx {
  const root = new PIXI.Container()
  const body = new PIXI.Graphics()
  const lEye = new PIXI.Graphics(), rEye = new PIXI.Graphics()
  const lLeg = new PIXI.Graphics(), rLeg = new PIXI.Graphics()
  const tongue = new PIXI.Graphics()
  root.addChild(lLeg, rLeg, body, tongue, lEye, rEye)
  redrawBody(body, color)
  lEye.x = -FROG_RADIUS * 0.4; lEye.y = -FROG_RADIUS * 0.3
  rEye.x =  FROG_RADIUS * 0.4; rEye.y = -FROG_RADIUS * 0.3
  return { root, body, lEye, rEye, lLeg, rLeg, tongue }
}

export function updateFrogGfx(
  gfx: FrogGfx,
  color: number,
  vel: Vec2,
  danger: Vec2 | null,
  rootPos: Vec2,
  hurt: boolean,
  tonguePoints: Vec2[],
): void {
  const speed = Math.hypot(vel.x, vel.y)
  const K = 0.0006
  gfx.body.scale.set(1 + speed * K, 1 - speed * K * 0.5)

  const dir = danger
    ? norm({ x: danger.x - rootPos.x, y: danger.y - rootPos.y })
    : { x: 0, y: -1 }
  drawEye(gfx.lEye, dir, hurt)
  drawEye(gfx.rEye, dir, hurt)

  // suppress unused warning — color is reserved for future use (weapon selection tint)
  void color

  gfx.tongue.clear()
  if (tonguePoints.length >= 2) {
    gfx.tongue.lineStyle(3, 0xff6666, 1)
    gfx.tongue.moveTo(tonguePoints[0].x - rootPos.x, tonguePoints[0].y - rootPos.y)
    for (let i = 1; i < tonguePoints.length; i++) {
      gfx.tongue.lineTo(tonguePoints[i].x - rootPos.x, tonguePoints[i].y - rootPos.y)
    }
  }
}

function redrawBody(g: PIXI.Graphics, color: number): void {
  g.clear()
  g.beginFill(color)
  g.drawCircle(0, 0, FROG_RADIUS)
  g.endFill()
}

function drawEye(g: PIXI.Graphics, dir: Vec2, closed: boolean): void {
  g.clear()
  g.beginFill(0xffffff); g.drawCircle(0, 0, EYE_R); g.endFill()
  if (closed) {
    g.lineStyle(2, 0x333333); g.moveTo(-EYE_R, 0); g.lineTo(EYE_R, 0)
  } else {
    g.beginFill(0x111111); g.drawCircle(dir.x * PUPIL_R, dir.y * PUPIL_R, PUPIL_R - 1); g.endFill()
  }
}

function norm(v: Vec2): Vec2 {
  const l = Math.hypot(v.x, v.y) || 1
  return { x: v.x / l, y: v.y / l }
}
