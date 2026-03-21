import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import {
  createTeam, activeFrogForTeam, advanceTeamFrogIndex,
  livingFrogCount, teamForConnection,
} from '../../src/core/team'
import type { Frog } from '../../src/core/types'

const stubFrog = (id: string, teamId: string, dead = false): Frog => ({
  id, playerId: teamId, hp: dead ? 0 : 100,
  state: dead ? { t: 'Dead' } : { t: 'Idle' },
  weapon: null, rapierBodyHandle: 0, color: 0,
})

function makeTeamAndFrogs(frogCount: number, deadSet: Set<number>) {
  const frogIds: string[] = []
  const frogs = new Map<string, Frog>()
  for (let i = 0; i < frogCount; i++) {
    const id = `f-${i}`
    frogIds.push(id)
    frogs.set(id, stubFrog(id, 'team-0', deadSet.has(i)))
  }
  const team = createTeam('team-0', 'conn', 'conn', frogIds, 0)
  return { team, frogs }
}

describe('team — property tests', () => {
  it('activeFrogForTeam never returns a dead frog', () => {
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 8 }),
      fc.array(fc.boolean(), { minLength: 1, maxLength: 8 }),
      fc.nat({ max: 7 }),
      (rawCount, deadFlags, startIdx) => {
        const count = Math.min(rawCount, deadFlags.length)
        if (count === 0) return
        const deadSet = new Set<number>()
        for (let i = 0; i < count; i++) if (deadFlags[i]) deadSet.add(i)
        const { team, frogs } = makeTeamAndFrogs(count, deadSet)
        team.nextFrogIndex = startIdx % count
        const frog = activeFrogForTeam(team, frogs)
        if (frog) expect(frog.state.t).not.toBe('Dead')
      },
    ))
  })

  it('activeFrogForTeam returns null iff all frogs are dead', () => {
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 8 }),
      fc.array(fc.boolean(), { minLength: 1, maxLength: 8 }),
      (rawCount, deadFlags) => {
        const count = Math.min(rawCount, deadFlags.length)
        if (count === 0) return
        const deadSet = new Set<number>()
        for (let i = 0; i < count; i++) if (deadFlags[i]) deadSet.add(i)
        const { team, frogs } = makeTeamAndFrogs(count, deadSet)
        const result = activeFrogForTeam(team, frogs)
        const allDead = deadSet.size === count
        if (allDead) expect(result).toBeNull()
        else expect(result).not.toBeNull()
      },
    ))
  })

  it('livingFrogCount equals count of non-dead frogs', () => {
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 8 }),
      fc.array(fc.boolean(), { minLength: 1, maxLength: 8 }),
      (rawCount, deadFlags) => {
        const count = Math.min(rawCount, deadFlags.length)
        if (count === 0) return
        const deadSet = new Set<number>()
        for (let i = 0; i < count; i++) if (deadFlags[i]) deadSet.add(i)
        const { team, frogs } = makeTeamAndFrogs(count, deadSet)
        expect(livingFrogCount(team, frogs)).toBe(count - deadSet.size)
      },
    ))
  })

  it('advanceTeamFrogIndex cycles through all living frogs exactly once', () => {
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 8 }),
      (count) => {
        const { team, frogs } = makeTeamAndFrogs(count, new Set())
        const visited: string[] = []
        for (let i = 0; i < count; i++) {
          const frog = activeFrogForTeam(team, frogs)!
          visited.push(frog.id)
          advanceTeamFrogIndex(team, frogs)
        }
        expect(new Set(visited).size).toBe(count)
      },
    ))
  })

  it('advanceTeamFrogIndex never sets index out of bounds', () => {
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 8 }),
      fc.array(fc.boolean(), { minLength: 1, maxLength: 8 }),
      fc.integer({ min: 1, max: 20 }),
      (rawCount, deadFlags, advances) => {
        const count = Math.min(rawCount, deadFlags.length)
        if (count === 0) return
        const deadSet = new Set<number>()
        for (let i = 0; i < count; i++) if (deadFlags[i]) deadSet.add(i)
        const { team, frogs } = makeTeamAndFrogs(count, deadSet)
        for (let i = 0; i < advances; i++) advanceTeamFrogIndex(team, frogs)
        expect(team.nextFrogIndex).toBeGreaterThanOrEqual(0)
        expect(team.nextFrogIndex).toBeLessThan(count)
      },
    ))
  })

  it('activeFrogForTeam is deterministic: same state produces same result', () => {
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 8 }),
      fc.nat({ max: 7 }),
      (count, idx) => {
        const { team, frogs } = makeTeamAndFrogs(count, new Set())
        team.nextFrogIndex = idx % count
        const a = activeFrogForTeam(team, frogs)
        const b = activeFrogForTeam(team, frogs)
        expect(a?.id).toBe(b?.id)
      },
    ))
  })

  it('teamForConnection returns the team with matching connectionId', () => {
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 6 }),
      fc.nat({ max: 5 }),
      (teamCount, targetIdx) => {
        const clamped = targetIdx % teamCount
        const teams = new Map<string, ReturnType<typeof createTeam>>()
        for (let i = 0; i < teamCount; i++) {
          teams.set(`team-${i}`, createTeam(`team-${i}`, `conn-${i}`, `conn-${i}`, [], 0))
        }
        const found = teamForConnection(teams, `conn-${clamped}`)
        expect(found?.id).toBe(`team-${clamped}`)
      },
    ))
  })
})
