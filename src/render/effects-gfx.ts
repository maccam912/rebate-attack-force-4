import * as PIXI from 'pixi.js'
import type { Vec2 } from '../core/types'
import { emit, type ParticlePool } from './particles'

// ── Damage Numbers ───────────────────────────────────────────────────
type DamageNumber = {
  text: PIXI.Text
  vy: number
  life: number
}

const dmgPool: DamageNumber[] = []
const dmgActive: DamageNumber[] = []

export function spawnDamageNumber(parent: PIXI.Container, pos: Vec2, damage: number): void {
  let dn = dmgPool.pop()
  if (!dn) {
    dn = {
      text: new PIXI.Text({ text: '', style: { fontSize: 16, fill: 0xffffff, fontWeight: 'bold', stroke: { color: 0x000000, width: 3 } } }),
      vy: 0, life: 0,
    }
  }
  dn.text.text = `-${Math.round(damage)}`
  dn.text.x = pos.x
  dn.text.y = pos.y
  dn.text.alpha = 1
  dn.vy = -2
  dn.life = 40
  parent.addChild(dn.text)
  dmgActive.push(dn)
}

// ── Layered Fireball Explosions ──────────────────────────────────────
type ExplosionFX = {
  container: PIXI.Container
  flash: PIXI.Graphics
  fireball: PIXI.Graphics
  shockwave: PIXI.Graphics
  radius: number
  life: number
  maxLife: number
  spawned: boolean
}

const explosions: ExplosionFX[] = []

export function spawnExplosion(parent: PIXI.Container, pos: Vec2, radius: number): void {
  const container = new PIXI.Container()
  container.x = pos.x
  container.y = pos.y

  const flash = new PIXI.Graphics()
  const fireball = new PIXI.Graphics()
  const shockwave = new PIXI.Graphics()
  container.addChild(flash, fireball, shockwave)
  parent.addChild(container)

  explosions.push({
    container, flash, fireball, shockwave,
    radius, life: 30, maxLife: 30, spawned: false,
  })
}

// ── Shotgun Blast ────────────────────────────────────────────────────
type ShotgunFX = {
  container: PIXI.Container
  flash: PIXI.Graphics
  trails: PIXI.Graphics
  lines: { fromX: number; fromY: number; toX: number; toY: number }[]
  life: number
  maxLife: number
}

const shotgunEffects: ShotgunFX[] = []

export function spawnShotgunBlast(
  parent: PIXI.Container, pos: Vec2,
  pellets: { endPos: Vec2 }[], particlePool: ParticlePool,
): void {
  const container = new PIXI.Container()
  const flash = new PIXI.Graphics()
  flash.circle(pos.x, pos.y, 14).fill({ color: 0xffffcc, alpha: 0.9 })
  flash.circle(pos.x, pos.y, 8).fill({ color: 0xffffff, alpha: 1 })
  container.addChild(flash)

  const trails = new PIXI.Graphics()
  container.addChild(trails)

  const lines = pellets.map(p => ({
    fromX: pos.x, fromY: pos.y,
    toX: p.endPos.x, toY: p.endPos.y,
  }))

  parent.addChild(container)
  shotgunEffects.push({ container, flash, trails, lines, life: 8, maxLife: 8 })

  for (const p of pellets) {
    for (let s = 0; s < 4; s++) {
      emit(particlePool, {
        x: p.endPos.x, y: p.endPos.y,
        vx: (Math.random() - 0.5) * 4, vy: (Math.random() - 0.5) * 4 - 1,
        life: 8 + Math.random() * 8,
        size: 2, endSize: 0.5,
        color: 0xffdd44, endColor: 0xff6600,
        gravity: 0.15,
      })
    }
  }
}

// ── Golf Club Swing ──────────────────────────────────────────────────
type GolfSwingFX = {
  g: PIXI.Graphics
  posX: number; posY: number
  angle: number
  life: number
  maxLife: number
}

const golfSwings: GolfSwingFX[] = []

export function spawnGolfSwing(
  parent: PIXI.Container, pos: Vec2, angle: number, particlePool: ParticlePool,
): void {
  const g = new PIXI.Graphics()
  parent.addChild(g)
  golfSwings.push({ g, posX: pos.x, posY: pos.y, angle, life: 12, maxLife: 12 })

  for (let i = 0; i < 8; i++) {
    const a = angle + (Math.random() - 0.5) * 1.0
    const speed = 2 + Math.random() * 3
    emit(particlePool, {
      x: pos.x + Math.cos(angle) * 20, y: pos.y + Math.sin(angle) * 20,
      vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
      life: 8 + Math.random() * 8,
      size: 2, endSize: 0.5,
      color: 0xffffff, endColor: 0xcccccc,
      gravity: 0.1,
    })
  }
}

// ── Update All Effects ───────────────────────────────────────────────
export function updateEffects(particlePool: ParticlePool): void {
  // Damage numbers
  for (let i = dmgActive.length - 1; i >= 0; i--) {
    const dn = dmgActive[i]
    dn.text.y += dn.vy
    dn.text.alpha = dn.life / 40
    dn.life--
    if (dn.life <= 0) {
      dn.text.parent?.removeChild(dn.text)
      dmgActive.splice(i, 1)
      dmgPool.push(dn)
    }
  }

  // Explosions
  for (let i = explosions.length - 1; i >= 0; i--) {
    const ex = explosions[i]
    const t = ex.life / ex.maxLife          // 1 → 0
    const progress = 1 - t                  // 0 → 1

    // Spawn particles on first frame
    if (!ex.spawned) {
      ex.spawned = true
      // Smoke particles
      for (let s = 0; s < 15; s++) {
        const a = Math.random() * Math.PI * 2
        const speed = 0.3 + Math.random() * 1.0
        emit(particlePool, {
          x: ex.container.x + (Math.random() - 0.5) * 10,
          y: ex.container.y + (Math.random() - 0.5) * 10,
          vx: Math.cos(a) * speed, vy: Math.sin(a) * speed - 0.5,
          life: 40 + Math.random() * 20,
          size: 6, endSize: 14,
          color: 0x666666, endColor: 0x222222,
          alpha: 0.6, gravity: -0.12,
        })
      }
      // Spark particles
      for (let s = 0; s < 20; s++) {
        const a = Math.random() * Math.PI * 2
        const speed = 2 + Math.random() * 5
        emit(particlePool, {
          x: ex.container.x, y: ex.container.y,
          vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
          life: 15 + Math.random() * 10,
          size: 2, endSize: 0.5,
          color: 0xffcc00, endColor: 0xff4400,
          gravity: 0.2,
        })
      }
    }

    // White flash — first 5 frames
    ex.flash.clear()
    if (progress < 5 / ex.maxLife) {
      ex.flash.circle(0, 0, ex.radius * 0.9).fill({ color: 0xffffff, alpha: t })
    }

    // Fireball core — expands then contracts
    ex.fireball.clear()
    const fbRadius = progress < 0.4
      ? ex.radius * 0.8 * (progress / 0.4)
      : ex.radius * 0.8 * (1 - (progress - 0.4) / 0.6)
    if (fbRadius > 0) {
      ex.fireball.circle(0, 0, fbRadius).fill({ color: 0xff4400, alpha: t * 0.9 })
      ex.fireball.circle(0, 0, fbRadius * 0.6).fill({ color: 0xff8800, alpha: t * 0.8 })
      ex.fireball.circle(0, 0, fbRadius * 0.3).fill({ color: 0xffcc44, alpha: t * 0.7 })
    }

    // Shockwave ring — fast-expanding
    ex.shockwave.clear()
    const swRadius = ex.radius * 1.5 * progress
    const swAlpha = t * 0.6
    if (swAlpha > 0.01) {
      ex.shockwave.circle(0, 0, swRadius).stroke({ width: Math.max(1, 2 * t), color: 0xffaa44, alpha: swAlpha })
    }

    ex.life--
    if (ex.life <= 0) {
      ex.container.parent?.removeChild(ex.container)
      ex.container.destroy()
      explosions.splice(i, 1)
    }
  }

  // Shotgun effects
  for (let i = shotgunEffects.length - 1; i >= 0; i--) {
    const fx = shotgunEffects[i]
    const t = fx.life / fx.maxLife
    fx.flash.alpha = fx.life > fx.maxLife - 3 ? t : 0

    fx.trails.clear()
    for (const line of fx.lines) {
      fx.trails.moveTo(line.fromX, line.fromY)
        .lineTo(line.toX, line.toY)
        .stroke({ width: 1.5, color: 0xffffcc, alpha: t * 0.8 })
    }

    fx.life--
    if (fx.life <= 0) {
      fx.container.parent?.removeChild(fx.container)
      fx.container.destroy()
      shotgunEffects.splice(i, 1)
    }
  }

  // Golf swing effects
  for (let i = golfSwings.length - 1; i >= 0; i--) {
    const fx = golfSwings[i]
    const t = fx.life / fx.maxLife
    const sweepProgress = 1 - t

    fx.g.clear()
    const arcStart = fx.angle - 0.78
    const arcEnd = fx.angle + 0.78
    const arcRadius = 35
    const steps = 12
    for (let s = 0; s < steps * sweepProgress; s++) {
      const a = arcStart + (arcEnd - arcStart) * (s / steps)
      const aNext = arcStart + (arcEnd - arcStart) * ((s + 1) / steps)
      fx.g.moveTo(
        fx.posX + Math.cos(a) * arcRadius,
        fx.posY + Math.sin(a) * arcRadius,
      ).lineTo(
        fx.posX + Math.cos(aNext) * arcRadius,
        fx.posY + Math.sin(aNext) * arcRadius,
      ).stroke({ width: 3 * t, color: 0xffffff, alpha: t * 0.8 })
    }

    fx.life--
    if (fx.life <= 0) {
      fx.g.parent?.removeChild(fx.g)
      fx.g.destroy()
      golfSwings.splice(i, 1)
    }
  }
}
