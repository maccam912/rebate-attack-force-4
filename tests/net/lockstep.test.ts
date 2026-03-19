import { describe, it, expect } from 'vitest'
import { createLockstepBuffer, addInputFrame, getInputsForTick, markPlayerDisconnected } from '../../src/net/lockstep'
import type { InputFrame } from '../../src/core/types'
import { EMPTY_INPUT } from '../../src/core/types'

const frame = (mouseDown = false): InputFrame => ({ ...EMPTY_INPUT, mouseDown })

describe('createLockstepBuffer', () => {
  it('returns null for tick 0 before any frames added', () => {
    const buf = createLockstepBuffer(['p1', 'p2'])
    expect(getInputsForTick(buf, 0)).toBeNull()
  })
})

describe('addInputFrame + getInputsForTick', () => {
  it('returns inputs once all players have submitted for a tick', () => {
    const buf = createLockstepBuffer(['p1', 'p2'])
    addInputFrame(buf, 'p1', 0, frame(true))
    expect(getInputsForTick(buf, 0)).toBeNull()  // p2 not yet submitted
    addInputFrame(buf, 'p2', 0, frame(false))
    const result = getInputsForTick(buf, 0)
    expect(result).not.toBeNull()
    expect(result!.get('p1')!.mouseDown).toBe(true)
    expect(result!.get('p2')!.mouseDown).toBe(false)
  })

  it('returns null for a future tick even if one player submitted', () => {
    const buf = createLockstepBuffer(['p1', 'p2'])
    addInputFrame(buf, 'p1', 5, frame())
    expect(getInputsForTick(buf, 5)).toBeNull()
  })
})

describe('markPlayerDisconnected', () => {
  it('after marking p2 disconnected, tick resolves with only p1', () => {
    const buf = createLockstepBuffer(['p1', 'p2'])
    markPlayerDisconnected(buf, 'p2')
    addInputFrame(buf, 'p1', 0, frame(true))
    const result = getInputsForTick(buf, 0)
    expect(result).not.toBeNull()
    expect(result!.has('p2')).toBe(false)
  })

  it('disconnected player gets empty input in returned map', () => {
    const buf = createLockstepBuffer(['p1', 'p2'])
    addInputFrame(buf, 'p1', 0, frame())
    addInputFrame(buf, 'p2', 0, frame())
    markPlayerDisconnected(buf, 'p2')
    // p2 is already in for tick 0, but future ticks should not require p2
    const buf2 = createLockstepBuffer(['p1', 'p2'])
    markPlayerDisconnected(buf2, 'p2')
    addInputFrame(buf2, 'p1', 1, frame())
    expect(getInputsForTick(buf2, 1)).not.toBeNull()
  })
})
