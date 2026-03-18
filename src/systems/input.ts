import type { InputFrame } from '../core/types'
import { EMPTY_INPUT } from '../core/types'

export type PlayerKeyMap = {
  left: string; right: string; jump: string
  fire: string; release: string
  elongate: string; contract: string
}

export const DEFAULT_KEYS: PlayerKeyMap = {
  left: 'ArrowLeft', right: 'ArrowRight', jump: 'ArrowUp',
  fire: 'z', release: 'x', elongate: 'ArrowUp', contract: 'ArrowDown',
}

const held = new Set<string>()

export function initInputListeners(): void {
  window.addEventListener('keydown', e => { held.add(e.key); e.preventDefault() })
  window.addEventListener('keyup', e => held.delete(e.key))
}

export function captureInput(
  keyMap: PlayerKeyMap,
  aimAngle: number,
  forfeit = false,
): InputFrame {
  return {
    left: held.has(keyMap.left),
    right: held.has(keyMap.right),
    jump: held.has(keyMap.jump),
    fire: held.has(keyMap.fire),
    release: held.has(keyMap.release),
    aimAngle: Math.round((aimAngle / (2 * Math.PI)) * 65536) % 65536,
    elongate: held.has(keyMap.elongate),
    contract: held.has(keyMap.contract),
    forfeit,
  }
}

export function getMouseAimAngle(
  mouseX: number, mouseY: number,
  frogScreenX: number, frogScreenY: number,
): number {
  return Math.atan2(mouseY - frogScreenY, mouseX - frogScreenX)
}

// Suppress unused import — EMPTY_INPUT used by consumers of this module
void EMPTY_INPUT
