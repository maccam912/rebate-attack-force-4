import type { World } from './world'
import type { InputFrame } from './types'

export const PHYSICS_HZ = 120
export const PHYSICS_STEP = 1 / PHYSICS_HZ
export const RETREAT_TICKS = 600
export const TURN_TICKS = 3600
export const MAX_RESOLVE_TICKS = 480
export const STALL_TIMEOUT_TICKS = 360
export const MAX_GOLF_CHARGE_TICKS = 120
export const BUNGEE_FACTOR = 1.3
export const TONGUE_SPEED = 3200
export const MAX_TONGUE_LENGTH = 800

export type SystemFn = (world: World, inputs: Map<string, InputFrame>) => void

export type LoopConfig = {
  world: World
  systems: SystemFn[]
  render: (alpha: number) => void
  getInputs: (tick: number) => Map<string, InputFrame> | null
  onStall: (stalledTick: number) => void
}

export function startLoop(config: LoopConfig): () => void {
  let accumulator = 0
  let lastTime = performance.now()
  let stallTicks = 0
  let rafId = 0

  function tick(now: number) {
    const dt = Math.min((now - lastTime) / 1000, 0.1)
    lastTime = now
    accumulator += dt

    while (accumulator >= PHYSICS_STEP) {
      const inputs = config.getInputs(config.world.tick)
      if (inputs === null) {
        stallTicks++
        if (stallTicks > STALL_TIMEOUT_TICKS) {
          config.onStall(config.world.tick)
          stallTicks = 0
        }
        break
      }
      stallTicks = 0
      for (const sys of config.systems) sys(config.world, inputs)
      config.world.tick++
      accumulator -= PHYSICS_STEP
    }

    config.render(accumulator / PHYSICS_STEP)
    rafId = requestAnimationFrame(tick)
  }

  rafId = requestAnimationFrame(tick)
  return () => cancelAnimationFrame(rafId)
}
