import { describe, it, expect } from 'vitest'
import {
  startPlayerTurn, tickTurns, applyForfeit,
} from '../../src/systems/turns'
import type { TurnState, Frog } from '../../src/core/types'
import { TURN_TICKS, RETREAT_TICKS } from '../../src/core/loop'

const stubFrogs = (ids: string[]): Map<string, Frog> => {
  const m = new Map<string, Frog>()
  for (const id of ids) {
    m.set(id, { id, playerId: id, hp: 100, state: { t: 'Idle' }, weapon: null, rapierBodyHandle: 0, color: 0 })
  }
  return m
}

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

  it('transitions Retreat to ResolvingPhysics when timer hits 0', () => {
    const frogs = stubFrogs(['p1', 'p2'])
    let ts: TurnState = { t: 'Retreat', playerId: 'p1', ticksRemaining: 1 }
    ts = tickTurns(ts, ['p1', 'p2'], frogs)
    expect(ts.t).toBe('ResolvingPhysics')
  })

  it('skips dead players in rotation', () => {
    const frogs = stubFrogs(['p1', 'p2', 'p3'])
    frogs.get('p2')!.state = { t: 'Dead' }
    let ts: TurnState = { t: 'ResolvingPhysics', ticksRemaining: 1 }
    ts = tickTurns(ts, ['p1', 'p2', 'p3'], frogs, 'p1')
    expect((ts as any).playerId).toBe('p3')
  })

  it('triggers GameOver when only one player remains', () => {
    const frogs = stubFrogs(['p1', 'p2'])
    frogs.get('p2')!.state = { t: 'Dead' }
    let ts: TurnState = { t: 'ResolvingPhysics', ticksRemaining: 1 }
    ts = tickTurns(ts, ['p1', 'p2'], frogs, 'p1')
    expect(ts).toMatchObject({ t: 'GameOver', winner: 'p1' })
  })
})

describe('applyForfeit', () => {
  it('marks frog as Dead', () => {
    const frogs = stubFrogs(['p1', 'p2'])
    applyForfeit('p1', frogs)
    expect(frogs.get('p1')!.state.t).toBe('Dead')
  })
})

// suppress unused import warning
void RETREAT_TICKS
