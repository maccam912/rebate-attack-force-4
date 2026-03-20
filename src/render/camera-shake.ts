export type CameraShake = {
  trauma: number
  seed: number
}

const MAX_OFFSET = 12
const DECAY = 0.025

export function createCameraShake(): CameraShake {
  return { trauma: 0, seed: 0 }
}

export function addTrauma(shake: CameraShake, amount: number): void {
  shake.trauma = Math.min(1, shake.trauma + amount)
}

export function updateShake(shake: CameraShake): { x: number; y: number } {
  if (shake.trauma <= 0) return { x: 0, y: 0 }

  const intensity = shake.trauma * shake.trauma
  shake.seed++
  const nx = Math.sin(shake.seed * 47.1) * Math.cos(shake.seed * 31.7)
  const ny = Math.cos(shake.seed * 53.3) * Math.sin(shake.seed * 29.1)

  shake.trauma = Math.max(0, shake.trauma - DECAY)

  return {
    x: nx * MAX_OFFSET * intensity,
    y: ny * MAX_OFFSET * intensity,
  }
}
