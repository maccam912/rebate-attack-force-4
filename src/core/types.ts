import type { TeamSyncData } from './team'

// ── Primitives ───────────────────────────────────────────────────
export type Vec2 = { x: number; y: number }

// ── Input ────────────────────────────────────────────────────────
export type InputFrame = {
  left: boolean
  right: boolean
  jump: boolean
  mouseDown: boolean
  /** uint16: encode = Math.round(angle / (2*Math.PI) * 65536) % 65536 */
  aimAngle: number
  elongate: boolean
  contract: boolean
  forfeit: boolean
  /**
   * Active player's authoritative frog position + velocity for this tick.
   * Sent by the active player; non-active clients snap their copy of the frog to
   * this before running simulation so physics divergence never accumulates.
   * Omitted from non-active players' empty frames.
   */
  frogSnap?: { x: number; y: number; vx: number; vy: number }
}

export const EMPTY_INPUT: InputFrame = {
  left: false, right: false, jump: false, mouseDown: false,
  aimAngle: 0, elongate: false, contract: false, forfeit: false,
}

// ── Tongue ───────────────────────────────────────────────────────
export type TonguePhase =
  | { t: 'Idle' }
  | { t: 'Travelling'; tipPos: Vec2; direction: Vec2 }
  | { t: 'Attached'; anchorPos: Vec2; restLength: number; totalLength: number; wrapPoints: Vec2[] }

// ── Frog ─────────────────────────────────────────────────────────
export type PawnState =
  | { t: 'Idle' }
  | { t: 'Walk' }
  | { t: 'Jump' }
  | { t: 'ChargingJump'; ticksLeft: number }
  | { t: 'Flight'; hurt: boolean }
  | { t: 'Tongue'; phase: TonguePhase }
  | { t: 'Dead' }

export type WeaponType = 'bazooka' | 'grenade' | 'shotgun' | 'dynamite' | 'golfclub'

export type Frog = {
  id: string
  playerId: string
  hp: number
  state: PawnState
  weapon: WeaponType | null
  rapierBodyHandle: number
  color: number  // hex color
}

// ── Crate ────────────────────────────────────────────────────────
export type CrateState =
  | { t: 'Falling' }
  | { t: 'Landed' }
  | { t: 'Collected'; byPlayer: string }

export type Crate = {
  id: string
  state: CrateState
  rapierBodyHandle: number
}

// ── Projectile ───────────────────────────────────────────────────
export type ProjectileState =
  | { t: 'Flying'; fuseRemaining: number | null }
  | { t: 'Exploded'; tick: number }

export type Projectile = {
  id: string
  weapon: 'bazooka' | 'grenade'
  state: ProjectileState
  rapierBodyHandle: number
}

// ── Dynamite ─────────────────────────────────────────────────────
export type DynamiteState =
  | { t: 'Placed'; fuseRemaining: number }
  | { t: 'Exploded'; tick: number }

export type Dynamite = {
  id: string
  state: DynamiteState
  pos: Vec2  // static position, no Rapier body needed
}

// ── Turn ─────────────────────────────────────────────────────────
export type TurnPhase =
  | { t: 'Moving' }
  | { t: 'WeaponSelected'; weapon: WeaponType; chargeFrames: number }
  | { t: 'Fired'; resolveAtTick: number | null }

export type TurnState =
  | { t: 'WaitingForInputs' }
  | { t: 'PlayerTurn'; teamId: string; ticksRemaining: number; phase: TurnPhase }
  | { t: 'Retreat'; teamId: string; ticksRemaining: number }
  | { t: 'ResolvingPhysics'; teamId: string; ticksRemaining: number }
  | { t: 'GameOver'; winner: string }
  | { t: 'DeathQueue'; teamId: string; settleTicksRemaining: number; currentFrogId: string | null }

// ── Map ──────────────────────────────────────────────────────────
export type MapMeta = {
  name: string
  image: string
  sky?: string
  gravity?: number
  spawnRegions?: { x: number; y: number; w: number; h: number }[]
}

// ── Network ──────────────────────────────────────────────────────
export type FrogSyncData  = { id: string; hp: number; x: number; y: number; vx: number; vy: number }
export type CrateSyncData = { id: string; state: CrateState; x: number; y: number; vx: number; vy: number }

export type Msg =
  | { t: 'welcome'; hostId: string; yourId: string }
  | { t: 'ready'; peerId: string; name: string }
  | { t: 'start'; seed: number; map: string; playerOrder: string[]; frogsPerTeam: number }
  | { t: 'input'; tick: number; playerId: string; frame: InputFrame }
  | { t: 'restart'; seed: number }
  | { t: 'desync'; tick: number; hash: number }
  | { t: 'stateSync'; tick: number; frogs: FrogSyncData[]; crates: CrateSyncData[] }
  | { t: 'hashCheck'; tick: number; hash: number }
  | { t: 'peerJoined'; peerId: string }
  | { t: 'peerLeft'; peerId: string }
  | { t: 'hostChanged'; hostId: string }
  | { t: 'heartbeat' }
  | { t: 'playerDisconnected'; peerId: string; teamId: string }
  | { t: 'playerReconnected'; peerId: string; teamId: string }
  | { t: 'chooseTeam'; teams: string[] }
  | { t: 'claimTeam'; teamId: string }
  | { t: 'rejectedFull' }
  | { t: 'fullSync'; target?: string; tick: number; teamOrder: string[]; teams: TeamSyncData[]; frogs: FrogSyncData[]; crates: CrateSyncData[]; turnState: TurnState; prngState: number }

// ── Visual Events (render-layer only, not part of deterministic sim) ─
export type VisualEvent =
  | { t: 'explosion'; pos: Vec2; radius: number }
  | { t: 'shotgunBlast'; pos: Vec2; pellets: { endPos: Vec2 }[] }
  | { t: 'golfSwing'; pos: Vec2; angle: number; strength: number }
  | { t: 'damage'; pos: Vec2; amount: number }
  | { t: 'deathExplosion'; pos: Vec2; radius: number }
