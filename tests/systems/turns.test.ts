import { describe, it, expect } from 'vitest'
import {
  startPlayerTurn, tickTurns, applyForfeit, runTurnSystem,
} from '../../src/systems/turns'
import type { TurnState, Frog } from '../../src/core/types'
import { TURN_TICKS, RETREAT_TICKS, MAX_RESOLVE_TICKS } from '../../src/core/loop'

/**
 * Create stub frogs where the map key is `frog-{i}` (matching real game)
 * and playerId is the given player ID string.
 */
const stubFrogs = (playerIds: string[]): Map<string, Frog> => {
  const m = new Map<string, Frog>()
  for (let i = 0; i < playerIds.length; i++) {
    const id = `frog-${i}`
    m.set(id, { id, playerId: playerIds[i], hp: 100, state: { t: 'Idle' }, weapon: null, rapierBodyHandle: 0, color: 0 })
  }
  return m
}

/** Helper to find a frog by playerId. */
const frogFor = (frogs: Map<string, Frog>, playerId: string) =>
  [...frogs.values()].find(f => f.playerId === playerId)

describe('startPlayerTurn', () => {
  it('sets PlayerTurn with correct playerId and timer', () => {
    const state = startPlayerTurn('p1')
    expect(state).toMatchObject({ t: 'PlayerTurn', playerId: 'p1', ticksRemaining: TURN_TICKS, phase: { t: 'Moving' } })
  })
})

describe('tickTurns', () => {
  it('decrements ticksRemaining each tick', () => {
    const frogs = stubFrogs(['p1', 'p2'])
    let ts: TurnState = { t: 'PlayerTurn', playerId: 'p1', ticksRemaining: 10, phase: { t: 'Moving' } }
    ts = tickTurns(ts, ['p1', 'p2'], frogs)
    expect((ts as any).ticksRemaining).toBe(9)
  })

  it('transitions PlayerTurn to Retreat when timer hits 0', () => {
    const frogs = stubFrogs(['p1', 'p2'])
    let ts: TurnState = { t: 'PlayerTurn', playerId: 'p1', ticksRemaining: 1, phase: { t: 'Moving' } }
    ts = tickTurns(ts, ['p1', 'p2'], frogs)
    expect(ts.t).toBe('Retreat')
    expect((ts as any).playerId).toBe('p1')
  })

  it('transitions Retreat to ResolvingPhysics (carrying playerId) when timer hits 0', () => {
    const frogs = stubFrogs(['p1', 'p2'])
    let ts: TurnState = { t: 'Retreat', playerId: 'p1', ticksRemaining: 1 }
    ts = tickTurns(ts, ['p1', 'p2'], frogs)
    expect(ts.t).toBe('ResolvingPhysics')
    expect((ts as any).playerId).toBe('p1')
  })

  it('advances to next player after ResolvingPhysics', () => {
    const frogs = stubFrogs(['p1', 'p2'])
    let ts: TurnState = { t: 'ResolvingPhysics', playerId: 'p1', ticksRemaining: 1 }
    ts = tickTurns(ts, ['p1', 'p2'], frogs)
    expect(ts.t).toBe('PlayerTurn')
    expect((ts as any).playerId).toBe('p2')
  })

  it('skips dead players in rotation', () => {
    const frogs = stubFrogs(['p1', 'p2', 'p3'])
    frogFor(frogs, 'p2')!.state = { t: 'Dead' }
    let ts: TurnState = { t: 'ResolvingPhysics', playerId: 'p1', ticksRemaining: 1 }
    ts = tickTurns(ts, ['p1', 'p2', 'p3'], frogs)
    expect((ts as any).playerId).toBe('p3')
  })

  it('triggers GameOver when only one player remains', () => {
    const frogs = stubFrogs(['p1', 'p2'])
    frogFor(frogs, 'p2')!.state = { t: 'Dead' }
    let ts: TurnState = { t: 'ResolvingPhysics', playerId: 'p1', ticksRemaining: 1 }
    ts = tickTurns(ts, ['p1', 'p2'], frogs)
    expect(ts).toMatchObject({ t: 'GameOver', winner: 'p1' })
  })

  it('wraps around to first player after last', () => {
    const frogs = stubFrogs(['p1', 'p2', 'p3'])
    let ts: TurnState = { t: 'ResolvingPhysics', playerId: 'p3', ticksRemaining: 1 }
    ts = tickTurns(ts, ['p1', 'p2', 'p3'], frogs)
    expect(ts.t).toBe('PlayerTurn')
    expect((ts as any).playerId).toBe('p1')
  })
})

describe('applyForfeit', () => {
  it('marks frog as Dead', () => {
    const frogs = stubFrogs(['p1', 'p2'])
    applyForfeit('p1', frogs)
    expect(frogFor(frogs, 'p1')!.state.t).toBe('Dead')
  })
})

const stubWorld = (playerIds: string[], turnState: TurnState): any => ({
  frogs: stubFrogs(playerIds),
  turnState,
  playerOrder: playerIds,
  activeFrogDamaged: false,
  deathQueue: [],
  visualEvents: [],
  tick: 0,
})

describe('turn interruption on damage', () => {
  it('skips to ResolvingPhysics when activeFrogDamaged is true during PlayerTurn', () => {
    const world = stubWorld(['p1', 'p2'], {
      t: 'PlayerTurn', playerId: 'p1', ticksRemaining: 100, phase: { t: 'Moving' },
    })
    world.activeFrogDamaged = true
    runTurnSystem(world, new Map())
    expect(world.turnState.t).toBe('ResolvingPhysics')
    expect((world.turnState as any).playerId).toBe('p1')
    expect((world.turnState as any).ticksRemaining).toBe(MAX_RESOLVE_TICKS)
    expect(world.activeFrogDamaged).toBe(false)
  })

  it('skips to ResolvingPhysics when activeFrogDamaged is true during Retreat', () => {
    const world = stubWorld(['p1', 'p2'], {
      t: 'Retreat', playerId: 'p1', ticksRemaining: 100,
    })
    world.activeFrogDamaged = true
    runTurnSystem(world, new Map())
    expect(world.turnState.t).toBe('ResolvingPhysics')
    expect((world.turnState as any).playerId).toBe('p1')
    expect(world.activeFrogDamaged).toBe(false)
  })
})

describe('DeathQueue', () => {
  it('transitions from ResolvingPhysics to DeathQueue when deathQueue is non-empty', () => {
    const world = stubWorld(['p1', 'p2'], {
      t: 'ResolvingPhysics', playerId: 'p1', ticksRemaining: 1,
    })
    world.deathQueue = ['frog-1']
    runTurnSystem(world, new Map())
    expect(world.turnState.t).toBe('DeathQueue')
    expect((world.turnState as any).playerId).toBe('p1')
  })

  it('advances to next player turn when ResolvingPhysics ends and deathQueue is empty', () => {
    const world = stubWorld(['p1', 'p2'], {
      t: 'ResolvingPhysics', playerId: 'p1', ticksRemaining: 1,
    })
    runTurnSystem(world, new Map())
    expect(world.turnState.t).toBe('PlayerTurn')
    expect((world.turnState as any).playerId).toBe('p2')
  })

  it('counts down settleTicksRemaining when processing a death', () => {
    const world = stubWorld(['p1', 'p2'], {
      t: 'DeathQueue', playerId: 'p1', settleTicksRemaining: 50, currentFrogId: 'frog-1',
    })
    runTurnSystem(world, new Map())
    expect(world.turnState.t).toBe('DeathQueue')
    expect((world.turnState as any).settleTicksRemaining).toBe(49)
  })

  it('triggers GameOver when only one player survives death queue', () => {
    const world = stubWorld(['p1', 'p2'], {
      t: 'DeathQueue', playerId: 'p1', settleTicksRemaining: 1, currentFrogId: 'frog-1',
    })
    frogFor(world.frogs, 'p2')!.state = { t: 'Dead' }
    runTurnSystem(world, new Map())
    expect(world.turnState.t).toBe('GameOver')
    expect((world.turnState as any).winner).toBe('p1')
  })
})

// suppress unused import warning
void RETREAT_TICKS
