import { describe, it, expect } from 'vitest'
import {
  createTeam,
  activeFrogForTeam,
  teamForConnection,
  livingFrogCount,
  advanceTeamFrogIndex,
} from '../../src/core/team'
import type { Frog } from '../../src/core/types'

const stubFrog = (id: string, teamId: string, dead = false): Frog => ({
  id, playerId: teamId, hp: dead ? 0 : 100,
  state: dead ? { t: 'Dead' } : { t: 'Idle' },
  weapon: null, rapierBodyHandle: 0, color: 0,
})

describe('createTeam', () => {
  it('creates a team with correct defaults', () => {
    const team = createTeam('team-0', 'conn-abc', 'conn-abc', ['frog-0-0', 'frog-0-1'], 0xe74c3c)
    expect(team.id).toBe('team-0')
    expect(team.connectionId).toBe('conn-abc')
    expect(team.frogIds).toEqual(['frog-0-0', 'frog-0-1'])
    expect(team.nextFrogIndex).toBe(0)
    expect(team.weapon).toBeNull()
    expect(team.color).toBe(0xe74c3c)
    expect(team.connected).toBe(true)
    expect(team.lastHeartbeat).toBe(0)
  })
})

describe('activeFrogForTeam', () => {
  it('returns frog at nextFrogIndex', () => {
    const team = createTeam('team-0', 'conn', 'conn', ['f0', 'f1', 'f2'], 0)
    team.nextFrogIndex = 1
    const frogs = new Map([
      ['f0', stubFrog('f0', 'team-0')],
      ['f1', stubFrog('f1', 'team-0')],
      ['f2', stubFrog('f2', 'team-0')],
    ])
    expect(activeFrogForTeam(team, frogs)?.id).toBe('f1')
  })

  it('returns null when all frogs are dead', () => {
    const team = createTeam('team-0', 'conn', 'conn', ['f0', 'f1'], 0)
    const frogs = new Map([
      ['f0', stubFrog('f0', 'team-0', true)],
      ['f1', stubFrog('f1', 'team-0', true)],
    ])
    expect(activeFrogForTeam(team, frogs)).toBeNull()
  })

  it('skips dead frogs searching forward from nextFrogIndex', () => {
    const team = createTeam('team-0', 'conn', 'conn', ['f0', 'f1', 'f2'], 0)
    team.nextFrogIndex = 0
    const frogs = new Map([
      ['f0', stubFrog('f0', 'team-0', true)],
      ['f1', stubFrog('f1', 'team-0')],
      ['f2', stubFrog('f2', 'team-0')],
    ])
    expect(activeFrogForTeam(team, frogs)?.id).toBe('f1')
  })
})

describe('advanceTeamFrogIndex', () => {
  it('advances to next living frog', () => {
    const team = createTeam('team-0', 'conn', 'conn', ['f0', 'f1', 'f2'], 0)
    team.nextFrogIndex = 0
    const frogs = new Map([
      ['f0', stubFrog('f0', 'team-0')],
      ['f1', stubFrog('f1', 'team-0')],
      ['f2', stubFrog('f2', 'team-0')],
    ])
    advanceTeamFrogIndex(team, frogs)
    expect(team.nextFrogIndex).toBe(1)
  })

  it('skips dead frogs', () => {
    const team = createTeam('team-0', 'conn', 'conn', ['f0', 'f1', 'f2'], 0)
    team.nextFrogIndex = 0
    const frogs = new Map([
      ['f0', stubFrog('f0', 'team-0')],
      ['f1', stubFrog('f1', 'team-0', true)],
      ['f2', stubFrog('f2', 'team-0')],
    ])
    advanceTeamFrogIndex(team, frogs)
    expect(team.nextFrogIndex).toBe(2)
  })

  it('wraps around to beginning', () => {
    const team = createTeam('team-0', 'conn', 'conn', ['f0', 'f1', 'f2'], 0)
    team.nextFrogIndex = 2
    const frogs = new Map([
      ['f0', stubFrog('f0', 'team-0')],
      ['f1', stubFrog('f1', 'team-0')],
      ['f2', stubFrog('f2', 'team-0')],
    ])
    advanceTeamFrogIndex(team, frogs)
    expect(team.nextFrogIndex).toBe(0)
  })
})

describe('teamForConnection', () => {
  it('finds team by connectionId', () => {
    const teams = new Map([
      ['team-0', createTeam('team-0', 'conn-a', 'conn-a', [], 0)],
      ['team-1', createTeam('team-1', 'conn-b', 'conn-b', [], 0)],
    ])
    expect(teamForConnection(teams, 'conn-b')?.id).toBe('team-1')
  })

  it('returns null for unknown connection', () => {
    const teams = new Map([
      ['team-0', createTeam('team-0', 'conn-a', 'conn-a', [], 0)],
    ])
    expect(teamForConnection(teams, 'conn-z')).toBeNull()
  })
})

describe('livingFrogCount', () => {
  it('counts non-dead frogs', () => {
    const team = createTeam('team-0', 'conn', 'conn', ['f0', 'f1', 'f2'], 0)
    const frogs = new Map([
      ['f0', stubFrog('f0', 'team-0')],
      ['f1', stubFrog('f1', 'team-0', true)],
      ['f2', stubFrog('f2', 'team-0')],
    ])
    expect(livingFrogCount(team, frogs)).toBe(2)
  })
})
