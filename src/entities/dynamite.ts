import type { Dynamite, Vec2 } from '../core/types'
import type { World } from '../core/world'

let dynSeq = 0

export function placeDynamite(pos: Vec2, world: World): Dynamite {
  const dyn: Dynamite = {
    id: `dyn-${dynSeq++}`,
    state: { t: 'Placed', fuseRemaining: 600 },
    pos: { ...pos },
  }
  world.dynamites.set(dyn.id, dyn)
  return dyn
}
