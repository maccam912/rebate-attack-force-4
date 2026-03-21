import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { runMovementSystem } from '../../src/systems/movement'
import type { Frog, InputFrame, TurnState } from '../../src/core/types'
import type { Team } from '../../src/core/team'
import { createTeam } from '../../src/core/team'
import { EMPTY_INPUT } from '../../src/core/types'
import { RETREAT_TICKS, TURN_TICKS } from '../../src/core/loop'

// ── Minimal Rapier stub ───────────────────────────────────────────────────────

function makeBody(onGround = true) {
  return {
    translation: () => ({ x: 0, y: 0 }),
    linvel: () => ({ x: 0, y: 0 }),
    setLinvel: vi.fn(),
    wakeUp: vi.fn(),
  }
}

import { vi } from 'vitest'

function makeRapier(onGround = true) {
  const body = makeBody(onGround)
  return {
    _body: body,
    getRigidBody: () => body,
    castRay: () => (onGround ? { timeOfImpact: 1 } : null),
  }
}

// ── World stub ────────────────────────────────────────────────────────────────

const stubFrog = (id: string, teamId: string): Frog => ({
  id, playerId: teamId, hp: 100, state: { t: 'Idle' },
  weapon: null, rapierBodyHandle: 0, color: 0,
})

function makeWorld(turnState: TurnState, onGround = true) {
  const frog = stubFrog('frog-0', 'team-0')
  const frogs = new Map([['frog-0', frog]])
  const team = createTeam('team-0', 'conn-0', 'conn-0', ['frog-0'], 0)
  const teams = new Map([['team-0', team]])
  return {
    turnState, frogs, teams,
    rapier: makeRapier(onGround),
    teamOrder: ['team-0'],
    tick: 0,
    activeFrogDamaged: false,
    deathQueue: [] as string[],
    visualEvents: [] as any[],
  }
}

const jumpInput: InputFrame = { ...EMPTY_INPUT, jump: true }

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('runMovementSystem — jump during PlayerTurn', () => {
  it('starts charging jump when jump pressed on ground during PlayerTurn', () => {
    const world = makeWorld({ t: 'PlayerTurn', teamId: 'team-0', ticksRemaining: TURN_TICKS, phase: { t: 'Moving' } })
    const inputs = new Map([['conn-0', jumpInput]])
    runMovementSystem(world as any, inputs)
    expect(world.frogs.get('frog-0')!.state.t).toBe('ChargingJump')
  })
})

describe('runMovementSystem — jump during Retreat', () => {
  it('starts charging jump when jump pressed on ground during Retreat', () => {
    const world = makeWorld({ t: 'Retreat', teamId: 'team-0', ticksRemaining: RETREAT_TICKS })
    const inputs = new Map([['conn-0', jumpInput]])
    runMovementSystem(world as any, inputs)
    expect(world.frogs.get('frog-0')!.state.t).toBe('ChargingJump')
  })

  it('does not move frog when jump not pressed during Retreat', () => {
    const world = makeWorld({ t: 'Retreat', teamId: 'team-0', ticksRemaining: RETREAT_TICKS })
    const inputs = new Map([['conn-0', { ...EMPTY_INPUT }]])
    runMovementSystem(world as any, inputs)
    expect(world.frogs.get('frog-0')!.state.t).toBe('Idle')
  })

  it('walk left/right still works during Retreat', () => {
    const world = makeWorld({ t: 'Retreat', teamId: 'team-0', ticksRemaining: RETREAT_TICKS })
    const inputs = new Map([['conn-0', { ...EMPTY_INPUT, right: true }]])
    runMovementSystem(world as any, inputs)
    expect((world.rapier._body.setLinvel as any).mock.calls.length).toBeGreaterThan(0)
  })
})

describe('runMovementSystem — non-active phases cancel charging', () => {
  it('cancels ChargingJump when phase is ResolvingPhysics', () => {
    const world = makeWorld({ t: 'ResolvingPhysics', teamId: 'team-0', ticksRemaining: 100 })
    world.frogs.get('frog-0')!.state = { t: 'ChargingJump', ticksLeft: 30 }
    runMovementSystem(world as any, new Map())
    expect(world.frogs.get('frog-0')!.state.t).toBe('Idle')
  })

  it('cancels ChargingJump when phase is WaitingForInputs', () => {
    const world = makeWorld({ t: 'WaitingForInputs' })
    world.frogs.get('frog-0')!.state = { t: 'ChargingJump', ticksLeft: 10 }
    runMovementSystem(world as any, new Map())
    expect(world.frogs.get('frog-0')!.state.t).toBe('Idle')
  })
})

describe('runMovementSystem — property: jump allowed in both PlayerTurn and Retreat', () => {
  it('charging jump starts on ground for both active phases', () => {
    fc.assert(fc.property(
      fc.constantFrom<'PlayerTurn' | 'Retreat'>('PlayerTurn', 'Retreat'),
      fc.integer({ min: 1, max: TURN_TICKS }),
      (phase, ticks) => {
        const turnState: TurnState = phase === 'PlayerTurn'
          ? { t: 'PlayerTurn', teamId: 'team-0', ticksRemaining: ticks, phase: { t: 'Moving' } }
          : { t: 'Retreat', teamId: 'team-0', ticksRemaining: Math.min(ticks, RETREAT_TICKS) }
        const world = makeWorld(turnState, true)
        const inputs = new Map([['conn-0', jumpInput]])
        runMovementSystem(world as any, inputs)
        expect(world.frogs.get('frog-0')!.state.t).toBe('ChargingJump')
      },
    ))
  })

  it('no charging jump when not on ground (either phase)', () => {
    fc.assert(fc.property(
      fc.constantFrom<'PlayerTurn' | 'Retreat'>('PlayerTurn', 'Retreat'),
      (phase) => {
        const turnState: TurnState = phase === 'PlayerTurn'
          ? { t: 'PlayerTurn', teamId: 'team-0', ticksRemaining: TURN_TICKS, phase: { t: 'Moving' } }
          : { t: 'Retreat', teamId: 'team-0', ticksRemaining: RETREAT_TICKS }
        const world = makeWorld(turnState, false)  // not on ground
        const inputs = new Map([['conn-0', jumpInput]])
        runMovementSystem(world as any, inputs)
        expect(world.frogs.get('frog-0')!.state.t).not.toBe('ChargingJump')
      },
    ))
  })
})
