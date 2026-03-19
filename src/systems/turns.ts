import type { TurnState, Frog, WeaponType, InputFrame } from '../core/types'
import type { World } from '../core/world'
import { TURN_TICKS, RETREAT_TICKS, MAX_RESOLVE_TICKS } from '../core/loop'
import { releaseTongue } from './tongue'

export function startPlayerTurn(playerId: string): TurnState {
  return { t: 'PlayerTurn', playerId, ticksRemaining: TURN_TICKS, phase: { t: 'Moving' } }
}

export function tickTurns(
  ts: TurnState,
  playerOrder: string[],
  frogs: Map<string, Frog>,
  currentPlayerId?: string,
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
    if (next.ticksRemaining <= 0) return { t: 'ResolvingPhysics', ticksRemaining: MAX_RESOLVE_TICKS }
    return next
  }

  if (ts.t === 'ResolvingPhysics') {
    const next = { ...ts, ticksRemaining: ts.ticksRemaining - 1 }
    if (next.ticksRemaining > 0) return next
    // Find next player
    return advanceTurn(playerOrder, frogs, currentPlayerId ?? '')
  }

  return ts
}

export function advanceTurn(
  playerOrder: string[],
  frogs: Map<string, Frog>,
  currentPlayerId: string,
): TurnState {
  const living = playerOrder.filter(id => frogs.get(id)?.state.t !== 'Dead')
  if (living.length <= 1) {
    return { t: 'GameOver', winner: living[0] ?? 'nobody' }
  }
  const idx = playerOrder.indexOf(currentPlayerId)
  for (let i = 1; i <= playerOrder.length; i++) {
    const candidate = playerOrder[(idx + i) % playerOrder.length]
    if (frogs.get(candidate)?.state.t !== 'Dead') {
      return startPlayerTurn(candidate)
    }
  }
  return { t: 'GameOver', winner: living[0] }
}

export function applyForfeit(playerId: string, frogs: Map<string, Frog>): void {
  const frog = frogs.get(playerId)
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
  const frog = [...world.frogs.values()].find(f => f.playerId === playerId)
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
  applyTurnInputs(world, inputs)
  checkFiredResolution(world)

  const ts = world.turnState
  const prev = ts.t === 'PlayerTurn' || ts.t === 'Retreat' || ts.t === 'ResolvingPhysics'
    ? (ts as any).playerId ?? ''
    : ''

  const wasRetreat = ts.t === 'Retreat'
  world.turnState = tickTurns(world.turnState, world.playerOrder, world.frogs, prev)

  // If retreat just ended, force-release any frog still swinging on their tongue
  if (wasRetreat && world.turnState.t !== 'Retreat') {
    for (const frog of world.frogs.values()) releaseTongue(frog, world)
  }
}
