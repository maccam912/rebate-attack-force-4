import * as PIXI from 'pixi.js'
import type { World } from '../core/world'
import type { Viewport, Camera } from '../render/pixi-setup'
import { updateCamera } from '../render/pixi-setup'
import { getFrogGfx } from './animation'
import { emit, type ParticlePool } from '../render/particles'
import { activeFrogForTeam } from '../core/team'

const gfxMap = new Map<string, PIXI.Container>()
let tongueContainer: PIXI.Container | null = null

function evalQuadBezier(
  p0: { x: number; y: number },
  cp: { x: number; y: number },
  p1: { x: number; y: number },
  t: number,
): { x: number; y: number } {
  const mt = 1 - t
  return {
    x: mt * mt * p0.x + 2 * mt * t * cp.x + t * t * p1.x,
    y: mt * mt * p0.y + 2 * mt * t * cp.y + t * t * p1.y,
  }
}

function makeCurvedTongue(
  container: PIXI.Container,
  from: { x: number; y: number },
  to: { x: number; y: number },
  sag: number,
): void {
  const SEGMENTS = 4
  const dx = to.x - from.x, dy = to.y - from.y
  const len = Math.hypot(dx, dy) || 1
  const px = -dy / len, py = dx / len
  const cx = (from.x + to.x) / 2 + px * sag
  const cy = (from.y + to.y) / 2 + py * sag

  for (let i = 0; i < SEGMENTS; i++) {
    const t0 = i / SEGMENTS
    const t1 = (i + 1) / SEGMENTS
    const p0 = evalQuadBezier(from, { x: cx, y: cy }, to, t0)
    const p1 = evalQuadBezier(from, { x: cx, y: cy }, to, t1)
    const seg = new PIXI.Sprite(PIXI.Texture.WHITE)
    seg.tint = 0xff6688
    seg.anchor.set(0, 0.5)
    seg.x = p0.x; seg.y = p0.y
    const sdx = p1.x - p0.x, sdy = p1.y - p0.y
    seg.width = Math.hypot(sdx, sdy)
    seg.height = 3.5
    seg.rotation = Math.atan2(sdy, sdx)
    container.addChild(seg)
  }
  // Tongue tip
  const tipPos = evalQuadBezier(from, { x: cx, y: cy }, to, 1)
  const tip = new PIXI.Graphics()
  tip.circle(0, 0, 4).fill(0xdd5577)
  tip.x = tipPos.x; tip.y = tipPos.y
  container.addChild(tip)
}

function makeCrateGfx(): PIXI.Container {
  const c = new PIXI.Container()
  const g = new PIXI.Graphics()
  g.rect(-10, -10, 20, 20).fill(0xd4a017)
  g.rect(-10, -10, 20, 20).stroke({ width: 2, color: 0x7a5c00 })
  g.moveTo(-10, 0).lineTo(10, 0).stroke({ width: 1, color: 0x7a5c00 })
  g.moveTo(0, -10).lineTo(0, 10).stroke({ width: 1, color: 0x7a5c00 })
  c.addChild(g)
  return c
}

function makeBazookaGfx(): PIXI.Container {
  const c = new PIXI.Container()
  const g = new PIXI.Graphics()
  g.roundRect(-8, -3, 16, 6, 3).fill(0xff6600)
  g.moveTo(8, -3).lineTo(12, 0).lineTo(8, 3).fill(0xcc2200)
  g.rect(-10, -2, 3, 4).fill(0xffcc00)
  c.addChild(g)
  return c
}

function makeGrenadeGfx(): PIXI.Container {
  const c = new PIXI.Container()
  const g = new PIXI.Graphics()
  g.circle(0, 0, 5).fill(0x444444)
  g.circle(0, 0, 5).stroke({ width: 1, color: 0x222222 })
  g.circle(-1.5, -1.5, 2).fill({ color: 0xaaaaaa, alpha: 0.4 })
  g.rect(-1, -7, 2, 3).fill(0x886644)
  c.addChild(g)
  return c
}

function makeDynamiteGfx(): PIXI.Container {
  const c = new PIXI.Container()
  const g = new PIXI.Graphics()
  g.roundRect(-4, -8, 8, 16, 2).fill(0xcc2222)
  g.rect(-4, -3, 8, 2).fill(0x8B4513)
  g.rect(-4, 3, 8, 2).fill(0x8B4513)
  g.moveTo(0, -8).quadraticCurveTo(4, -14, 2, -16)
    .stroke({ width: 1.5, color: 0x886644 })
  c.addChild(g)
  const label = new PIXI.Text({
    text: '5', style: { fontSize: 11, fill: 0xff4444, fontWeight: 'bold',
      stroke: { color: 0x000000, width: 2 } },
  })
  label.anchor.set(0.5, 1)
  label.y = -20
  label.label = 'countdown'
  c.addChild(label)
  return c
}

export function syncRender(world: World, vp: Viewport, cam: Camera, particles: ParticlePool): void {
  const track: {x:number,y:number}[] = []

  // Determine active frog position for camera focus
  const ts = world.turnState
  const activeTeamId = ts.t === 'PlayerTurn' ? ts.teamId
    : ts.t === 'Retreat' ? ts.teamId
    : ts.t === 'DeathQueue' ? ts.teamId
    : null
  let focusPos: {x:number,y:number} | undefined

  // Compute active frog once, outside the loop
  let activeFrog: { id: string } | null = null
  if (activeTeamId) {
    const team = world.teams.get(activeTeamId)
    if (team) activeFrog = activeFrogForTeam(team, world.frogs)
  }

  for (const [id, frog] of world.frogs) {
    if (frog.state.t === 'Dead') continue
    const pos = world.rapier.getRigidBody(frog.rapierBodyHandle).translation()
    track.push(pos)
    if (activeFrog && frog.id === activeFrog.id && !focusPos) focusPos = pos
    let g = gfxMap.get(id)
    if (!g) { g = new PIXI.Container(); vp.layers[4].addChild(g); gfxMap.set(id, g) }
    g.x = pos.x; g.y = pos.y
  }

  for (const [id, crate] of world.crates) {
    const pos = world.rapier.getRigidBody(crate.rapierBodyHandle).translation()
    let g = gfxMap.get(id)
    if (!g) { g = makeCrateGfx(); vp.layers[1].addChild(g); gfxMap.set(id, g) }
    g.x = pos.x; g.y = pos.y
  }
  // Remove gfx for crates deleted from world (collectCrate deletes immediately)
  for (const [id, g] of gfxMap) {
    if (id.startsWith('crate-') && !world.crates.has(id)) {
      g.parent?.removeChild(g)
      gfxMap.delete(id)
    }
  }

  for (const [id, proj] of world.projectiles) {
    if (proj.state.t === 'Exploded') {
      const g = gfxMap.get(id)
      if (g) { g.parent?.removeChild(g); gfxMap.delete(id) }
      continue
    }
    const pos = world.rapier.getRigidBody(proj.rapierBodyHandle).translation()
    track.push(pos)
    let g = gfxMap.get(id)
    if (!g) {
      g = proj.weapon === 'bazooka' ? makeBazookaGfx() : makeGrenadeGfx()
      vp.layers[2].addChild(g)
      gfxMap.set(id, g)
    }
    g.x = pos.x; g.y = pos.y

    const vel = world.rapier.getRigidBody(proj.rapierBodyHandle).linvel()
    g.rotation = Math.atan2(vel.y, vel.x)

    if (proj.weapon === 'bazooka') {
      const backX = pos.x - Math.cos(g.rotation) * 10
      const backY = pos.y - Math.sin(g.rotation) * 10
      for (let t = 0; t < 2; t++) {
        emit(particles, {
          x: backX + (Math.random() - 0.5) * 4,
          y: backY + (Math.random() - 0.5) * 4,
          vx: (Math.random() - 0.5) * 1.5, vy: (Math.random() - 0.5) * 1.5,
          life: 10 + Math.random() * 10,
          size: 3, endSize: 1,
          color: 0xff8800, endColor: 0xff2200,
          gravity: -0.05,
        })
      }
      emit(particles, {
        x: backX, y: backY,
        vx: (Math.random() - 0.5) * 0.5, vy: -Math.random() * 0.5,
        life: 20 + Math.random() * 15,
        size: 4, endSize: 8,
        color: 0x888888, endColor: 0x444444,
        alpha: 0.5, gravity: -0.08,
      })
    } else {
      emit(particles, {
        x: pos.x + Math.cos(g.rotation - Math.PI / 2) * 6,
        y: pos.y + Math.sin(g.rotation - Math.PI / 2) * 6,
        vx: (Math.random() - 0.5) * 3, vy: -Math.random() * 3 - 1,
        life: 6 + Math.random() * 6,
        size: 1.5, endSize: 0.3,
        color: 0xffff00, endColor: 0xff8800,
      })
    }
  }

  // Dynamite rendering
  for (const [id, dyn] of world.dynamites) {
    if (dyn.state.t === 'Exploded') {
      const g = gfxMap.get(id)
      if (g) { g.parent?.removeChild(g); gfxMap.delete(id) }
      continue
    }
    let g = gfxMap.get(id)
    if (!g) {
      g = makeDynamiteGfx()
      vp.layers[3].addChild(g)
      gfxMap.set(id, g)
    }
    g.x = dyn.pos.x; g.y = dyn.pos.y
    if (dyn.state.t === 'Placed') {
      const secs = Math.ceil(dyn.state.fuseRemaining / 120)
      const label = g.getChildByLabel('countdown') as PIXI.Text
      if (label) label.text = String(secs)
      const urgency = 1 - dyn.state.fuseRemaining / 600
      if (Math.random() < 0.3 + urgency * 0.7) {
        emit(particles, {
          x: dyn.pos.x, y: dyn.pos.y - 12,
          vx: (Math.random() - 0.5) * 2, vy: -Math.random() * 3,
          life: 8 + Math.random() * 8,
          size: 2, endSize: 0.5,
          color: 0xffdd00, endColor: 0xff4400,
          gravity: -0.05,
        })
      }
    }
  }

  // Draw tongues — curved bezier with sag and retract animation
  if (!tongueContainer) { tongueContainer = new PIXI.Container(); vp.layers[5].addChild(tongueContainer) }
  tongueContainer.removeChildren().forEach(c => c.destroy())

  for (const [id, frog] of world.frogs) {
    const frogPos = world.rapier.getRigidBody(frog.rapierBodyHandle).translation()

    if (frog.state.t === 'Tongue') {
      const ph = frog.state.phase
      if (ph.t === 'Attached') {
        track.push(ph.anchorPos)
        // Build chain: anchorPos → wrapPoints[0] → ... → wrapPoints[n-1]
        const chain: {x:number,y:number}[] = [ph.anchorPos, ...ph.wrapPoints]
        const effectiveAnchor = chain[chain.length - 1]
        // Compute sag for the free-swinging segment based on remaining slack
        let chainLen = 0
        for (let i = 0; i < chain.length - 1; i++) {
          chainLen += Math.hypot(chain[i+1].x - chain[i].x, chain[i+1].y - chain[i].y)
        }
        const freeDist = Math.hypot(effectiveAnchor.x - frogPos.x, effectiveAnchor.y - frogPos.y)
        const slack = Math.max(0, ph.restLength - chainLen - freeDist)
        const sag = Math.min(slack * 0.3, 30)
        // Free-swinging segment with sag
        makeCurvedTongue(tongueContainer, frogPos, effectiveAnchor, sag)
        // Wrapped segments hug the terrain — no sag
        for (let i = chain.length - 1; i > 0; i--) {
          makeCurvedTongue(tongueContainer, chain[i], chain[i - 1], 0)
        }
        const gfx = getFrogGfx(id)
        if (gfx) gfx.tongueRetractFrom = { ...effectiveAnchor }
      } else if (ph.t === 'Travelling') {
        makeCurvedTongue(tongueContainer, frogPos, ph.tipPos, 3)
        const gfx = getFrogGfx(id)
        if (gfx) gfx.tongueRetractFrom = { ...ph.tipPos }
      }
      continue
    }

    // Retract visual: shrinking tongue for a few frames after release
    const gfx = getFrogGfx(id)
    if (gfx && gfx.tongueRetractTimer > 0 && gfx.tongueRetractFrom) {
      const t = gfx.tongueRetractTimer / 6
      const retractPos = {
        x: frogPos.x + (gfx.tongueRetractFrom.x - frogPos.x) * t,
        y: frogPos.y + (gfx.tongueRetractFrom.y - frogPos.y) * t,
      }
      makeCurvedTongue(tongueContainer, frogPos, retractPos, 3 * t)
    }
  }

  updateCamera(cam, track, vp, focusPos)
}
