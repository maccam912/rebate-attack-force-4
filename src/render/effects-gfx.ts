import * as PIXI from 'pixi.js'
import type { Vec2 } from '../core/types'

type DamageNumber = {
  text: PIXI.Text
  vy: number
  life: number
}

const pool: DamageNumber[] = []
const active: DamageNumber[] = []

export function spawnDamageNumber(parent: PIXI.Container, pos: Vec2, damage: number): void {
  let dn = pool.pop()
  if (!dn) {
    dn = { text: new PIXI.Text({ text: '', style: { fontSize: 16, fill: 0xffffff, fontWeight: 'bold' } }), vy: 0, life: 0 }
  }
  dn.text.text = `-${Math.round(damage)}`
  dn.text.x = pos.x
  dn.text.y = pos.y
  dn.text.alpha = 1
  dn.vy = -2
  dn.life = 40
  parent.addChild(dn.text)
  active.push(dn)
}

type ExplosionOverlay = { g: PIXI.Graphics; radius: number; maxRadius: number; life: number }
const explosions: ExplosionOverlay[] = []

export function spawnExplosion(parent: PIXI.Container, pos: Vec2, radius: number): void {
  const g = new PIXI.Graphics()
  g.x = pos.x; g.y = pos.y
  parent.addChild(g)
  explosions.push({ g, radius: 0, maxRadius: radius, life: 20 })
}

export function updateEffects(): void {
  for (let i = active.length - 1; i >= 0; i--) {
    const dn = active[i]
    dn.text.y += dn.vy
    dn.text.alpha = dn.life / 40
    dn.life--
    if (dn.life <= 0) {
      dn.text.parent?.removeChild(dn.text)
      active.splice(i, 1)
      pool.push(dn)
    }
  }
  for (let i = explosions.length - 1; i >= 0; i--) {
    const ex = explosions[i]
    ex.radius = ex.maxRadius * (1 - ex.life / 20)
    ex.g.clear()
    ex.g.circle(0, 0, ex.radius).stroke({ width: 2, color: 0xff8800, alpha: ex.life / 20 })
    ex.life--
    if (ex.life <= 0) {
      ex.g.parent?.removeChild(ex.g)
      explosions.splice(i, 1)
    }
  }
}
