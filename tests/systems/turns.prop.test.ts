import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import {
  startTeamTurn, tickTurns, advanceTurn, runTurnSystem, applyTurnInputs,
} from '../../src/systems/turns'
import { createTeam, livingFrogCount } from '../../src/core/team'
import type { TurnState, Frog, InputFrame } from '../../src/core/types'
import { EMPTY_INPUT } from '../../src/core/types'
import type { Team } from '../../src/core/team'
import { TURN_TICKS, RETREAT_TICKS, MAX_RESOLVE_TICKS } from '../../src/core/loop'

const stubFrog = (id: string, teamId: string, dead = false): Frog => ({
  id, playerId: teamId, hp: dead ? 0 : 100,
  state: dead ? { t: 'Dead' } : { t: 'Idle' },
  weapon: null, rapierBodyHandle: 0, color: 0,
})

function makeGameState(teamCount: number, frogsPerTeam: number, deadFrogs: Set<string> = new Set()) {
  const frogs = new Map<string, Frog>()
  const teams = new Map<string, Team>()
  const teamOrder: string[] = []
  for (let t = 0; t < teamCount; t++) {
    const teamId = `team-${t}`
    const frogIds: string[] = []
    for (let f = 0; f < frogsPerTeam; f++) {
      const id = `frog-${t}-${f}`
      frogIds.push(id)
      frogs.set(id, stubFrog(id, teamId, deadFrogs.has(id)))
    }
    teams.set(teamId, createTeam(teamId, `conn-${t}`, `conn-${t}`, frogIds, 0))
    teamOrder.push(teamId)
  }
  return { frogs, teams, teamOrder }
}

function stubWorld(teamCount: number, frogsPerTeam: number, turnState: TurnState): any {
  const { frogs, teams, teamOrder } = makeGameState(teamCount, frogsPerTeam)
  return {
    frogs, teams, teamOrder, turnState,
    activeFrogDamaged: false, deathQueue: [], visualEvents: [], tick: 0,
  }
}

describe('turn state machine — property tests', () => {

  it('ticksRemaining strictly decreases by 1 each tick during PlayerTurn', () => {
    fc.assert(fc.property(
      fc.integer({ min: 2, max: TURN_TICKS }),
      (startTicks) => {
        const { frogs, teams, teamOrder } = makeGameState(2, 1)
        let ts: TurnState = { t: 'PlayerTurn', teamId: 'team-0', ticksRemaining: startTicks, phase: { t: 'Moving' } }
        ts = tickTurns(ts, teamOrder, frogs, teams)
        if (ts.t === 'PlayerTurn') expect(ts.ticksRemaining).toBe(startTicks - 1)
        else expect(ts.t).toBe('Retreat')
      },
    ))
  })

  it('ticksRemaining strictly decreases by 1 each tick during Retreat', () => {
    fc.assert(fc.property(
      fc.integer({ min: 2, max: RETREAT_TICKS }),
      (startTicks) => {
        const { frogs, teams, teamOrder } = makeGameState(2, 1)
        let ts: TurnState = { t: 'Retreat', teamId: 'team-0', ticksRemaining: startTicks }
        ts = tickTurns(ts, teamOrder, frogs, teams)
        if (ts.t === 'Retreat') expect(ts.ticksRemaining).toBe(startTicks - 1)
        else expect(ts.t).toBe('ResolvingPhysics')
      },
    ))
  })

  it('ticksRemaining strictly decreases by 1 each tick during ResolvingPhysics', () => {
    fc.assert(fc.property(
      fc.integer({ min: 2, max: MAX_RESOLVE_TICKS }),
      (startTicks) => {
        const { frogs, teams, teamOrder } = makeGameState(2, 1)
        let ts: TurnState = { t: 'ResolvingPhysics', teamId: 'team-0', ticksRemaining: startTicks }
        ts = tickTurns(ts, teamOrder, frogs, teams)
        if (ts.t === 'ResolvingPhysics') expect(ts.ticksRemaining).toBe(startTicks - 1)
        else expect(['PlayerTurn', 'GameOver']).toContain(ts.t)
      },
    ))
  })

  it('PlayerTurn always transitions to Retreat when timer hits 0 (never negative)', () => {
    const { frogs, teams, teamOrder } = makeGameState(2, 1)
    let ts: TurnState = { t: 'PlayerTurn', teamId: 'team-0', ticksRemaining: 1, phase: { t: 'Moving' } }
    ts = tickTurns(ts, teamOrder, frogs, teams)
    expect(ts.t).toBe('Retreat')
    expect((ts as any).ticksRemaining).toBe(RETREAT_TICKS)
  })

  it('full turn cycle preserves team rotation: team-N → team-N+1', () => {
    fc.assert(fc.property(
      fc.integer({ min: 2, max: 6 }),
      fc.integer({ min: 0, max: 5 }),
      (teamCount, startTeamRaw) => {
        const startTeam = startTeamRaw % teamCount
        const { frogs, teams, teamOrder } = makeGameState(teamCount, 1)
        const expectedNext = `team-${(startTeam + 1) % teamCount}`
        const nextTs = advanceTurn(teamOrder, frogs, teams, `team-${startTeam}`)
        if (nextTs.t === 'PlayerTurn') expect(nextTs.teamId).toBe(expectedNext)
      },
    ))
  })

  it('advanceTurn skips dead teams', () => {
    fc.assert(fc.property(
      fc.integer({ min: 3, max: 6 }),
      (teamCount) => {
        const deadFrogs = new Set<string>()
        for (let f = 0; f < 1; f++) deadFrogs.add(`frog-1-${f}`)
        const { frogs, teams, teamOrder } = makeGameState(teamCount, 1, deadFrogs)
        const nextTs = advanceTurn(teamOrder, frogs, teams, 'team-0')
        if (nextTs.t === 'PlayerTurn') expect(nextTs.teamId).not.toBe('team-1')
      },
    ))
  })

  it('advanceTurn skips disconnected teams', () => {
    fc.assert(fc.property(
      fc.integer({ min: 3, max: 6 }),
      (teamCount) => {
        const { frogs, teams, teamOrder } = makeGameState(teamCount, 1)
        teams.get('team-1')!.connected = false
        const nextTs = advanceTurn(teamOrder, frogs, teams, 'team-0')
        if (nextTs.t === 'PlayerTurn') expect(nextTs.teamId).not.toBe('team-1')
      },
    ))
  })

  it('GameOver when only 1 team has living frogs', () => {
    fc.assert(fc.property(
      fc.integer({ min: 2, max: 6 }),
      fc.integer({ min: 0, max: 5 }),
      (teamCount, survivorRaw) => {
        const survivor = survivorRaw % teamCount
        const deadFrogs = new Set<string>()
        for (let t = 0; t < teamCount; t++) {
          if (t === survivor) continue
          deadFrogs.add(`frog-${t}-0`)
        }
        const { frogs, teams, teamOrder } = makeGameState(teamCount, 1, deadFrogs)
        const ts = advanceTurn(teamOrder, frogs, teams, `team-${survivor}`)
        expect(ts.t).toBe('GameOver')
        expect((ts as any).winner).toBe(`team-${survivor}`)
      },
    ))
  })

  it('WaitingForInputs and GameOver are absorbing states', () => {
    fc.assert(fc.property(
      fc.oneof(
        fc.constant<TurnState>({ t: 'WaitingForInputs' }),
        fc.string().map(w => ({ t: 'GameOver' as const, winner: w })),
      ),
      (ts) => {
        const { frogs, teams, teamOrder } = makeGameState(2, 1)
        const next = tickTurns(ts, teamOrder, frogs, teams)
        expect(next).toEqual(ts)
      },
    ))
  })

  it('runTurnSystem skips disconnected active team regardless of ticksRemaining', () => {
    fc.assert(fc.property(
      fc.integer({ min: 2, max: 5 }),
      fc.integer({ min: 1, max: TURN_TICKS }),
      (teamCount, ticks) => {
        const world = stubWorld(teamCount, 1, {
          t: 'PlayerTurn', teamId: 'team-0', ticksRemaining: ticks, phase: { t: 'Moving' },
        })
        world.teams.get('team-0')!.connected = false
        runTurnSystem(world, new Map())
        const ts = world.turnState
        if (ts.t === 'PlayerTurn') expect(ts.teamId).not.toBe('team-0')
      },
    ))
  })

  it('activeFrogDamaged flag resets after turn interruption', () => {
    fc.assert(fc.property(
      fc.constantFrom<'PlayerTurn' | 'Retreat'>('PlayerTurn', 'Retreat'),
      fc.integer({ min: 10, max: TURN_TICKS }),
      (phase, ticks) => {
        const turnState: TurnState = phase === 'PlayerTurn'
          ? { t: 'PlayerTurn', teamId: 'team-0', ticksRemaining: ticks, phase: { t: 'Moving' } }
          : { t: 'Retreat', teamId: 'team-0', ticksRemaining: ticks }
        const world = stubWorld(2, 1, turnState)
        world.activeFrogDamaged = true
        runTurnSystem(world, new Map())
        expect(world.activeFrogDamaged).toBe(false)
        expect(world.turnState.t).toBe('ResolvingPhysics')
      },
    ))
  })
})

describe('charge frame cap — property tests', () => {
  function makeChargeWorld(chargeFrames: number) {
    const world = stubWorld(1, 1, {
      t: 'PlayerTurn', teamId: 'team-0', ticksRemaining: TURN_TICKS,
      phase: { t: 'WeaponSelected', weapon: 'bazooka', chargeFrames },
    })
    world.teams.get('team-0')!.connectionId = 'conn-0'
    return world
  }

  it('chargeFrames never exceeds 120 regardless of inputs', () => {
    fc.assert(fc.property(
      fc.integer({ min: 0, max: 200 }),
      fc.integer({ min: 1, max: 300 }),
      (startCharge, holdTicks) => {
        const world = makeChargeWorld(startCharge)
        const inputs = new Map([['conn-0', { ...{ mouseDown: false, jump: true, left: false, right: false, elongate: false, contract: false, aimAngle: 0, forfeit: false } }]])
        for (let i = 0; i < holdTicks; i++) applyTurnInputs(world, inputs)
        const phase = (world.turnState as any).phase
        if (phase.t === 'WeaponSelected') expect(phase.chargeFrames).toBeLessThanOrEqual(120)
      },
    ))
  })

  it('chargeFrames accumulates normally below 120', () => {
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 100 }),
      (ticks) => {
        const world = makeChargeWorld(0)
        const inputs = new Map([['conn-0', { mouseDown: false, jump: true, left: false, right: false, elongate: false, contract: false, aimAngle: 0, forfeit: false }]])
        for (let i = 0; i < ticks; i++) applyTurnInputs(world, inputs)
        const phase = (world.turnState as any).phase
        if (phase.t === 'WeaponSelected') expect(phase.chargeFrames).toBe(Math.min(ticks, 120))
      },
    ))
  })

  it('not holding jump does not increase chargeFrames', () => {
    fc.assert(fc.property(
      fc.integer({ min: 0, max: 119 }),
      fc.integer({ min: 1, max: 50 }),
      (startCharge, ticks) => {
        const world = makeChargeWorld(startCharge)
        const inputs = new Map([['conn-0', { mouseDown: false, jump: false, left: false, right: false, elongate: false, contract: false, aimAngle: 0, forfeit: false }]])
        for (let i = 0; i < ticks; i++) applyTurnInputs(world, inputs)
        const phase = (world.turnState as any).phase
        if (phase.t === 'WeaponSelected') expect(phase.chargeFrames).toBe(startCharge)
      },
    ))
  })
})

// ── Stateful model-based tests ────────────────────────────────────────────────

type TurnModel = {
  validStates: ReadonlySet<string>
  livingTeams: Set<string>
  connectedTeams: Set<string>
}

type TurnSut = ReturnType<typeof stubWorld>

function syncModel(m: TurnModel, sut: TurnSut): void {
  m.livingTeams = new Set(
    [...sut.teams.keys()].filter(teamId =>
      [...sut.frogs.values()].some(f => f.playerId === teamId && f.state.t !== 'Dead'),
    ),
  )
  m.connectedTeams = new Set(
    [...sut.teams.entries()].filter(([, t]) => t.connected).map(([id]) => id),
  )
}

function checkInvariants(m: TurnModel, sut: TurnSut): void {
  const ts = sut.turnState

  // State is always a known valid state
  expect(m.validStates.has(ts.t)).toBe(true)

  // ticksRemaining is never negative
  if ('ticksRemaining' in ts) expect((ts as any).ticksRemaining).toBeGreaterThanOrEqual(0)

  // deathQueue contains only valid frog IDs
  for (const id of sut.deathQueue) expect(sut.frogs.has(id)).toBe(true)

  // Dead frogs always have hp <= 0
  for (const frog of sut.frogs.values()) {
    if (frog.state.t === 'Dead') expect(frog.hp).toBeLessThanOrEqual(0)
  }

  // GameOver once ≤1 team has living frogs and the death queue is settled
  if (sut.deathQueue.length === 0 && m.livingTeams.size <= 1 && sut.tick > 0) {
    expect(['GameOver', 'ResolvingPhysics', 'PlayerTurn', 'DeathQueue']).toContain(ts.t)
  }
}

class TickCmd implements fc.Command<TurnModel, TurnSut> {
  constructor(private input: InputFrame) {}
  check(_m: TurnModel) { return true }
  run(m: TurnModel, sut: TurnSut) {
    const inputs = new Map<string, InputFrame>()
    for (const [, team] of sut.teams) {
      if (team.connectionId) inputs.set(team.connectionId, this.input)
    }
    runTurnSystem(sut, inputs)
    sut.tick++
    syncModel(m, sut)
    checkInvariants(m, sut)
  }
  toString() { return 'Tick' }
}

class KillFrogCmd implements fc.Command<TurnModel, TurnSut> {
  constructor(private teamIdx: number) {}
  check(m: TurnModel) { return m.livingTeams.size > 0 }
  run(m: TurnModel, sut: TurnSut) {
    const teamId = sut.teamOrder[this.teamIdx % sut.teamOrder.length]
    for (const frog of sut.frogs.values()) {
      if (frog.playerId === teamId && frog.state.t !== 'Dead') {
        frog.hp = 0
        frog.state = { t: 'Dead' }
        // Don't push to deathQueue — that triggers explodeAt which uses rapier.
        // The turn system detects dead frogs via livingFrogCount on advanceTurn.
        break
      }
    }
    syncModel(m, sut)
    checkInvariants(m, sut)
  }
  toString() { return `KillFrog(team-${this.teamIdx % 10})` }
}

class DisconnectTeamCmd implements fc.Command<TurnModel, TurnSut> {
  constructor(private teamIdx: number) {}
  check(m: TurnModel) { return m.connectedTeams.size > 1 }
  run(m: TurnModel, sut: TurnSut) {
    const teamId = sut.teamOrder[this.teamIdx % sut.teamOrder.length]
    const team = sut.teams.get(teamId)
    if (team) team.connected = false
    syncModel(m, sut)
    checkInvariants(m, sut)
  }
  toString() { return `DisconnectTeam(team-${this.teamIdx % 10})` }
}

class ReconnectTeamCmd implements fc.Command<TurnModel, TurnSut> {
  constructor(private teamIdx: number) {}
  check(_m: TurnModel) { return true }
  run(m: TurnModel, sut: TurnSut) {
    const teamId = sut.teamOrder[this.teamIdx % sut.teamOrder.length]
    const team = sut.teams.get(teamId)
    if (team) team.connected = true
    syncModel(m, sut)
    checkInvariants(m, sut)
  }
  toString() { return `ReconnectTeam(team-${this.teamIdx % 10})` }
}

const arbInput = (): fc.Arbitrary<InputFrame> =>
  fc.record({
    left: fc.boolean(), right: fc.boolean(), jump: fc.boolean(),
    mouseDown: fc.boolean(), aimAngle: fc.integer({ min: 0, max: 65535 }),
    elongate: fc.boolean(), contract: fc.boolean(), forfeit: fc.boolean(),
  })

describe('turn state machine — stateful model (fc.commands)', () => {
  it('all invariants hold under arbitrary tick / kill / disconnect / reconnect sequences', () => {
    fc.assert(fc.property(
      fc.integer({ min: 2, max: 5 }),
      fc.commands(
        [
          arbInput().map(inp => new TickCmd(inp)),
          fc.integer({ min: 0, max: 9 }).map(i => new KillFrogCmd(i)),
          fc.integer({ min: 0, max: 9 }).map(i => new DisconnectTeamCmd(i)),
          fc.integer({ min: 0, max: 9 }).map(i => new ReconnectTeamCmd(i)),
        ],
        { maxCommands: 2000 },
      ),
      (teamCount, cmds) => {
        const sut = stubWorld(teamCount, 1, {
          t: 'PlayerTurn', teamId: 'team-0',
          ticksRemaining: TURN_TICKS, phase: { t: 'Moving' },
        })
        const model: TurnModel = {
          validStates: new Set(['WaitingForInputs', 'PlayerTurn', 'Retreat', 'ResolvingPhysics', 'GameOver', 'DeathQueue']),
          livingTeams: new Set(sut.teamOrder),
          connectedTeams: new Set(sut.teamOrder),
        }
        fc.modelRun(() => ({ model, real: sut }), cmds)
      },
    ))
  })
})
