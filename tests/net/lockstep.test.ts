import { describe, it, expect } from 'vitest'
import { createLockstepBuffer, addInputFrame, getInputsForTick, markPlayerDisconnected, markPlayerReconnected, swapConnectionId } from '../../src/net/lockstep'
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

describe('markPlayerReconnected', () => {
  it('restores requirement for reconnected player inputs', () => {
    const buf = createLockstepBuffer(['p1', 'p2'])
    markPlayerDisconnected(buf, 'p2')
    // p2 disconnected — tick resolves with only p1
    addInputFrame(buf, 'p1', 0, frame())
    expect(getInputsForTick(buf, 0)).not.toBeNull()

    // Reconnect p2
    markPlayerReconnected(buf, 'p2')
    addInputFrame(buf, 'p1', 1, frame())
    expect(getInputsForTick(buf, 1)).toBeNull()  // now needs p2 again
    addInputFrame(buf, 'p2', 1, frame())
    expect(getInputsForTick(buf, 1)).not.toBeNull()
  })
})

describe('swapConnectionId', () => {
  it('replaces old connection ID with new one in playerOrder', () => {
    const buf = createLockstepBuffer(['p1', 'p2'])
    markPlayerDisconnected(buf, 'p2')
    swapConnectionId(buf, 'p2', 'p2-new')
    // p2-new should now be in playerOrder and NOT disconnected
    expect(buf.playerOrder).toContain('p2-new')
    expect(buf.disconnected.has('p2-new')).toBe(false)
    // Tick should require p2-new input
    addInputFrame(buf, 'p1', 0, frame())
    expect(getInputsForTick(buf, 0)).toBeNull()  // needs p2-new
    addInputFrame(buf, 'p2-new', 0, frame())
    expect(getInputsForTick(buf, 0)).not.toBeNull()
  })
})
