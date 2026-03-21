/** mulberry32 — fast, seedable, deterministic 32-bit PRNG */
export type Prng = {
  (): number
  getState(): number
  setState(s: number): void
}

export function makePrng(seed: number): Prng {
  let s = seed >>> 0
  const prng = function prng(): number {
    s |= 0
    s = s + 0x6d2b79f5 | 0
    let t = Math.imul(s ^ s >>> 15, 1 | s)
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t
    return ((t ^ t >>> 14) >>> 0) / 4294967296
  } as Prng
  prng.getState = () => s
  prng.setState = (newS: number) => { s = newS >>> 0 }
  return prng
}

export function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min))
}

export function pick<T>(rng: () => number, arr: T[]): T {
  return arr[randInt(rng, 0, arr.length)]
}
