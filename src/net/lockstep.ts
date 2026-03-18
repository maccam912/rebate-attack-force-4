import type { InputFrame } from '../core/types'

export type LockstepBuffer = {
  playerOrder: string[]
  disconnected: Set<string>
  buffer: Map<number, Map<string, InputFrame>>
}

export function createLockstepBuffer(playerOrder: string[]): LockstepBuffer {
  return { playerOrder: [...playerOrder], disconnected: new Set(), buffer: new Map() }
}

export function addInputFrame(buf: LockstepBuffer, playerId: string, tick: number, frame: InputFrame): void {
  if (!buf.buffer.has(tick)) buf.buffer.set(tick, new Map())
  buf.buffer.get(tick)!.set(playerId, frame)
}

export function getInputsForTick(buf: LockstepBuffer, tick: number): Map<string, InputFrame> | null {
  const required = buf.playerOrder.filter(id => !buf.disconnected.has(id))
  const tickMap = buf.buffer.get(tick)
  if (!tickMap) return null

  for (const id of required) {
    if (!tickMap.has(id)) return null
  }

  const result = new Map<string, InputFrame>()
  for (const id of required) result.set(id, tickMap.get(id)!)
  return result
}

export function markPlayerDisconnected(buf: LockstepBuffer, playerId: string): void {
  buf.disconnected.add(playerId)
}

export function pruneOldTicks(buf: LockstepBuffer, beforeTick: number): void {
  for (const tick of buf.buffer.keys()) {
    if (tick < beforeTick) buf.buffer.delete(tick)
  }
}
