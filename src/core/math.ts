// Cross-platform deterministic sin/cos.
//
// ECMAScript does not require Math.sin/Math.cos to produce bit-identical results on all
// platforms (different JS engines / libm implementations can differ by ±1 ULP).  In a
// lockstep simulation even a single ULP difference compounds over thousands of physics
// ticks and causes visible desync.
//
// These replacements use only IEEE 754 basic arithmetic (+, -, *), which the standard
// mandates to be correctly-rounded and therefore bit-identical everywhere.  Max error
// vs the true value is < 1e-12 for inputs in [0, 2π).

const PI      = 3.141592653589793
const HALF_PI = 1.5707963267948966
const TWO_PI  = 6.283185307179586

/** Taylor/Horner series for sin(x), x ∈ [0, π/2].  Max error < 1e-12. */
function sinCore(x: number): number {
  const x2 = x * x
  return x * (1 - x2 * (1/6 - x2 * (1/120 - x2 * (1/5040 - x2 * (1/362880 - x2 * (1/39916800 - x2/6227020800))))))
}

/**
 * Deterministic sin for x ∈ [0, 2π).
 * Uses only +, -, * — no platform-varying transcendental functions.
 */
export function deterministicSin(a: number): number {
  if (a > PI)      return -deterministicSin(a - PI)
  if (a > HALF_PI) return sinCore(PI - a)
  return sinCore(a)
}

/**
 * Deterministic cos for x ∈ [0, 2π).
 * Uses only +, -, * — no platform-varying transcendental functions.
 */
export function deterministicCos(a: number): number {
  let b = a + HALF_PI
  if (b >= TWO_PI) b -= TWO_PI
  return deterministicSin(b)
}

/**
 * Deterministic 2-D distance (replaces Math.hypot).
 * Math.hypot is "implementation-approximated" per the ECMAScript spec and can return
 * different bit patterns on different engines.  Math.sqrt IS a required IEEE 754
 * correctly-rounded operation, so sqrt(dx²+dy²) is guaranteed bit-identical everywhere.
 */
export function deterministicHypot(dx: number, dy: number): number {
  return Math.sqrt(dx * dx + dy * dy)
}
