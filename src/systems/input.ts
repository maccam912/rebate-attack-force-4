import type { InputFrame } from '../core/types'
import { EMPTY_INPUT } from '../core/types'

export type PlayerKeyMap = {
  left: string; right: string; jump: string
  elongate: string; contract: string
}

export const DEFAULT_KEYS: PlayerKeyMap = {
  left: 'a', right: 'd', jump: 'Enter',
  elongate: 's', contract: 'w',  // W shortens, S lengthens
}

const held = new Set<string>()
let mouseButtonDown = false

export function initInputListeners(canvas: HTMLCanvasElement): void {
  window.addEventListener('keydown', e => { held.add(e.key); e.preventDefault() })
  window.addEventListener('keyup', e => held.delete(e.key))
  // Listen on the canvas directly with capture to ensure PixiJS doesn't swallow the events
  canvas.addEventListener('pointerdown', () => { mouseButtonDown = true }, true)
  canvas.addEventListener('pointerup',   () => { mouseButtonDown = false }, true)
  canvas.addEventListener('pointerleave', () => { mouseButtonDown = false }, true)
  // Fallback on window
  window.addEventListener('mousedown', () => { mouseButtonDown = true })
  window.addEventListener('mouseup',   () => { mouseButtonDown = false })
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
    mouseDown: mouseButtonDown,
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
