import { describe, it, expect } from 'vitest'
import {
  startTeamTurn, tickTurns, applyForfeit, runTurnSystem,
} from '../../src/systems/turns'
import type { TurnState, Frog } from '../../src/core/types'
import type { Team } from '../../src/core/team'
import { createTeam } from '../../src/core/team'
import { TURN_TICKS, RETREAT_TICKS, MAX_RESOLVE_TICKS } from '../../src/core/loop'

const stubFrog = (id: string, teamId: string, dead = false): Frog => ({
  id, playerId: teamId, hp: dead ? 0 : 100,
  state: dead ? { t: 'Dead' } : { t: 'Idle' },
  weapon: null, rapierBodyHandle: 0, color: 0,
})

function makeTeamsAndFrogs(teamCount: number, frogsPerTeam: number) {
  const frogs = new Map<string, Frog>()
  const teams = new Map<string, Team>()
  const teamOrder: string[] = []
  for (let t = 0; t < teamCount; t++) {
    const teamId = `team-${t}`
    const frogIds: string[] = []
    for (let f = 0; f < frogsPerTeam; f++) {
      const frogId = `frog-${t}-${f}`
      frogIds.push(frogId)
      frogs.set(frogId, stubFrog(frogId, teamId))
    }
    teams.set(teamId, createTeam(teamId, `conn-${t}`, `conn-${t}`, frogIds, 0))
    teamOrder.push(teamId)
  }
  return { frogs, teams, teamOrder }
}

describe('startTeamTurn', () => {
  it('sets PlayerTurn with correct teamId and timer', () => {
    const state = startTeamTurn('team-0')
    expect(state).toMatchObject({ t: 'PlayerTurn', teamId: 'team-0', ticksRemaining: TURN_TICKS, phase: { t: 'Moving' } })
  })
})

describe('tickTurns', () => {
  it('decrements ticksRemaining each tick', () => {
    const { frogs, teams, teamOrder } = makeTeamsAndFrogs(2, 1)
    let ts: TurnState = { t: 'PlayerTurn', teamId: 'team-0', ticksRemaining: 10, phase: { t: 'Moving' } }
    ts = tickTurns(ts, teamOrder, frogs, teams)
    expect((ts as any).ticksRemaining).toBe(9)
  })

  it('transitions PlayerTurn to Retreat when timer hits 0', () => {
    const { frogs, teams, teamOrder } = makeTeamsAndFrogs(2, 1)
    let ts: TurnState = { t: 'PlayerTurn', teamId: 'team-0', ticksRemaining: 1, phase: { t: 'Moving' } }
    ts = tickTurns(ts, teamOrder, frogs, teams)
    expect(ts.t).toBe('Retreat')
    expect((ts as any).teamId).toBe('team-0')
  })

  it('transitions Retreat to ResolvingPhysics when timer hits 0', () => {
    const { frogs, teams, teamOrder } = makeTeamsAndFrogs(2, 1)
    let ts: TurnState = { t: 'Retreat', teamId: 'team-0', ticksRemaining: 1 }
    ts = tickTurns(ts, teamOrder, frogs, teams)
    expect(ts.t).toBe('ResolvingPhysics')
    expect((ts as any).teamId).toBe('team-0')
  })

  it('advances to next team after ResolvingPhysics', () => {
    const { frogs, teams, teamOrder } = makeTeamsAndFrogs(2, 1)
    let ts: TurnState = { t: 'ResolvingPhysics', teamId: 'team-0', ticksRemaining: 1 }
    ts = tickTurns(ts, teamOrder, frogs, teams)
    expect(ts.t).toBe('PlayerTurn')
    expect((ts as any).teamId).toBe('team-1')
  })

  it('skips teams with all frogs dead', () => {
    const { frogs, teams, teamOrder } = makeTeamsAndFrogs(3, 1)
    frogs.get('frog-1-0')!.state = { t: 'Dead' }
    let ts: TurnState = { t: 'ResolvingPhysics', teamId: 'team-0', ticksRemaining: 1 }
    ts = tickTurns(ts, teamOrder, frogs, teams)
    expect((ts as any).teamId).toBe('team-2')
  })

  it('skips disconnected teams', () => {
    const { frogs, teams, teamOrder } = makeTeamsAndFrogs(3, 1)
    teams.get('team-1')!.connected = false
    let ts: TurnState = { t: 'ResolvingPhysics', teamId: 'team-0', ticksRemaining: 1 }
    ts = tickTurns(ts, teamOrder, frogs, teams)
    expect((ts as any).teamId).toBe('team-2')
  })

  it('triggers GameOver when only one team has living frogs', () => {
    const { frogs, teams, teamOrder } = makeTeamsAndFrogs(2, 2)
    frogs.get('frog-1-0')!.state = { t: 'Dead' }
    frogs.get('frog-1-1')!.state = { t: 'Dead' }
    let ts: TurnState = { t: 'ResolvingPhysics', teamId: 'team-0', ticksRemaining: 1 }
    ts = tickTurns(ts, teamOrder, frogs, teams)
    expect(ts).toMatchObject({ t: 'GameOver', winner: 'team-0' })
  })

  it('wraps around to first team after last', () => {
    const { frogs, teams, teamOrder } = makeTeamsAndFrogs(3, 1)
    let ts: TurnState = { t: 'ResolvingPhysics', teamId: 'team-2', ticksRemaining: 1 }
    ts = tickTurns(ts, teamOrder, frogs, teams)
    expect(ts.t).toBe('PlayerTurn')
    expect((ts as any).teamId).toBe('team-0')
  })

  it('advances frog round-robin within a team after turn', () => {
    const { frogs, teams, teamOrder } = makeTeamsAndFrogs(2, 3)
    const team0 = teams.get('team-0')!
    expect(team0.nextFrogIndex).toBe(0)
    let ts: TurnState = { t: 'ResolvingPhysics', teamId: 'team-0', ticksRemaining: 1 }
    ts = tickTurns(ts, teamOrder, frogs, teams)
    // team-0's turn ended, nextFrogIndex should advance
    expect(team0.nextFrogIndex).toBe(1)
  })
})

describe('applyForfeit', () => {
  it('marks active frog as Dead', () => {
    const { frogs, teams } = makeTeamsAndFrogs(2, 2)
    applyForfeit('team-0', frogs, teams)
    // Should kill the frog at nextFrogIndex (0)
    expect(frogs.get('frog-0-0')!.state.t).toBe('Dead')
  })
})

const stubWorld = (teamCount: number, frogsPerTeam: number, turnState: TurnState): any => {
  const { frogs, teams, teamOrder } = makeTeamsAndFrogs(teamCount, frogsPerTeam)
  return {
    frogs, teams, teamOrder, turnState,
    activeFrogDamaged: false,
    deathQueue: [],
    visualEvents: [],
    tick: 0,
  }
}

describe('turn interruption on damage', () => {
  it('skips to ResolvingPhysics when activeFrogDamaged is true during PlayerTurn', () => {
    const world = stubWorld(2, 1, {
      t: 'PlayerTurn', teamId: 'team-0', ticksRemaining: 100, phase: { t: 'Moving' },
    })
    world.activeFrogDamaged = true
    runTurnSystem(world, new Map())
    expect(world.turnState.t).toBe('ResolvingPhysics')
    expect((world.turnState as any).teamId).toBe('team-0')
    expect((world.turnState as any).ticksRemaining).toBe(MAX_RESOLVE_TICKS)
    expect(world.activeFrogDamaged).toBe(false)
  })

  it('skips to ResolvingPhysics when activeFrogDamaged is true during Retreat', () => {
    const world = stubWorld(2, 1, {
      t: 'Retreat', teamId: 'team-0', ticksRemaining: 100,
    })
    world.activeFrogDamaged = true
    runTurnSystem(world, new Map())
    expect(world.turnState.t).toBe('ResolvingPhysics')
    expect(world.activeFrogDamaged).toBe(false)
  })
})

describe('disconnected team skip', () => {
  it('immediately advances past a disconnected team PlayerTurn', () => {
    const world = stubWorld(3, 1, {
      t: 'PlayerTurn', teamId: 'team-1', ticksRemaining: 100, phase: { t: 'Moving' },
    })
    world.teams.get('team-1')!.connected = false
    runTurnSystem(world, new Map())
    // Should have advanced to team-2 (skipping disconnected team-1)
    expect(world.turnState.t).toBe('PlayerTurn')
    expect((world.turnState as any).teamId).toBe('team-2')
  })
})

describe('DeathQueue', () => {
  it('transitions from ResolvingPhysics to DeathQueue when deathQueue is non-empty', () => {
    const world = stubWorld(2, 1, {
      t: 'ResolvingPhysics', teamId: 'team-0', ticksRemaining: 1,
    })
    world.deathQueue = ['frog-1-0']
    runTurnSystem(world, new Map())
    expect(world.turnState.t).toBe('DeathQueue')
    expect((world.turnState as any).teamId).toBe('team-0')
  })

  it('advances to next team turn when ResolvingPhysics ends and deathQueue is empty', () => {
    const world = stubWorld(2, 1, {
      t: 'ResolvingPhysics', teamId: 'team-0', ticksRemaining: 1,
    })
    runTurnSystem(world, new Map())
    expect(world.turnState.t).toBe('PlayerTurn')
    expect((world.turnState as any).teamId).toBe('team-1')
  })

  it('counts down settleTicksRemaining when processing a death', () => {
    const world = stubWorld(2, 1, {
      t: 'DeathQueue', teamId: 'team-0', settleTicksRemaining: 50, currentFrogId: 'frog-1-0',
    })
    runTurnSystem(world, new Map())
    expect(world.turnState.t).toBe('DeathQueue')
    expect((world.turnState as any).settleTicksRemaining).toBe(49)
  })
})

describe('weapon sync at turn start', () => {
  it('equips team weapon on active frog at turn start', () => {
    const { frogs, teams, teamOrder } = makeTeamsAndFrogs(2, 2)
    teams.get('team-1')!.weapon = 'bazooka'
    let ts: TurnState = { t: 'ResolvingPhysics', teamId: 'team-0', ticksRemaining: 1 }
    ts = tickTurns(ts, teamOrder, frogs, teams)
    // Now it's team-1's turn
    expect((ts as any).teamId).toBe('team-1')
    expect(frogs.get('frog-1-0')!.weapon).toBe('bazooka')
    expect((ts as any).phase).toMatchObject({ t: 'WeaponSelected', weapon: 'bazooka', chargeFrames: 0 })
  })

  it('starts in Moving phase when team has no weapon', () => {
    const { frogs, teams, teamOrder } = makeTeamsAndFrogs(2, 1)
    let ts: TurnState = { t: 'ResolvingPhysics', teamId: 'team-0', ticksRemaining: 1 }
    ts = tickTurns(ts, teamOrder, frogs, teams)
    expect((ts as any).teamId).toBe('team-1')
    expect((ts as any).phase).toMatchObject({ t: 'Moving' })
  })
})

void RETREAT_TICKS // suppress unused-import warning; used as documentation of constant availability
