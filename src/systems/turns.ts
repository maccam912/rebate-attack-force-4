import type { TurnState, Frog, WeaponType, InputFrame } from '../core/types'
import type { World } from '../core/world'
import { TURN_TICKS, RETREAT_TICKS, MAX_RESOLVE_TICKS } from '../core/loop'
import { releaseTongue } from './tongue'
import { explodeAt } from './damage'

const DEATH_SETTLE_TICKS = 120
const DEATH_EXPLOSION_RADIUS = 80
const DEATH_EXPLOSION_DAMAGE = 35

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
      const frog = [...world.frogs.values()].find(f => f.playerId === ts.playerId)
      if (frog) releaseTongue(frog, world)
      world.turnState = { t: 'ResolvingPhysics', playerId: ts.playerId, ticksRemaining: MAX_RESOLVE_TICKS }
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
  world.turnState = tickTurns(world.turnState, world.playerOrder, world.frogs)

  // If retreat just ended, force-release any frog still swinging on their tongue
  if (wasRetreat && world.turnState.t !== 'Retreat') {
    for (const frog of world.frogs.values()) releaseTongue(frog, world)
  }

  // Intercept: if ResolvingPhysics just ended, check death queue before advancing
  if (prevState.t === 'ResolvingPhysics' && world.turnState.t !== 'ResolvingPhysics') {
    if (world.deathQueue.length > 0) {
      world.turnState = {
        t: 'DeathQueue',
        playerId: (prevState as any).playerId,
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
    // Pop next frog from queue and explode
    const frogId = world.deathQueue.shift()
    if (!frogId) {
      // Queue empty — advance to next player's turn using the stored playerId
      world.turnState = advanceTurn(world.playerOrder, world.frogs, ts.playerId)
      return
    }

    const frog = world.frogs.get(frogId)
    if (frog) {
      const body = world.rapier.getRigidBody(frog.rapierBodyHandle)
      const pos = body.translation()
      const explodePos = { x: pos.x, y: pos.y }

      // Remove frog from physics and world
      world.rapier.removeRigidBody(body)
      world.frogs.delete(frogId)

      // Explode at resting position — this may kill more frogs, pushing to deathQueue
      explodeAt(explodePos, DEATH_EXPLOSION_RADIUS, DEATH_EXPLOSION_DAMAGE, world)
      world.visualEvents.push({ t: 'deathExplosion', pos: explodePos, radius: DEATH_EXPLOSION_RADIUS })
    }

    world.turnState = {
      t: 'DeathQueue',
      playerId: ts.playerId,
      settleTicksRemaining: DEATH_SETTLE_TICKS,
      currentFrogId: frogId ?? null,
    }
    return
  }

  // Counting down settle time
  ts.settleTicksRemaining--
  if (ts.settleTicksRemaining > 0) return

  // Settle done — clear current frog and immediately try to pop next or advance
  ts.currentFrogId = null

  const nextFrogId = world.deathQueue.shift()
  if (!nextFrogId) {
    world.turnState = advanceTurn(world.playerOrder, world.frogs, ts.playerId)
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
    playerId: ts.playerId,
    settleTicksRemaining: DEATH_SETTLE_TICKS,
    currentFrogId: nextFrogId,
  }
}
