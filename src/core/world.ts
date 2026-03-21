import RAPIER from '@dimforge/rapier2d-compat'
import type { Frog, Crate, Projectile, Dynamite, TurnState, VisualEvent } from './types'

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
  mapW: number
  mapH: number
  lastWeaponFiredTick: number
  visualEvents: VisualEvent[]
  deathQueue: string[]
  activeFrogDamaged: boolean
}

export async function initRapier(): Promise<void> {
  await RAPIER.init()
}

export function createWorld(gravity: number, playerOrder: string[], prng: () => number, mapW = 0, mapH = 0): World {
  const rapier = new RAPIER.World({ x: 0, y: gravity })
  rapier.timestep = 1 / 120  // match PHYSICS_HZ so each step = 1/120s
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
    mapW,
    mapH,
    lastWeaponFiredTick: -9999,
    visualEvents: [],
    deathQueue: [],
    activeFrogDamaged: false,
  }
}
