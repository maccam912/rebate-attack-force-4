import type { TurnState, Frog, WeaponType, InputFrame } from '../core/types'
import type { World } from '../core/world'
import { TURN_TICKS, RETREAT_TICKS, MAX_RESOLVE_TICKS } from '../core/loop'
import { releaseTongue } from './tongue'

/** Helper: find a frog by its owning player ID (frogs map is keyed by frog.id, not playerId). */
function frogForPlayer(frogs: Map<string, Frog>, playerId: string): Frog | undefined {
  for (const f of frogs.values()) {
    if (f.playerId === playerId) return f
  }
  return undefined
}

export function startPlayerTurn(playerId: string): TurnState {
  return { t: 'PlayerTurn', playerId, ticksRemaining: TURN_TICKS, phase: { t: 'Moving' } }
}

export function tickTurns(
  ts: TurnState,
  playerOrder: string[],
  frogs: Map<string, Frog>,
): TurnState {
  if (ts.t === 'WaitingForInputs' || ts.t === 'GameOver') return ts

  if (ts.t === 'PlayerTurn') {
    const next = { ...ts, ticksRemaining: ts.ticksRemaining - 1 }
    if (next.ticksRemaining <= 0) {
      return { t: 'Retreat', playerId: ts.playerId, ticksRemaining: RETREAT_TICKS }
    }
    return next
  }

  if (ts.t === 'Retreat') {
    const next = { ...ts, ticksRemaining: ts.ticksRemaining - 1 }
    if (next.ticksRemaining <= 0) return { t: 'ResolvingPhysics', playerId: ts.playerId, ticksRemaining: MAX_RESOLVE_TICKS }
    return next
  }

  if (ts.t === 'ResolvingPhysics') {
    const next = { ...ts, ticksRemaining: ts.ticksRemaining - 1 }
    if (next.ticksRemaining > 0) return next
    return advanceTurn(playerOrder, frogs, ts.playerId)
  }

  return ts
}

export function advanceTurn(
  playerOrder: string[],
  frogs: Map<string, Frog>,
  currentPlayerId: string,
): TurnState {
  const living = playerOrder.filter(id => {
    const frog = frogForPlayer(frogs, id)
    return frog && frog.state.t !== 'Dead'
  })
  if (living.length <= 1) {
    return { t: 'GameOver', winner: living[0] ?? 'nobody' }
  }
  const idx = playerOrder.indexOf(currentPlayerId)
  for (let i = 1; i <= playerOrder.length; i++) {
    const candidate = playerOrder[(idx + i) % playerOrder.length]
    const frog = frogForPlayer(frogs, candidate)
    if (frog && frog.state.t !== 'Dead') {
      return startPlayerTurn(candidate)
    }
  }
  return { t: 'GameOver', winner: living[0] }
}

export function applyForfeit(playerId: string, frogs: Map<string, Frog>): void {
  const frog = frogForPlayer(frogs, playerId)
  if (frog) frog.state = { t: 'Dead' }
}

export function applyTurnInputs(world: World, inputs: Map<string, InputFrame>): void {
  const ts = world.turnState
  if (ts.t !== 'PlayerTurn') return

  const input = inputs.get(ts.playerId)
  if (!input) return

  if (input.forfeit) {
    applyForfeit(ts.playerId, world.frogs)
    return
  }

  const phase = ts.phase
  if (phase.t === 'WeaponSelected') {
    if (input.jump) {
      phase.chargeFrames = Math.min(phase.chargeFrames + 1, 120)
    }
  }
}

export function onCrateCollected(world: World, playerId: string, weapon: WeaponType): void {
  const ts = world.turnState
  if (ts.t !== 'PlayerTurn') return
  if (ts.playerId !== playerId) return
  if (ts.phase.t !== 'Moving' && ts.phase.t !== 'WeaponSelected') return
  ts.phase = { t: 'WeaponSelected', weapon, chargeFrames: 0 }
  const frog = frogForPlayer(world.frogs, playerId)
  if (frog) frog.weapon = weapon
}

export function onWeaponFired(world: World, resolveAtTick: number | null): void {
  const ts = world.turnState
  if (ts.t !== 'PlayerTurn' || ts.phase.t !== 'WeaponSelected') return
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
    world.turnState = { t: 'Retreat', playerId: ts.playerId, ticksRemaining: RETREAT_TICKS }
  }
}

export function runTurnSystem(world: World, inputs: Map<string, InputFrame>): void {
  // Turn interruption: active frog took damage → skip to ResolvingPhysics
  if (world.activeFrogDamaged) {
    world.activeFrogDamaged = false
    const ts = world.turnState
    if (ts.t === 'PlayerTurn' || ts.t === 'Retreat') {
      // Release tongue if mid-swing
      const frog = [...world.frogs.values()].find(f => f.playerId === ts.playerId)
      if (frog) releaseTongue(frog, world)
      world.turnState = { t: 'ResolvingPhysics', playerId: ts.playerId, ticksRemaining: MAX_RESOLVE_TICKS }
      return
    }
  }

  applyTurnInputs(world, inputs)
  checkFiredResolution(world)

  const wasRetreat = world.turnState.t === 'Retreat'
  world.turnState = tickTurns(world.turnState, world.playerOrder, world.frogs)

  // If retreat just ended, force-release any frog still swinging on their tongue
  if (wasRetreat && world.turnState.t !== 'Retreat') {
    for (const frog of world.frogs.values()) releaseTongue(frog, world)
  }
}
