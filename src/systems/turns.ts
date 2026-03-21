import type { TurnState, Frog, WeaponType, InputFrame } from '../core/types'
import type { World } from '../core/world'
import type { Team } from '../core/team'
import { activeFrogForTeam, advanceTeamFrogIndex, livingFrogCount } from '../core/team'
import { TURN_TICKS, RETREAT_TICKS, MAX_RESOLVE_TICKS } from '../core/loop'
import { releaseTongue } from './tongue'
import { explodeAt } from './damage'

const DEATH_SETTLE_TICKS = 120
const DEATH_EXPLOSION_RADIUS = 80
const DEATH_EXPLOSION_DAMAGE = 35

export function startTeamTurn(teamId: string): TurnState {
  return { t: 'PlayerTurn', teamId, ticksRemaining: TURN_TICKS, phase: { t: 'Moving' } }
}

/** Start a team's turn, equipping team weapon if present. */
function beginTeamTurn(teamId: string, teams: Map<string, Team>, frogs: Map<string, Frog>): TurnState {
  const team = teams.get(teamId)
  if (!team) return startTeamTurn(teamId)

  const activeFrog = activeFrogForTeam(team, frogs)
  if (!activeFrog) return startTeamTurn(teamId)

  if (team.weapon) {
    activeFrog.weapon = team.weapon
    return {
      t: 'PlayerTurn', teamId, ticksRemaining: TURN_TICKS,
      phase: { t: 'WeaponSelected', weapon: team.weapon, chargeFrames: 0 },
    }
  }

  activeFrog.weapon = null
  return startTeamTurn(teamId)
}

export function tickTurns(
  ts: TurnState,
  teamOrder: string[],
  frogs: Map<string, Frog>,
  teams: Map<string, Team>,
): TurnState {
  if (ts.t === 'WaitingForInputs' || ts.t === 'GameOver') return ts

  if (ts.t === 'PlayerTurn') {
    const next = { ...ts, ticksRemaining: ts.ticksRemaining - 1 }
    if (next.ticksRemaining <= 0) {
      return { t: 'Retreat', teamId: ts.teamId, ticksRemaining: RETREAT_TICKS }
    }
    return next
  }

  if (ts.t === 'Retreat') {
    const next = { ...ts, ticksRemaining: ts.ticksRemaining - 1 }
    if (next.ticksRemaining <= 0) return { t: 'ResolvingPhysics', teamId: ts.teamId, ticksRemaining: MAX_RESOLVE_TICKS }
    return next
  }

  if (ts.t === 'ResolvingPhysics') {
    const next = { ...ts, ticksRemaining: ts.ticksRemaining - 1 }
    if (next.ticksRemaining > 0) return next
    // Advance frog round-robin for the team whose turn just ended
    const currentTeam = teams.get(ts.teamId)
    if (currentTeam) advanceTeamFrogIndex(currentTeam, frogs)
    return advanceTurn(teamOrder, frogs, teams, ts.teamId)
  }

  return ts
}

export function advanceTurn(
  teamOrder: string[],
  frogs: Map<string, Frog>,
  teams: Map<string, Team>,
  currentTeamId: string,
): TurnState {
  // Count teams with living frogs
  const livingTeams = teamOrder.filter(tid => {
    const team = teams.get(tid)
    return team && livingFrogCount(team, frogs) > 0
  })
  if (livingTeams.length <= 1) {
    return { t: 'GameOver', winner: livingTeams[0] ?? 'nobody' }
  }

  // Find next connected team with living frogs
  const idx = teamOrder.indexOf(currentTeamId)
  for (let i = 1; i <= teamOrder.length; i++) {
    const candidateId = teamOrder[(idx + i) % teamOrder.length]
    const team = teams.get(candidateId)
    if (!team) continue
    if (livingFrogCount(team, frogs) === 0) continue
    if (!team.connected) continue
    return beginTeamTurn(candidateId, teams, frogs)
  }

  // All other living teams are disconnected — still give them a turn.
  // runTurnSystem will immediately skip disconnected teams.
  for (let i = 1; i <= teamOrder.length; i++) {
    const candidateId = teamOrder[(idx + i) % teamOrder.length]
    const team = teams.get(candidateId)
    if (!team) continue
    if (livingFrogCount(team, frogs) === 0) continue
    return beginTeamTurn(candidateId, teams, frogs)
  }

  return { t: 'GameOver', winner: livingTeams[0] ?? 'nobody' }
}

export function applyForfeit(teamId: string, frogs: Map<string, Frog>, teams: Map<string, Team>): void {
  const team = teams.get(teamId)
  if (!team) return
  const frog = activeFrogForTeam(team, frogs)
  if (frog) { frog.hp = 0; frog.state = { t: 'Dead' } }
}

export function applyTurnInputs(world: World, inputs: Map<string, InputFrame>): void {
  const ts = world.turnState
  if (ts.t !== 'PlayerTurn') return

  const team = world.teams.get(ts.teamId)
  if (!team) return
  const input = inputs.get(team.connectionId ?? '')
  if (!input) return

  if (input.forfeit) {
    applyForfeit(ts.teamId, world.frogs, world.teams)
    return
  }

  const phase = ts.phase
  if (phase.t === 'WeaponSelected') {
    if (input.jump) {
      phase.chargeFrames = Math.min(phase.chargeFrames + 1, 120)
    }
  }
}

export function onCrateCollected(world: World, teamId: string, weapon: WeaponType): void {
  const ts = world.turnState
  if (ts.t !== 'PlayerTurn') return
  if (ts.teamId !== teamId) return
  if (ts.phase.t !== 'Moving' && ts.phase.t !== 'WeaponSelected') return

  const team = world.teams.get(teamId)
  if (!team) return

  // Store on team
  team.weapon = weapon

  ts.phase = { t: 'WeaponSelected', weapon, chargeFrames: 0 }
  const frog = activeFrogForTeam(team, world.frogs)
  if (frog) frog.weapon = weapon
}

export function onWeaponFired(world: World, resolveAtTick: number | null): void {
  const ts = world.turnState
  if (ts.t !== 'PlayerTurn' || ts.phase.t !== 'WeaponSelected') return

  // Consume weapon from team
  const team = world.teams.get(ts.teamId)
  if (team) team.weapon = null

  ts.phase = { t: 'Fired', resolveAtTick }
}

export function onProjectileResolved(world: World): void {
  const ts = world.turnState
  if (ts.t !== 'PlayerTurn' || ts.phase.t !== 'Fired') return
  ts.phase.resolveAtTick = world.tick
}

export function checkFiredResolution(world: World): void {
  const ts = world.turnState
  if (ts.t !== 'PlayerTurn' || ts.phase.t !== 'Fired') return
  const resolveAt = ts.phase.resolveAtTick
  if (resolveAt !== null && world.tick >= resolveAt) {
    world.turnState = { t: 'Retreat', teamId: ts.teamId, ticksRemaining: RETREAT_TICKS }
  }
}

export function runTurnSystem(world: World, inputs: Map<string, InputFrame>): void {
  // Skip disconnected team's turn immediately (per spec: no timer, no input wait)
  const ts0 = world.turnState
  if (ts0.t === 'PlayerTurn') {
    const team = world.teams.get(ts0.teamId)
    if (team && !team.connected) {
      world.turnState = advanceTurn(world.teamOrder, world.frogs, world.teams, ts0.teamId)
      return
    }
  }

  // Turn interruption: active frog took damage → skip to ResolvingPhysics
  if (world.activeFrogDamaged) {
    world.activeFrogDamaged = false
    const ts = world.turnState
    if (ts.t === 'PlayerTurn' || ts.t === 'Retreat') {
      const team = world.teams.get(ts.teamId)
      if (team) {
        const frog = activeFrogForTeam(team, world.frogs)
        if (frog) releaseTongue(frog, world)
      }
      world.turnState = { t: 'ResolvingPhysics', teamId: ts.teamId, ticksRemaining: MAX_RESOLVE_TICKS }
      return
    }
  }

  // DeathQueue processing
  if (world.turnState.t === 'DeathQueue') {
    tickDeathQueue(world)
    return
  }

  applyTurnInputs(world, inputs)
  checkFiredResolution(world)

  const wasRetreat = world.turnState.t === 'Retreat'
  const prevState = world.turnState
  world.turnState = tickTurns(world.turnState, world.teamOrder, world.frogs, world.teams)

  // If retreat just ended, force-release any frog still swinging
  if (wasRetreat && world.turnState.t !== 'Retreat') {
    for (const frog of world.frogs.values()) releaseTongue(frog, world)
  }

  // Intercept: if ResolvingPhysics just ended, check death queue before advancing
  if (prevState.t === 'ResolvingPhysics' && world.turnState.t !== 'ResolvingPhysics') {
    if (world.deathQueue.length > 0) {
      world.turnState = {
        t: 'DeathQueue',
        teamId: prevState.teamId,
        settleTicksRemaining: 0,
        currentFrogId: null,
      }
    }
  }
}

function tickDeathQueue(world: World): void {
  const ts = world.turnState
  if (ts.t !== 'DeathQueue') return

  if (ts.currentFrogId === null) {
    const frogId = world.deathQueue.shift()
    if (!frogId) {
      world.turnState = advanceTurn(world.teamOrder, world.frogs, world.teams, ts.teamId)
      return
    }

    const frog = world.frogs.get(frogId)
    if (frog) {
      const body = world.rapier.getRigidBody(frog.rapierBodyHandle)
      const pos = body.translation()
      const explodePos = { x: pos.x, y: pos.y }
      world.rapier.removeRigidBody(body)
      world.frogs.delete(frogId)
      explodeAt(explodePos, DEATH_EXPLOSION_RADIUS, DEATH_EXPLOSION_DAMAGE, world)
      world.visualEvents.push({ t: 'deathExplosion', pos: explodePos, radius: DEATH_EXPLOSION_RADIUS })
    }

    world.turnState = {
      t: 'DeathQueue',
      teamId: ts.teamId,
      settleTicksRemaining: DEATH_SETTLE_TICKS,
      currentFrogId: frogId ?? null,
    }
    return
  }

  ts.settleTicksRemaining--
  if (ts.settleTicksRemaining > 0) return

  ts.currentFrogId = null

  const nextFrogId = world.deathQueue.shift()
  if (!nextFrogId) {
    world.turnState = advanceTurn(world.teamOrder, world.frogs, world.teams, ts.teamId)
    return
  }

  const nextFrog = world.frogs.get(nextFrogId)
  if (nextFrog) {
    const body = world.rapier.getRigidBody(nextFrog.rapierBodyHandle)
    const pos = body.translation()
    const explodePos = { x: pos.x, y: pos.y }
    world.rapier.removeRigidBody(body)
    world.frogs.delete(nextFrogId)
    explodeAt(explodePos, DEATH_EXPLOSION_RADIUS, DEATH_EXPLOSION_DAMAGE, world)
    world.visualEvents.push({ t: 'deathExplosion', pos: explodePos, radius: DEATH_EXPLOSION_RADIUS })
  }

  world.turnState = {
    t: 'DeathQueue',
    teamId: ts.teamId,
    settleTicksRemaining: DEATH_SETTLE_TICKS,
    currentFrogId: nextFrogId,
  }
}
