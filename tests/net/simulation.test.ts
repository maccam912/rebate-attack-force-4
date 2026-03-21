/**
 * Multi-client simulation + property tests using fast-check.
 *
 * fast-check is the TypeScript equivalent of Python's Hypothesis:
 * it generates arbitrary inputs, finds failing cases, then shrinks them
 * to the minimal reproducible counterexample.
 *
 * This file shows two approaches:
 *   1. Model-based: generate sequences of network events (connect, disconnect,
 *      reconnect, submit input) and assert invariants hold throughout.
 *   2. Multi-client agreement: run N independent client simulations through
 *      the same event sequence and assert they all agree on turn state.
 */

import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import {
  createLockstepBuffer, addInputFrame, getInputsForTick,
  markPlayerDisconnected, markPlayerReconnected, swapConnectionId,
} from '../../src/net/lockstep'
import { runTurnSystem, advanceTurn } from '../../src/systems/turns'
import { createTeam } from '../../src/core/team'
import { EMPTY_INPUT } from '../../src/core/types'
import type { InputFrame, TurnState, Frog } from '../../src/core/types'
import type { Team } from '../../src/core/team'
import { TURN_TICKS } from '../../src/core/loop'

// ── Shared helpers ───────────────────────────────────────────────────────────

const emptyFrame = (): InputFrame => ({ ...EMPTY_INPUT })

function makeWorld(teamCount: number, frogsPerTeam = 1) {
  const frogs = new Map<string, Frog>()
  const teams = new Map<string, Team>()
  const teamOrder: string[] = []

  for (let t = 0; t < teamCount; t++) {
    const teamId = `team-${t}`
    const frogIds: string[] = []
    for (let f = 0; f < frogsPerTeam; f++) {
      const frogId = `frog-${t}-${f}`
      frogIds.push(frogId)
      frogs.set(frogId, {
        id: frogId, playerId: teamId, hp: 100,
        state: { t: 'Idle' }, weapon: null, rapierBodyHandle: 0, color: 0,
      })
    }
    const connId = `conn-${t}`
    teams.set(teamId, createTeam(teamId, connId, connId, frogIds, 0))
    teamOrder.push(teamId)
  }

  const turnState: TurnState = {
    t: 'PlayerTurn', teamId: 'team-0', ticksRemaining: TURN_TICKS, phase: { t: 'Moving' },
  }

  return {
    frogs, teams, teamOrder, turnState,
    activeFrogDamaged: false, deathQueue: [], visualEvents: [], tick: 0,
    // Not a full World — just enough for runTurnSystem in unit tests
    rapier: null as any,
  }
}

// ── Multi-client simulation harness ─────────────────────────────────────────

/**
 * Simulates N clients all receiving the same network events.
 * Each client has its own LockstepBuffer; they share the same world snapshot
 * (copied per client) for turn-state checking.
 */
type ClientSim = {
  id: string
  playerId: string
  buf: ReturnType<typeof createLockstepBuffer>
  world: ReturnType<typeof makeWorld>
}

function makeClients(playerIds: string[]): ClientSim[] {
  return playerIds.map((pid, i) => ({
    id: `client-${i}`,
    playerId: pid,
    buf: createLockstepBuffer([...playerIds]),
    world: makeWorld(playerIds.length),
  }))
}

/** Submit one tick of inputs across all clients, then advance turn state. */
function stepClients(clients: ClientSim[], tick: number): boolean {
  // Each client submits their own empty input for this tick
  for (const c of clients) {
    addInputFrame(c.buf, c.playerId, tick, emptyFrame())
  }
  // Cross-post: each client receives all other clients' inputs
  for (const sender of clients) {
    for (const receiver of clients) {
      if (receiver.id !== sender.id) {
        addInputFrame(receiver.buf, sender.playerId, tick, emptyFrame())
      }
    }
  }
  // Advance turn state on each client if inputs are ready
  let allAdvanced = true
  for (const c of clients) {
    const inputs = getInputsForTick(c.buf, tick)
    if (inputs === null) { allAdvanced = false; continue }
    runTurnSystem(c.world, inputs)
    c.world.tick++
  }
  return allAdvanced
}

// ── Network event types for property testing ─────────────────────────────────

type NetEvent =
  | { t: 'tick' }
  | { t: 'disconnect'; playerIdx: number }
  | { t: 'reconnect'; playerIdx: number; newIdSuffix: string }

const arbPlayerIdx = (n: number) => fc.integer({ min: 0, max: n - 1 })

const arbNetEvent = (n: number): fc.Arbitrary<NetEvent> =>
  fc.oneof(
    fc.constant<NetEvent>({ t: 'tick' }),
    arbPlayerIdx(n).map(i => ({ t: 'disconnect' as const, playerIdx: i })),
    fc.record({
      t: fc.constant<'reconnect'>('reconnect'),
      playerIdx: arbPlayerIdx(n),
      newIdSuffix: fc.string({ minLength: 1, maxLength: 4, unit: 'grapheme-ascii' }),
    }),
  )

// ── Property tests ────────────────────────────────────────────────────────────

describe('lockstep buffer — property tests (fast-check)', () => {

  it('all required players submitting inputs always unblocks the tick', () => {
    fc.assert(fc.property(
      fc.array(fc.string(), { minLength: 1, maxLength: 6 }),
      fc.nat({ max: 100 }),
      (playerIds, tick) => {
        const unique = [...new Set(playerIds)]
        if (unique.length === 0) return
        const buf = createLockstepBuffer(unique)
        for (const id of unique) addInputFrame(buf, id, tick, emptyFrame())
        expect(getInputsForTick(buf, tick)).not.toBeNull()
      },
    ))
  })

  it('missing any required player keeps the tick blocked', () => {
    fc.assert(fc.property(
      fc.array(fc.string(), { minLength: 2, maxLength: 6 }),
      fc.nat({ max: 100 }),
      (playerIds, tick) => {
        const unique = [...new Set(playerIds)]
        if (unique.length < 2) return
        const buf = createLockstepBuffer(unique)
        // Submit for everyone EXCEPT the last player
        for (const id of unique.slice(0, -1)) addInputFrame(buf, id, tick, emptyFrame())
        expect(getInputsForTick(buf, tick)).toBeNull()
      },
    ))
  })

  it('disconnecting a player removes their blocking requirement', () => {
    fc.assert(fc.property(
      fc.array(fc.string(), { minLength: 2, maxLength: 6 }),
      fc.nat({ max: 100 }),
      (playerIds, tick) => {
        const unique = [...new Set(playerIds)]
        if (unique.length < 2) return
        const buf = createLockstepBuffer(unique)
        const blocker = unique[unique.length - 1]
        markPlayerDisconnected(buf, blocker)
        // Submit for everyone except the now-disconnected player
        for (const id of unique.slice(0, -1)) addInputFrame(buf, id, tick, emptyFrame())
        expect(getInputsForTick(buf, tick)).not.toBeNull()
      },
    ))
  })

  it('any sequence of disconnect/reconnect leaves at most one entry per player in playerOrder', () => {
    fc.assert(fc.property(
      fc.array(
        fc.record({
          op: fc.oneof(fc.constant('disconnect'), fc.constant('reconnect')),
          player: fc.constantFrom('p1', 'p2', 'p3'),
        }),
        { maxLength: 20 },
      ),
      (ops) => {
        const buf = createLockstepBuffer(['p1', 'p2', 'p3'])
        let suffix = 0
        const currentIds: Record<string, string> = { p1: 'p1', p2: 'p2', p3: 'p3' }
        for (const { op, player } of ops) {
          if (op === 'disconnect') {
            markPlayerDisconnected(buf, currentIds[player])
          } else {
            const newId = `${player}-${++suffix}`
            swapConnectionId(buf, currentIds[player], newId)
            currentIds[player] = newId
          }
        }
        // Each logical player should appear at most once in playerOrder
        const seen = new Set<string>()
        for (const id of buf.playerOrder) {
          expect(seen.has(id)).toBe(false)
          seen.add(id)
        }
      },
    ))
  })

})

describe('multi-client agreement — property tests', () => {

  /**
   * Invariant: after processing any valid sequence of ticks + disconnects,
   * all connected clients agree on the current active team.
   */
  it('all clients agree on active team after mixed tick/disconnect sequences', () => {
    fc.assert(fc.property(
      // Generate a sequence of events for a 3-player game
      fc.array(arbNetEvent(3), { minLength: 1, maxLength: 40 }),
      (events) => {
        const playerIds = ['p0', 'p1', 'p2']
        const clients = makeClients(playerIds)
        let tick = 0

        for (const ev of events) {
          if (ev.t === 'tick') {
            stepClients(clients, tick)
            tick++
          } else if (ev.t === 'disconnect') {
            const pid = playerIds[ev.playerIdx]
            for (const c of clients) {
              markPlayerDisconnected(c.buf, pid)
              const team = c.world.teams.get(`team-${ev.playerIdx}`)
              if (team) team.connected = false
            }
          } else if (ev.t === 'reconnect') {
            const oldPid = playerIds[ev.playerIdx]
            const newPid = `${oldPid}-${ev.newIdSuffix}`
            playerIds[ev.playerIdx] = newPid
            for (const c of clients) {
              swapConnectionId(c.buf, oldPid, newPid)
              const team = c.world.teams.get(`team-${ev.playerIdx}`)
              if (team) {
                team.connected = true
                team.connectionId = newPid
              }
              // Reconnecting client updates its own playerId
              if (c.playerId === oldPid) c.playerId = newPid
            }
          }
        }

        // After all events: every connected client should agree on turnState.teamId
        // (if in a PlayerTurn / Retreat phase)
        const connected = clients.filter(c => {
          const ts = c.world.turnState
          const activeTeam = ts.t === 'PlayerTurn' ? ts.teamId : null
          return activeTeam !== null
        })

        if (connected.length >= 2) {
          const ref = (connected[0].world.turnState as any).teamId
          for (const c of connected.slice(1)) {
            const ts = c.world.turnState as any
            if (ts.t === 'PlayerTurn') {
              expect(ts.teamId).toBe(ref)
            }
          }
        }
      },
    ))
  })

  /**
   * Invariant: a player reconnecting with a new ID must submit frames under
   * the NEW id — submitting under the old id permanently stalls the lockstep.
   */
  it('reconnect with new id: submitting under old id stalls; new id unblocks', () => {
    fc.assert(fc.property(
      fc.string({ minLength: 1, maxLength: 8 }),
      (suffix) => {
        const buf = createLockstepBuffer(['p1', 'p2'])
        const tick = 0
        markPlayerDisconnected(buf, 'p2')
        const newId = `p2-${suffix}`
        swapConnectionId(buf, 'p2', newId)

        // Submit p1's frame
        addInputFrame(buf, 'p1', tick, emptyFrame())
        // Wrong: submit under old id
        addInputFrame(buf, 'p2', tick, emptyFrame())
        expect(getInputsForTick(buf, tick)).toBeNull()

        // Right: submit under new id
        addInputFrame(buf, newId, tick, emptyFrame())
        expect(getInputsForTick(buf, tick)).not.toBeNull()
      },
    ))
  })

  /**
   * Invariant: after any number of disconnect/reconnect cycles for the ACTIVE
   * player, the turn system must eventually advance to the next team
   * (never get stuck in PlayerTurn for a permanently disconnected team).
   */
  it('active player disconnect is always skipped within one runTurnSystem call', () => {
    fc.assert(fc.property(
      fc.integer({ min: 2, max: 5 }),  // team count
      fc.integer({ min: 0, max: 4 }),  // which team is active & disconnects
      (teamCount, activeIdx) => {
        const clamped = activeIdx % teamCount
        const world = makeWorld(teamCount)
        world.turnState = {
          t: 'PlayerTurn',
          teamId: `team-${clamped}`,
          ticksRemaining: TURN_TICKS,
          phase: { t: 'Moving' },
        }
        world.teams.get(`team-${clamped}`)!.connected = false

        runTurnSystem(world, new Map())

        // Must have left the disconnected team's PlayerTurn
        const ts = world.turnState
        if (ts.t === 'PlayerTurn') {
          expect(ts.teamId).not.toBe(`team-${clamped}`)
        } else {
         // Acceptable outcomes: GameOver (if all others also disconnected/dead)
          expect(['GameOver', 'PlayerTurn']).toContain(ts.t)
        }
      },
    ))
  })

  /**
   * Stress test: chains of disconnect → reconnect cycles across 2-5 players.
   * Assert buffer never has stale entries and tick resolution still works.
   */
  it('reconnect cycle stress: buffer resolves ticks after many disconnect/reconnect cycles', () => {
    fc.assert(fc.property(
      fc.integer({ min: 2, max: 5 }),
      fc.array(
        fc.record({
          playerIdx: fc.integer({ min: 0, max: 4 }),
          op: fc.constantFrom('disconnect', 'reconnect'),
        }),
        { minLength: 1, maxLength: 30 },
      ),
      (playerCount, ops) => {
        const playerIds = Array.from({ length: playerCount }, (_, i) => `p${i}`)
        const currentIds = [...playerIds]
        const buf = createLockstepBuffer([...playerIds])
        let suffix = 0

        for (const { playerIdx, op } of ops) {
          const idx = playerIdx % playerCount
          if (op === 'disconnect') {
            markPlayerDisconnected(buf, currentIds[idx])
          } else {
            const newId = `p${idx}-r${++suffix}`
            swapConnectionId(buf, currentIds[idx], newId)
            markPlayerReconnected(buf, newId)
            currentIds[idx] = newId
          }
        }

        // No stale entries: playerOrder should have exactly playerCount entries
        expect(buf.playerOrder.length).toBe(playerCount)
        // All current IDs should be in playerOrder
        for (const id of currentIds) {
          expect(buf.playerOrder).toContain(id)
        }

        // Submit inputs for all non-disconnected players and verify tick resolves
        const tick = 0
        let anyConnected = false
        for (const id of currentIds) {
          if (!buf.disconnected.has(id)) {
            addInputFrame(buf, id, tick, emptyFrame())
            anyConnected = true
          }
        }
        // Should unblock if at least one player is connected and submitted
        if (anyConnected) {
          expect(getInputsForTick(buf, tick)).not.toBeNull()
        }
      },
    ))
  })

  /**
   * Run N ticks through all clients with random disconnects; assert all
   * clients agree on tick count AND turnState.t at each step.
   */
  it('all clients agree on tick count and turn state type after N ticks', () => {
    fc.assert(fc.property(
      fc.array(
        fc.oneof(
          fc.constant<NetEvent>({ t: 'tick' }),
          fc.integer({ min: 0, max: 1 }).map(i => ({ t: 'disconnect' as const, playerIdx: i })),
        ),
        { minLength: 1, maxLength: 50 },
      ),
      (events) => {
        const playerIds = ['p0', 'p1']
        const clients = makeClients(playerIds)
        let tick = 0

        for (const ev of events) {
          if (ev.t === 'tick') {
            stepClients(clients, tick)
            tick++
          } else if (ev.t === 'disconnect') {
            const pid = playerIds[ev.playerIdx]
            for (const c of clients) {
              markPlayerDisconnected(c.buf, pid)
              const team = c.world.teams.get(`team-${ev.playerIdx}`)
              if (team) team.connected = false
            }
          }
        }

        // All clients must agree on tick count
        for (const c of clients) {
          expect(c.world.tick).toBe(clients[0].world.tick)
        }

        // All clients must agree on turnState.t
        const refType = clients[0].world.turnState.t
        for (const c of clients.slice(1)) {
          expect(c.world.turnState.t).toBe(refType)
        }
      },
    ))
  })

  /**
   * Tick monotonicity: inputs submitted for tick T never affect tick T-1.
   * Earlier ticks remain resolvable regardless of later submissions.
   */
  it('tick monotonicity: resolving tick T does not depend on tick T+1 submissions', () => {
    fc.assert(fc.property(
      fc.integer({ min: 0, max: 50 }),
      fc.integer({ min: 1, max: 10 }),
      (baseTick, gap) => {
        const buf = createLockstepBuffer(['p1', 'p2'])

        // Fully submit tick baseTick
        addInputFrame(buf, 'p1', baseTick, emptyFrame())
        addInputFrame(buf, 'p2', baseTick, emptyFrame())
        const resolved = getInputsForTick(buf, baseTick)
        expect(resolved).not.toBeNull()

        // Submit partial inputs for a later tick
        const laterTick = baseTick + gap
        addInputFrame(buf, 'p1', laterTick, emptyFrame())

        // Original tick still resolved (not regressed)
        const still = getInputsForTick(buf, baseTick)
        expect(still).not.toBeNull()

        // Later tick still blocked (only p1 submitted)
        expect(getInputsForTick(buf, laterTick)).toBeNull()
      },
    ))
  })

})
