import RAPIER from '@dimforge/rapier2d-compat'
import type { Frog, Crate, Projectile, Dynamite, TurnState, VisualEvent } from './types'
import type { Team } from './team'

export type World = {
  frogs: Map<string, Frog>
  crates: Map<string, Crate>
  projectiles: Map<string, Projectile>
  dynamites: Map<string, Dynamite>
  teams: Map<string, Team>
  rapier: RAPIER.World
  eventQueue: RAPIER.EventQueue
  teamOrder: string[]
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

export function createWorld(gravity: number, teamOrder: string[], prng: () => number, mapW = 0, mapH = 0): World {
  const rapier = new RAPIER.World({ x: 0, y: gravity })
  rapier.timestep = 1 / 120
  const eventQueue = new RAPIER.EventQueue(true)
  return {
    frogs: new Map(),
    crates: new Map(),
    projectiles: new Map(),
    dynamites: new Map(),
    teams: new Map(),
    rapier,
    eventQueue,
    teamOrder,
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
