import * as PIXI from 'pixi.js'
import type { World } from '../core/world'
import type { Viewport, Camera } from '../render/pixi-setup'
import { updateCamera } from '../render/pixi-setup'

const gfxMap = new Map<string, PIXI.Container>()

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

  for (const [id, proj] of world.projectiles) {
    if (proj.state.t === 'Exploded') continue
    const pos = world.rapier.getRigidBody(proj.rapierBodyHandle).translation()
    track.push(pos)
    let g = gfxMap.get(id)
    if (!g) { g = new PIXI.Container(); vp.layers[2].addChild(g); gfxMap.set(id, g) }
    g.x = pos.x; g.y = pos.y
  }

  for (const frog of world.frogs.values()) {
    if (frog.state.t === 'Tongue' && frog.state.phase.t === 'Attached') {
      track.push(frog.state.phase.anchorPos)
    }
  }

  updateCamera(cam, track, vp)
}
