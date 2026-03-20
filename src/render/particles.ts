import type { Graphics } from 'pixi.js'

export type Particle = {
  x: number; y: number
  vx: number; vy: number
  life: number; maxLife: number
  size: number; endSize: number
  color: number; endColor: number
  alpha: number
  gravity: number
}

export type ParticlePool = {
  particles: Particle[]
  count: number
}

export function createParticlePool(): ParticlePool {
  return { particles: [], count: 0 }
}

export type EmitConfig = {
  x: number; y: number
  vx?: number; vy?: number
  life?: number
  size?: number; endSize?: number
  color?: number; endColor?: number
  alpha?: number
  gravity?: number
}

export function emit(pool: ParticlePool, cfg: EmitConfig): void {
  const p: Particle = {
    x: cfg.x, y: cfg.y,
    vx: cfg.vx ?? 0, vy: cfg.vy ?? 0,
    life: cfg.life ?? 30, maxLife: cfg.life ?? 30,
    size: cfg.size ?? 4, endSize: cfg.endSize ?? 1,
    color: cfg.color ?? 0xffffff, endColor: cfg.endColor ?? cfg.color ?? 0xffffff,
    alpha: cfg.alpha ?? 1,
    gravity: cfg.gravity ?? 0,
  }
  pool.particles.push(p)
  pool.count++
}

export function updateParticles(pool: ParticlePool): void {
  for (let i = pool.particles.length - 1; i >= 0; i--) {
    const p = pool.particles[i]
    p.vy += p.gravity
    p.x += p.vx
    p.y += p.vy
    p.life--
    if (p.life <= 0) {
      // Swap-and-pop for O(1) removal
      pool.particles[i] = pool.particles[pool.count - 1]
      pool.particles.pop()
      pool.count--
    }
  }
}

export function lerpColor(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 0xff, ag = (a >> 8) & 0xff, ab = a & 0xff
  const br = (b >> 16) & 0xff, bg = (b >> 8) & 0xff, bb = b & 0xff
  return (
    (Math.round(ar + (br - ar) * t) << 16) |
    (Math.round(ag + (bg - ag) * t) << 8) |
    Math.round(ab + (bb - ab) * t)
  )
}

export function drawParticles(gfx: Graphics, pool: ParticlePool): void {
  gfx.clear()
  for (const p of pool.particles) {
    const t = 1 - p.life / p.maxLife
    const size = p.size + (p.endSize - p.size) * t
    const color = lerpColor(p.color, p.endColor, t)
    const alpha = p.alpha * (p.life / p.maxLife)
    gfx.circle(p.x, p.y, size).fill({ color, alpha })
  }
}
