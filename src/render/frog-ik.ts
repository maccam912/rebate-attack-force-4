import type { Vec2 } from '../core/types'

// Constants derived from FROG_RADIUS = 14
const FROG_RADIUS = 14
export const THIGH = FROG_RADIUS * 0.85
export const SHIN = FROG_RADIUS * 0.80
export const HIP_X = FROG_RADIUS * 0.38
export const HIP_Y = FROG_RADIUS * 0.45
export const LEG_REACH = THIGH + SHIN

const STEP_THRESHOLD = 18
const STEP_FRAMES = 8

export function solveTwoBoneIK(
  hip: Vec2, foot: Vec2, thigh: number, shin: number, side: number,
): Vec2 {
  const dx = foot.x - hip.x
  const dy = foot.y - hip.y
  const dist = Math.hypot(dx, dy) || 0.001
  const maxReach = thigh + shin
  const d = Math.min(dist, maxReach - 0.01)
  const cosAngle = (thigh * thigh + d * d - shin * shin) / (2 * thigh * d)
  const angle = Math.acos(Math.max(-1, Math.min(1, cosAngle)))
  const baseAngle = Math.atan2(dy, dx)
  const kneeAngle = baseAngle - angle * side
  return {
    x: hip.x + Math.cos(kneeAngle) * thigh,
    y: hip.y + Math.sin(kneeAngle) * thigh,
  }
}

export interface LegState {
  leftFoot: Vec2
  rightFoot: Vec2
  leftLifted: boolean
  rightLifted: boolean
  leftStepFrom: Vec2
  leftTarget: Vec2
  leftStepT: number
  rightStepFrom: Vec2
  rightTarget: Vec2
  rightStepT: number
  lastBody: Vec2
}

export function createLegState(bodyPos: Vec2): LegState {
  return {
    leftFoot: { x: bodyPos.x - HIP_X, y: bodyPos.y + HIP_Y + THIGH + SHIN * 0.5 },
    rightFoot: { x: bodyPos.x + HIP_X, y: bodyPos.y + HIP_Y + THIGH + SHIN * 0.5 },
    leftLifted: false,
    rightLifted: false,
    leftStepFrom: { x: bodyPos.x - HIP_X, y: bodyPos.y + HIP_Y + THIGH + SHIN * 0.5 },
    leftTarget: { x: bodyPos.x - HIP_X, y: bodyPos.y + HIP_Y + THIGH + SHIN * 0.5 },
    leftStepT: 0,
    rightStepFrom: { x: bodyPos.x + HIP_X, y: bodyPos.y + HIP_Y + THIGH + SHIN * 0.5 },
    rightTarget: { x: bodyPos.x + HIP_X, y: bodyPos.y + HIP_Y + THIGH + SHIN * 0.5 },
    rightStepT: 0,
    lastBody: { x: bodyPos.x, y: bodyPos.y },
  }
}

export function lerpArc(from: Vec2, to: Vec2, t: number, arcHeight: number): Vec2 {
  const x = from.x + (to.x - from.x) * t
  const y = from.y + (to.y - from.y) * t - arcHeight * Math.sin(t * Math.PI)
  return { x, y }
}

function defaultTarget(bodyPos: Vec2, side: -1 | 1): Vec2 {
  return {
    x: bodyPos.x + side * HIP_X,
    y: bodyPos.y + HIP_Y + THIGH + SHIN * 0.5,
  }
}

export function updateFootAnchors(state: LegState, bodyPos: Vec2, airborne: boolean): void {
  // When airborne, feet just dangle — clear lifted flags and follow body loosely
  if (airborne) {
    state.leftLifted = false
    state.rightLifted = false
    state.leftFoot = defaultTarget(bodyPos, -1)
    state.rightFoot = defaultTarget(bodyPos, 1)
    state.lastBody = { x: bodyPos.x, y: bodyPos.y }
    return
  }

  // Advance any in-progress steps
  if (state.leftLifted) {
    state.leftStepT = Math.min(state.leftStepT + 1 / STEP_FRAMES, 1)
    const t = state.leftStepT
    state.leftFoot = lerpArc(state.leftStepFrom, state.leftTarget, t, 6)
    if (t >= 1) {
      state.leftLifted = false
      state.leftFoot = { ...state.leftTarget }
      state.leftStepT = 0
    }
  }

  if (state.rightLifted) {
    state.rightStepT = Math.min(state.rightStepT + 1 / STEP_FRAMES, 1)
    const t = state.rightStepT
    state.rightFoot = lerpArc(state.rightStepFrom, state.rightTarget, t, 6)
    if (t >= 1) {
      state.rightLifted = false
      state.rightFoot = { ...state.rightTarget }
      state.rightStepT = 0
    }
  }

  // Check if either foot needs a new step (only one foot lifted at a time)
  if (!state.leftLifted && !state.rightLifted) {
    const leftTarget = defaultTarget(bodyPos, -1)
    const rightTarget = defaultTarget(bodyPos, 1)

    const leftDist = Math.hypot(
      state.leftFoot.x - leftTarget.x,
      state.leftFoot.y - leftTarget.y,
    )
    const rightDist = Math.hypot(
      state.rightFoot.x - rightTarget.x,
      state.rightFoot.y - rightTarget.y,
    )

    if (leftDist > STEP_THRESHOLD || rightDist > STEP_THRESHOLD) {
      // Step with the foot that is farther from its target
      if (leftDist >= rightDist) {
        state.leftLifted = true
        state.leftStepFrom = { ...state.leftFoot }
        state.leftTarget = leftTarget
        state.leftStepT = 0
      } else {
        state.rightLifted = true
        state.rightStepFrom = { ...state.rightFoot }
        state.rightTarget = rightTarget
        state.rightStepT = 0
      }
    }
  }

  state.lastBody = { x: bodyPos.x, y: bodyPos.y }
}
