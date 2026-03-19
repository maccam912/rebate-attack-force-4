import * as PIXI from 'pixi.js'
import type { World } from '../core/world'
import type { Viewport, Camera } from '../render/pixi-setup'
import { updateCamera } from '../render/pixi-setup'

const gfxMap = new Map<string, PIXI.Container>()
let tongueContainer: PIXI.Container | null = null

function makeLine(a: {x:number,y:number}, b: {x:number,y:number}): PIXI.Sprite {
  const dx = b.x - a.x, dy = b.y - a.y
  const s = new PIXI.Sprite(PIXI.Texture.WHITE)
  s.tint = 0xff6666
  s.anchor.set(0, 0.5)
  s.x = a.x; s.y = a.y
  s.width = Math.hypot(dx, dy)
  s.height = 3
  s.rotation = Math.atan2(dy, dx)
  return s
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

export function syncRender(world: World, vp: Viewport, cam: Camera): void {
  const track: {x:number,y:number}[] = []

  for (const [id, frog] of world.frogs) {
    if (frog.state.t === 'Dead') continue
    const pos = world.rapier.getRigidBody(frog.rapierBodyHandle).translation()
    track.push(pos)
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
      const c = new PIXI.Container()
      const dot = new PIXI.Graphics()
      if (proj.weapon === 'grenade') {
        dot.circle(0, 0, 5).fill(0x444444).circle(0, 0, 5).stroke({ width: 1, color: 0x000000 })
      } else {
        dot.circle(0, 0, 4).fill(0xff6600)
      }
      c.addChild(dot)
      g = c
      vp.layers[2].addChild(g)
      gfxMap.set(id, g)
    }
    g.x = pos.x; g.y = pos.y
  }

  // Draw tongues using sprites (Texture.WHITE stretched/rotated) — immune to PixiJS v8 geometry caching
  if (!tongueContainer) { tongueContainer = new PIXI.Container(); vp.layers[5].addChild(tongueContainer) }
  tongueContainer.removeChildren().forEach(c => c.destroy())
  for (const frog of world.frogs.values()) {
    if (frog.state.t !== 'Tongue') continue
    const ph = frog.state.phase
    const frogPos = world.rapier.getRigidBody(frog.rapierBodyHandle).translation()
    if (ph.t === 'Attached') {
      track.push(ph.anchorPos)
      const pts: {x:number,y:number}[] = [frogPos, ...ph.wrapPoints, ph.anchorPos]
      for (let i = 0; i < pts.length - 1; i++) {
        tongueContainer.addChild(makeLine(pts[i], pts[i + 1]))
      }
    } else if (ph.t === 'Travelling') {
      tongueContainer.addChild(makeLine(frogPos, ph.tipPos))
    }
  }

  updateCamera(cam, track, vp)
}
