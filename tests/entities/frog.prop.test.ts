import { describe, it, expect } from 'vitest'
import * as fc from 'fast-check'
import { transitionPawn, type PawnEvent } from '../../src/entities/frog'
import type { PawnState, Frog } from '../../src/core/types'

const ALL_EVENTS: PawnEvent[] = [
  'jump', 'groundContact', 'noGroundContact',
  'fireTongue', 'tongueMiss', 'tongueRelease', 'hpZero', 'blasted',
]

const arbPawnEvent = fc.constantFrom<PawnEvent>(...ALL_EVENTS)

const arbLivingState: fc.Arbitrary<PawnState> = fc.oneof(
  fc.constant<PawnState>({ t: 'Idle' }),
  fc.constant<PawnState>({ t: 'Walk' }),
  fc.constant<PawnState>({ t: 'Jump' }),
  fc.integer({ min: 1, max: 60 }).map(n => ({ t: 'ChargingJump' as const, ticksLeft: n })),
  fc.boolean().map(hurt => ({ t: 'Flight' as const, hurt })),
)

const arbAnyState: fc.Arbitrary<PawnState> = fc.oneof(
  arbLivingState,
  fc.constant<PawnState>({ t: 'Dead' }),
)

const stubFrog = (state: PawnState): Frog => ({
  id: 'f1', playerId: 'p1', hp: 100, state,
  weapon: null, rapierBodyHandle: 0, color: 0,
})

describe('pawn state machine — property tests', () => {
  it('Dead is terminal: no event changes state from Dead', () => {
    fc.assert(fc.property(arbPawnEvent, (event) => {
      const f = stubFrog({ t: 'Dead' })
      transitionPawn(f, event)
      expect(f.state.t).toBe('Dead')
    }))
  })

  it('hpZero always transitions any living state to Dead', () => {
    fc.assert(fc.property(arbLivingState, (state) => {
      const f = stubFrog(state)
      transitionPawn(f, 'hpZero')
      expect(f.state.t).toBe('Dead')
    }))
  })

  it('blasted always transitions any living state to Flight(hurt=true)', () => {
    fc.assert(fc.property(arbLivingState, (state) => {
      const f = stubFrog(state)
      transitionPawn(f, 'blasted')
      expect(f.state).toEqual({ t: 'Flight', hurt: true })
    }))
  })

  it('state is never undefined or null after any transition', () => {
    fc.assert(fc.property(arbAnyState, arbPawnEvent, (state, event) => {
      const f = stubFrog(state)
      transitionPawn(f, event)
      expect(f.state).toBeDefined()
      expect(f.state.t).toBeDefined()
    }))
  })

  it('hp is never mutated by transitionPawn', () => {
    fc.assert(fc.property(
      arbAnyState,
      arbPawnEvent,
      fc.integer({ min: 0, max: 100 }),
      (state, event, hp) => {
        const f = stubFrog(state)
        f.hp = hp
        transitionPawn(f, event)
        expect(f.hp).toBe(hp)
      },
    ))
  })

  it('groundContact only transitions Flight or Jump to Idle', () => {
    fc.assert(fc.property(arbAnyState, (state) => {
      const f = stubFrog(state)
      const before = f.state.t
      transitionPawn(f, 'groundContact')
      if (before === 'Flight' || before === 'Jump') {
        expect(f.state.t).toBe('Idle')
      } else if (before === 'Dead') {
        expect(f.state.t).toBe('Dead')
      } else {
        expect(f.state.t).toBe(before)
      }
    }))
  })

  it('jump only transitions Idle or Walk to Jump', () => {
    fc.assert(fc.property(arbAnyState, (state) => {
      const f = stubFrog(state)
      const before = f.state.t
      transitionPawn(f, 'jump')
      if (before === 'Idle' || before === 'Walk') {
        expect(f.state.t).toBe('Jump')
      } else if (before === 'Dead') {
        expect(f.state.t).toBe('Dead')
      } else {
        expect(f.state.t).toBe(before)
      }
    }))
  })

  it('any sequence of random events from a living state never produces an invalid state tag', () => {
    const VALID_TAGS = ['Idle', 'Walk', 'Jump', 'ChargingJump', 'Flight', 'Tongue', 'Dead']
    fc.assert(fc.property(
      arbLivingState,
      fc.array(arbPawnEvent, { minLength: 1, maxLength: 30 }),
      (initial, events) => {
        const f = stubFrog(initial)
        for (const ev of events) transitionPawn(f, ev)
        expect(VALID_TAGS).toContain(f.state.t)
      },
    ))
  })
})
