import RAPIER from '@dimforge/rapier2d-compat'
import type { Frog, Crate, Projectile, Dynamite, TurnState } from './types'

export type World = {
  frogs: Map<string, Frog>
  crates: Map<string, Crate>
  projectiles: Map<string, Projectile>
  dynamites: Map<string, Dynamite>
  rapier: RAPIER.World
  eventQueue: RAPIER.EventQueue
  playerOrder: string[]
  prng: () => number
  tick: number
  turnState: TurnState
}

export async function initRapier(): Promise<void> {
  await RAPIER.init()
}

export function createWorld(gravity: number, playerOrder: string[], prng: () => number): World {
  const rapier = new RAPIER.World({ x: 0, y: gravity })
  const eventQueue = new RAPIER.EventQueue(true)
  return {
    frogs: new Map(),
    crates: new Map(),
    projectiles: new Map(),
    dynamites: new Map(),
    rapier,
    eventQueue,
    playerOrder,
    prng,
    tick: 0,
    turnState: { t: 'WaitingForInputs' },
  }
}
