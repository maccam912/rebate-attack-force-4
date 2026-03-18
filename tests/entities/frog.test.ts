import { describe, it, expect } from 'vitest'
import { transitionPawn } from '../../src/entities/frog'
import type { PawnState, Frog } from '../../src/core/types'

const stub = (state: PawnState): Frog => ({
  id: 'f1', playerId: 'p1', hp: 100, state,
  weapon: null, rapierBodyHandle: 0, color: 0xff0000,
})

describe('transitionPawn', () => {
  it('Idle + jump -> Jump', () => {
    const f = stub({ t: 'Idle' })
    transitionPawn(f, 'jump')
    expect(f.state.t).toBe('Jump')
  })

  it('Flight + groundContact -> Idle', () => {
    const f = stub({ t: 'Flight', hurt: false })
    transitionPawn(f, 'groundContact')
    expect(f.state.t).toBe('Idle')
  })

  it('Tongue(Travelling) + tongueMiss -> Flight', () => {
    const f = stub({ t: 'Tongue', phase: { t: 'Travelling', tipPos: {x:0,y:0}, direction: {x:1,y:0} } })
    transitionPawn(f, 'tongueMiss')
    expect(f.state).toEqual({ t: 'Flight', hurt: false })
  })

  it('Tongue(Attached) + tongueRelease -> Flight', () => {
    const f = stub({ t: 'Tongue', phase: { t: 'Attached', anchorPos: {x:100,y:0}, restLength: 80, totalLength: 80, wrapPoints: [] } })
    transitionPawn(f, 'tongueRelease')
    expect(f.state).toEqual({ t: 'Flight', hurt: false })
  })

  it('hpZero transitions to Dead from any living state', () => {
    const states: PawnState[] = [
      { t: 'Idle' }, { t: 'Walk' }, { t: 'Jump' }, { t: 'Flight', hurt: false },
    ]
    for (const state of states) {
      const f = stub(state)
      transitionPawn(f, 'hpZero')
      expect(f.state.t).toBe('Dead')
    }
  })

  it('Dead is terminal', () => {
    const f = stub({ t: 'Dead' })
    transitionPawn(f, 'jump')
    expect(f.state.t).toBe('Dead')
  })
})
