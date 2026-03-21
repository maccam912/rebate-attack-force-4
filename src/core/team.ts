import type { Frog, WeaponType } from './types'

export type TeamSyncData = {
  id: string
  playerId: string
  connectionId: string | null
  frogIds: string[]
  nextFrogIndex: number
  weapon: WeaponType | null
  color: number
  connected: boolean
}

export type Team = {
  id: string
  playerId: string
  connectionId: string | null
  frogIds: string[]
  nextFrogIndex: number
  weapon: WeaponType | null
  color: number
  connected: boolean
  lastHeartbeat: number
}

export function createTeam(
  id: string,
  playerId: string,
  connectionId: string | null,
  frogIds: string[],
  color: number,
): Team {
  return {
    id,
    playerId,
    connectionId,
    frogIds,
    nextFrogIndex: 0,
    weapon: null,
    color,
    connected: true,
    lastHeartbeat: 0,
  }
}

/** Returns the frog at team.nextFrogIndex, skipping dead frogs. Null if all dead. */
export function activeFrogForTeam(team: Team, frogs: Map<string, Frog>): Frog | null {
  const count = team.frogIds.length
  for (let i = 0; i < count; i++) {
    const idx = (team.nextFrogIndex + i) % count
    const frog = frogs.get(team.frogIds[idx])
    if (frog && frog.state.t !== 'Dead') return frog
  }
  return null
}

/** Advance nextFrogIndex to the next living frog (for next turn). */
export function advanceTeamFrogIndex(team: Team, frogs: Map<string, Frog>): void {
  const count = team.frogIds.length
  for (let i = 1; i <= count; i++) {
    const idx = (team.nextFrogIndex + i) % count
    const frog = frogs.get(team.frogIds[idx])
    if (frog && frog.state.t !== 'Dead') {
      team.nextFrogIndex = idx
      return
    }
  }
}

export function teamForConnection(teams: Map<string, Team>, connectionId: string): Team | null {
  for (const team of teams.values()) {
    if (team.connectionId === connectionId) return team
  }
  return null
}

export function livingFrogCount(team: Team, frogs: Map<string, Frog>): number {
  let count = 0
  for (const frogId of team.frogIds) {
    const frog = frogs.get(frogId)
    if (frog && frog.state.t !== 'Dead') count++
  }
  return count
}
