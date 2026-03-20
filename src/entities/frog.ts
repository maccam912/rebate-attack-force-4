import RAPIER from '@dimforge/rapier2d-compat'
import type { Frog } from '../core/types'

export const FROG_RADIUS = 14

export type PawnEvent =
  | 'jump' | 'groundContact' | 'noGroundContact'
  | 'fireTongue' | 'tongueMiss' | 'tongueRelease' | 'hpZero' | 'blasted'

const PLAYER_COLORS = [
  0xe74c3c, 0x3498db, 0x2ecc71, 0xf39c12,
  0x9b59b6, 0x1abc9c, 0xe67e22, 0xe91e63,
]

export function createFrog(
  id: string,
  playerId: string,
  joinIndex: number,
  pos: { x: number; y: number },
  rapierWorld: RAPIER.World,
): Frog {
  const body = rapierWorld.createRigidBody(
    RAPIER.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y).setLinearDamping(0.3).setCcdEnabled(true)
  )
  rapierWorld.createCollider(
    RAPIER.ColliderDesc.ball(FROG_RADIUS)
      .setMass(1.0).setRestitution(0.3).setFriction(3.0)
      .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
    body,
  )
  const brightness = Math.floor(joinIndex / 8)
  const base = PLAYER_COLORS[joinIndex % 8]
  return {
    id, playerId, hp: 100, state: { t: 'Idle' }, weapon: null,
    rapierBodyHandle: body.handle,
    color: darken(base, brightness * 0.15),
  }
}

export function transitionPawn(frog: Frog, event: PawnEvent): void {
  if (frog.state.t === 'Dead') return
  if (event === 'hpZero') { frog.state = { t: 'Dead' }; return }
  const s = frog.state
  switch (event) {
    case 'jump':
      if (s.t === 'Idle' || s.t === 'Walk') frog.state = { t: 'Jump' }
      break
    case 'noGroundContact':
      if (s.t === 'Jump') frog.state = { t: 'Flight', hurt: false }
      break
    case 'groundContact':
      if (s.t === 'Flight' || s.t === 'Jump') frog.state = { t: 'Idle' }
      break
    case 'tongueMiss':
      if (s.t === 'Tongue') frog.state = { t: 'Flight', hurt: false }
      break
    case 'tongueRelease':
      if (s.t === 'Tongue') frog.state = { t: 'Flight', hurt: false }
      break
    case 'blasted':
      frog.state = { t: 'Flight', hurt: true }
      break
  }
}

function darken(hex: number, amount: number): number {
  const r = Math.max(0, ((hex >> 16) & 0xff) * (1 - amount)) | 0
  const g = Math.max(0, ((hex >> 8) & 0xff) * (1 - amount)) | 0
  const b = Math.max(0, (hex & 0xff) * (1 - amount)) | 0
  return (r << 16) | (g << 8) | b
}
