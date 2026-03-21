# Teams, Weapon Persistence & Reconnection — Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add configurable multi-frog teams, team-shared weapon persistence, heartbeat-based disconnect detection, and player reconnection support.

**Architecture:** Introduce a `Team` entity that groups frogs and tracks shared state (weapon, frog rotation, connection status). The turn system rotates across teams in interleaved round-robin. The lockstep buffer maps connection IDs to team IDs. The PartyKit server tracks team assignments and handles reconnection flow.

**Tech Stack:** TypeScript, Rapier2D physics, PixiJS rendering, PartyKit WebSocket server, Vitest

**Spec:** `docs/superpowers/specs/2026-03-21-teams-weapons-reconnect-design.md`

---

## File Structure

### New files
- `src/core/team.ts` — Team type definition and pure helper functions
- `tests/core/team.test.ts` — Tests for team helpers

### Modified files (by task)
| File | What Changes |
|------|-------------|
| `src/core/types.ts` | TurnState: `playerId` → `teamId`. Add `frogsPerTeam` to start msg. New network msg types. |
| `src/core/world.ts` | Add `teams: Map<string, Team>`, rename `playerOrder` → `teamOrder`, accept `frogsPerTeam` |
| `src/systems/turns.ts` | Team-based turn rotation, frog round-robin, disconnect skip, weapon sync at turn start |
| `src/systems/weapons.ts` | Clear `team.weapon` on fire |
| `src/systems/collisions.ts` | Crate pickup stores weapon on team |
| `src/systems/damage.ts` | `ts.playerId` → `ts.teamId` for active frog damage check |
| `src/systems/movement.ts` | `ts.playerId` → `ts.teamId`, use team to find active frog |
| `src/entities/crate.ts` | `collectCrate` passes `teamId` to turn system, stores weapon on team |
| `src/entities/frog.ts` | Color assignment uses team index (all frogs in team share color) |
| `src/net/lockstep.ts` | `playerOrder` → `teamOrder`, reconnect support |
| `src/net/party.ts` | Heartbeat interval, disconnect/reconnect message handling, `frogsPerTeam` in start |
| `party/server.ts` | Team assignments, heartbeat tracking, disconnect detection, reconnect flow |
| `src/ui/lobby.ts` | Frogs-per-team selector (host only), reconnect team chooser |
| `src/main.ts` | Multi-frog spawning, team creation, system wiring updates |
| `src/render/hud-gfx.ts` | Team-aware player bars, active frog indicator |
| `src/systems/render.ts` | `ts.playerId` → `ts.teamId` for camera focus |
| `tests/systems/turns.test.ts` | Rewrite for team-based turn system |
| `tests/systems/collisions.test.ts` | Update for team-based active frog |
| `tests/systems/weapons.test.ts` | Update for team weapon consumption |
| `tests/net/lockstep.test.ts` | Update for team-based lockstep |

---

## Chunk 1: Core Types & Team Model

### Task 1: Create Team type and helper functions

**Files:**
- Create: `src/core/team.ts`
- Test: `tests/core/team.test.ts`

- [ ] **Step 1: Write failing tests for team helpers**

Create `tests/core/team.test.ts`:

```typescript
import { describe, it, expect } from 'vitest'
import {
  createTeam,
  activeFrogForTeam,
  teamForConnection,
  livingFrogCount,
  advanceTeamFrogIndex,
} from '../../src/core/team'
import type { Frog } from '../../src/core/types'

const stubFrog = (id: string, teamId: string, dead = false): Frog => ({
  id, playerId: teamId, hp: dead ? 0 : 100,
  state: dead ? { t: 'Dead' } : { t: 'Idle' },
  weapon: null, rapierBodyHandle: 0, color: 0,
})

describe('createTeam', () => {
  it('creates a team with correct defaults', () => {
    const team = createTeam('team-0', 'conn-abc', 'conn-abc', ['frog-0-0', 'frog-0-1'], 0xe74c3c)
    expect(team.id).toBe('team-0')
    expect(team.connectionId).toBe('conn-abc')
    expect(team.frogIds).toEqual(['frog-0-0', 'frog-0-1'])
    expect(team.nextFrogIndex).toBe(0)
    expect(team.weapon).toBeNull()
    expect(team.color).toBe(0xe74c3c)
    expect(team.connected).toBe(true)
    expect(team.lastHeartbeat).toBe(0)
  })
})

describe('activeFrogForTeam', () => {
  it('returns frog at nextFrogIndex', () => {
    const team = createTeam('team-0', 'conn', 'conn', ['f0', 'f1', 'f2'], 0)
    team.nextFrogIndex = 1
    const frogs = new Map([
      ['f0', stubFrog('f0', 'team-0')],
      ['f1', stubFrog('f1', 'team-0')],
      ['f2', stubFrog('f2', 'team-0')],
    ])
    expect(activeFrogForTeam(team, frogs)?.id).toBe('f1')
  })

  it('returns null when all frogs are dead', () => {
    const team = createTeam('team-0', 'conn', 'conn', ['f0', 'f1'], 0)
    const frogs = new Map([
      ['f0', stubFrog('f0', 'team-0', true)],
      ['f1', stubFrog('f1', 'team-0', true)],
    ])
    expect(activeFrogForTeam(team, frogs)).toBeNull()
  })

  it('skips dead frogs searching forward from nextFrogIndex', () => {
    const team = createTeam('team-0', 'conn', 'conn', ['f0', 'f1', 'f2'], 0)
    team.nextFrogIndex = 0
    const frogs = new Map([
      ['f0', stubFrog('f0', 'team-0', true)],
      ['f1', stubFrog('f1', 'team-0')],
      ['f2', stubFrog('f2', 'team-0')],
    ])
    expect(activeFrogForTeam(team, frogs)?.id).toBe('f1')
  })
})

describe('advanceTeamFrogIndex', () => {
  it('advances to next living frog', () => {
    const team = createTeam('team-0', 'conn', 'conn', ['f0', 'f1', 'f2'], 0)
    team.nextFrogIndex = 0
    const frogs = new Map([
      ['f0', stubFrog('f0', 'team-0')],
      ['f1', stubFrog('f1', 'team-0')],
      ['f2', stubFrog('f2', 'team-0')],
    ])
    advanceTeamFrogIndex(team, frogs)
    expect(team.nextFrogIndex).toBe(1)
  })

  it('skips dead frogs', () => {
    const team = createTeam('team-0', 'conn', 'conn', ['f0', 'f1', 'f2'], 0)
    team.nextFrogIndex = 0
    const frogs = new Map([
      ['f0', stubFrog('f0', 'team-0')],
      ['f1', stubFrog('f1', 'team-0', true)],
      ['f2', stubFrog('f2', 'team-0')],
    ])
    advanceTeamFrogIndex(team, frogs)
    expect(team.nextFrogIndex).toBe(2)
  })

  it('wraps around to beginning', () => {
    const team = createTeam('team-0', 'conn', 'conn', ['f0', 'f1', 'f2'], 0)
    team.nextFrogIndex = 2
    const frogs = new Map([
      ['f0', stubFrog('f0', 'team-0')],
      ['f1', stubFrog('f1', 'team-0')],
      ['f2', stubFrog('f2', 'team-0')],
    ])
    advanceTeamFrogIndex(team, frogs)
    expect(team.nextFrogIndex).toBe(0)
  })
})

describe('teamForConnection', () => {
  it('finds team by connectionId', () => {
    const teams = new Map([
      ['team-0', createTeam('team-0', 'conn-a', 'conn-a', [], 0)],
      ['team-1', createTeam('team-1', 'conn-b', 'conn-b', [], 0)],
    ])
    expect(teamForConnection(teams, 'conn-b')?.id).toBe('team-1')
  })

  it('returns null for unknown connection', () => {
    const teams = new Map([
      ['team-0', createTeam('team-0', 'conn-a', 'conn-a', [], 0)],
    ])
    expect(teamForConnection(teams, 'conn-z')).toBeNull()
  })
})

describe('livingFrogCount', () => {
  it('counts non-dead frogs', () => {
    const team = createTeam('team-0', 'conn', 'conn', ['f0', 'f1', 'f2'], 0)
    const frogs = new Map([
      ['f0', stubFrog('f0', 'team-0')],
      ['f1', stubFrog('f1', 'team-0', true)],
      ['f2', stubFrog('f2', 'team-0')],
    ])
    expect(livingFrogCount(team, frogs)).toBe(2)
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/core/team.test.ts`
Expected: FAIL — module `../../src/core/team` does not exist

- [ ] **Step 3: Implement team.ts**

Create `src/core/team.ts`:

```typescript
import type { Frog, WeaponType } from './types'

export type TeamSyncData = {
  id: string
  playerId: string
  connectionId: string | null
  frogIds: string[]
  nextFrogIndex: number
  weapon: WeaponType | null
  color: number
  connected: boolean
}

export type Team = {
  id: string
  playerId: string  // original player ID (team owner) — preserved across reconnections
  connectionId: string | null
  frogIds: string[]
  nextFrogIndex: number
  weapon: WeaponType | null
  color: number
  connected: boolean
  lastHeartbeat: number
}

export function createTeam(
  id: string,
  playerId: string,
  connectionId: string | null,
  frogIds: string[],
  color: number,
): Team {
  return {
    id,
    playerId,
    connectionId,
    frogIds,
    nextFrogIndex: 0,
    weapon: null,
    color,
    connected: true,
    lastHeartbeat: 0,
  }
}

/** Returns the frog at team.nextFrogIndex, skipping dead frogs. Null if all dead. */
export function activeFrogForTeam(team: Team, frogs: Map<string, Frog>): Frog | null {
  const count = team.frogIds.length
  for (let i = 0; i < count; i++) {
    const idx = (team.nextFrogIndex + i) % count
    const frog = frogs.get(team.frogIds[idx])
    if (frog && frog.state.t !== 'Dead') return frog
  }
  return null
}

/** Advance nextFrogIndex to the next living frog (for next turn). */
export function advanceTeamFrogIndex(team: Team, frogs: Map<string, Frog>): void {
  const count = team.frogIds.length
  for (let i = 1; i <= count; i++) {
    const idx = (team.nextFrogIndex + i) % count
    const frog = frogs.get(team.frogIds[idx])
    if (frog && frog.state.t !== 'Dead') {
      team.nextFrogIndex = idx
      return
    }
  }
}

export function teamForConnection(teams: Map<string, Team>, connectionId: string): Team | null {
  for (const team of teams.values()) {
    if (team.connectionId === connectionId) return team
  }
  return null
}

export function livingFrogCount(team: Team, frogs: Map<string, Frog>): number {
  let count = 0
  for (const frogId of team.frogIds) {
    const frog = frogs.get(frogId)
    if (frog && frog.state.t !== 'Dead') count++
  }
  return count
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/core/team.test.ts`
Expected: All 10 tests PASS

- [ ] **Step 5: Commit**

```
git add src/core/team.ts tests/core/team.test.ts
git commit -m "feat: add Team type and helper functions"
```

---

### Task 1b: Add PRNG state getter/setter for reconnection

**Files:**
- Modify: `src/core/prng.ts`

- [ ] **Step 1: Update makePrng to return an object with state access**

Replace `src/core/prng.ts` with:

```typescript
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
```

This is backward-compatible — `Prng` is callable as `() => number` but also has `.getState()` and `.setState()`.

- [ ] **Step 2: Run tests to confirm nothing breaks**

Run: `npx vitest run`
Expected: All tests pass (existing code calls `prng()` which still works)

- [ ] **Step 3: Commit**

```
git add src/core/prng.ts
git commit -m "feat: add getState/setState to PRNG for reconnection sync"
```

---

### Task 2: Update TurnState types (playerId → teamId)

**Files:**
- Modify: `src/core/types.ts:92-131`

- [ ] **Step 1: Update TurnState variants**

In `src/core/types.ts`, replace the TurnState type (lines 98-104) with:

```typescript
export type TurnState =
  | { t: 'WaitingForInputs' }
  | { t: 'PlayerTurn'; teamId: string; ticksRemaining: number; phase: TurnPhase }
  | { t: 'Retreat'; teamId: string; ticksRemaining: number }
  | { t: 'ResolvingPhysics'; teamId: string; ticksRemaining: number }
  | { t: 'GameOver'; winner: string }
  | { t: 'DeathQueue'; teamId: string; settleTicksRemaining: number; currentFrogId: string | null }
```

- [ ] **Step 2: Update Msg union for new messages**

In `src/core/types.ts`, replace the Msg type (lines 119-131) with (also add `import type { TeamSyncData } from './team'` at top of types.ts, or define `TeamSyncData` inline — team.ts exports it):

```typescript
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
```

- [ ] **Step 3: Verify project compiles (expect type errors in downstream files — this is expected)**

Run: `npx tsc --noEmit 2>&1 | Select-Object -First 5`
Expected: Type errors in turns.ts, weapons.ts, etc. (they still reference `.playerId` on TurnState) — this is expected and will be fixed in subsequent tasks.

- [ ] **Step 4: Commit**

```
git add src/core/types.ts
git commit -m "feat: update TurnState to use teamId, add new network message types"
```

---

### Task 3: Update World type

**Files:**
- Modify: `src/core/world.ts`

- [ ] **Step 1: Add teams and teamOrder to World**

Replace the entire `src/core/world.ts` with:

```typescript
import RAPIER from '@dimforge/rapier2d-compat'
import type { Frog, Crate, Projectile, Dynamite, TurnState, VisualEvent } from './types'
import type { Team } from './team'

export type World = {
  frogs: Map<string, Frog>
  crates: Map<string, Crate>
  projectiles: Map<string, Projectile>
  dynamites: Map<string, Dynamite>
  teams: Map<string, Team>
  rapier: RAPIER.World
  eventQueue: RAPIER.EventQueue
  teamOrder: string[]
  prng: () => number
  tick: number
  turnState: TurnState
  mapW: number
  mapH: number
  lastWeaponFiredTick: number
  visualEvents: VisualEvent[]
  deathQueue: string[]
  activeFrogDamaged: boolean
}

export async function initRapier(): Promise<void> {
  await RAPIER.init()
}

export function createWorld(gravity: number, teamOrder: string[], prng: () => number, mapW = 0, mapH = 0): World {
  const rapier = new RAPIER.World({ x: 0, y: gravity })
  rapier.timestep = 1 / 120
  const eventQueue = new RAPIER.EventQueue(true)
  return {
    frogs: new Map(),
    crates: new Map(),
    projectiles: new Map(),
    dynamites: new Map(),
    teams: new Map(),
    rapier,
    eventQueue,
    teamOrder,
    prng,
    tick: 0,
    turnState: { t: 'WaitingForInputs' },
    mapW,
    mapH,
    lastWeaponFiredTick: -9999,
    visualEvents: [],
    deathQueue: [],
    activeFrogDamaged: false,
  }
}
```

- [ ] **Step 2: Commit**

```
git add src/core/world.ts
git commit -m "feat: add teams map and teamOrder to World, remove playerOrder"
```

---

### Task 4: Rewrite turn system for teams

**Files:**
- Modify: `src/systems/turns.ts`
- Modify: `tests/systems/turns.test.ts`

- [ ] **Step 1: Rewrite turns.test.ts for team-based logic**

Replace `tests/systems/turns.test.ts` with:

```typescript
import { describe, it, expect } from 'vitest'
import {
  startTeamTurn, tickTurns, applyForfeit, runTurnSystem,
} from '../../src/systems/turns'
import type { TurnState, Frog } from '../../src/core/types'
import type { Team } from '../../src/core/team'
import { createTeam } from '../../src/core/team'
import { TURN_TICKS, RETREAT_TICKS, MAX_RESOLVE_TICKS } from '../../src/core/loop'

const stubFrog = (id: string, teamId: string, dead = false): Frog => ({
  id, playerId: teamId, hp: dead ? 0 : 100,
  state: dead ? { t: 'Dead' } : { t: 'Idle' },
  weapon: null, rapierBodyHandle: 0, color: 0,
})

function makeTeamsAndFrogs(teamCount: number, frogsPerTeam: number) {
  const frogs = new Map<string, Frog>()
  const teams = new Map<string, Team>()
  const teamOrder: string[] = []
  for (let t = 0; t < teamCount; t++) {
    const teamId = `team-${t}`
    const frogIds: string[] = []
    for (let f = 0; f < frogsPerTeam; f++) {
      const frogId = `frog-${t}-${f}`
      frogIds.push(frogId)
      frogs.set(frogId, stubFrog(frogId, teamId))
    }
    teams.set(teamId, createTeam(teamId, `conn-${t}`, `conn-${t}`, frogIds, 0))
    teamOrder.push(teamId)
  }
  return { frogs, teams, teamOrder }
}

describe('startTeamTurn', () => {
  it('sets PlayerTurn with correct teamId and timer', () => {
    const state = startTeamTurn('team-0')
    expect(state).toMatchObject({ t: 'PlayerTurn', teamId: 'team-0', ticksRemaining: TURN_TICKS, phase: { t: 'Moving' } })
  })
})

describe('tickTurns', () => {
  it('decrements ticksRemaining each tick', () => {
    const { frogs, teams, teamOrder } = makeTeamsAndFrogs(2, 1)
    let ts: TurnState = { t: 'PlayerTurn', teamId: 'team-0', ticksRemaining: 10, phase: { t: 'Moving' } }
    ts = tickTurns(ts, teamOrder, frogs, teams)
    expect((ts as any).ticksRemaining).toBe(9)
  })

  it('transitions PlayerTurn to Retreat when timer hits 0', () => {
    const { frogs, teams, teamOrder } = makeTeamsAndFrogs(2, 1)
    let ts: TurnState = { t: 'PlayerTurn', teamId: 'team-0', ticksRemaining: 1, phase: { t: 'Moving' } }
    ts = tickTurns(ts, teamOrder, frogs, teams)
    expect(ts.t).toBe('Retreat')
    expect((ts as any).teamId).toBe('team-0')
  })

  it('transitions Retreat to ResolvingPhysics when timer hits 0', () => {
    const { frogs, teams, teamOrder } = makeTeamsAndFrogs(2, 1)
    let ts: TurnState = { t: 'Retreat', teamId: 'team-0', ticksRemaining: 1 }
    ts = tickTurns(ts, teamOrder, frogs, teams)
    expect(ts.t).toBe('ResolvingPhysics')
    expect((ts as any).teamId).toBe('team-0')
  })

  it('advances to next team after ResolvingPhysics', () => {
    const { frogs, teams, teamOrder } = makeTeamsAndFrogs(2, 1)
    let ts: TurnState = { t: 'ResolvingPhysics', teamId: 'team-0', ticksRemaining: 1 }
    ts = tickTurns(ts, teamOrder, frogs, teams)
    expect(ts.t).toBe('PlayerTurn')
    expect((ts as any).teamId).toBe('team-1')
  })

  it('skips teams with all frogs dead', () => {
    const { frogs, teams, teamOrder } = makeTeamsAndFrogs(3, 1)
    frogs.get('frog-1-0')!.state = { t: 'Dead' }
    let ts: TurnState = { t: 'ResolvingPhysics', teamId: 'team-0', ticksRemaining: 1 }
    ts = tickTurns(ts, teamOrder, frogs, teams)
    expect((ts as any).teamId).toBe('team-2')
  })

  it('skips disconnected teams', () => {
    const { frogs, teams, teamOrder } = makeTeamsAndFrogs(3, 1)
    teams.get('team-1')!.connected = false
    let ts: TurnState = { t: 'ResolvingPhysics', teamId: 'team-0', ticksRemaining: 1 }
    ts = tickTurns(ts, teamOrder, frogs, teams)
    expect((ts as any).teamId).toBe('team-2')
  })

  it('triggers GameOver when only one team has living frogs', () => {
    const { frogs, teams, teamOrder } = makeTeamsAndFrogs(2, 2)
    frogs.get('frog-1-0')!.state = { t: 'Dead' }
    frogs.get('frog-1-1')!.state = { t: 'Dead' }
    let ts: TurnState = { t: 'ResolvingPhysics', teamId: 'team-0', ticksRemaining: 1 }
    ts = tickTurns(ts, teamOrder, frogs, teams)
    expect(ts).toMatchObject({ t: 'GameOver', winner: 'team-0' })
  })

  it('wraps around to first team after last', () => {
    const { frogs, teams, teamOrder } = makeTeamsAndFrogs(3, 1)
    let ts: TurnState = { t: 'ResolvingPhysics', teamId: 'team-2', ticksRemaining: 1 }
    ts = tickTurns(ts, teamOrder, frogs, teams)
    expect(ts.t).toBe('PlayerTurn')
    expect((ts as any).teamId).toBe('team-0')
  })

  it('advances frog round-robin within a team after turn', () => {
    const { frogs, teams, teamOrder } = makeTeamsAndFrogs(2, 3)
    const team0 = teams.get('team-0')!
    expect(team0.nextFrogIndex).toBe(0)
    let ts: TurnState = { t: 'ResolvingPhysics', teamId: 'team-0', ticksRemaining: 1 }
    ts = tickTurns(ts, teamOrder, frogs, teams)
    // team-0's turn ended, nextFrogIndex should advance
    expect(team0.nextFrogIndex).toBe(1)
  })
})

describe('applyForfeit', () => {
  it('marks active frog as Dead', () => {
    const { frogs, teams } = makeTeamsAndFrogs(2, 2)
    applyForfeit('team-0', frogs, teams)
    // Should kill the frog at nextFrogIndex (0)
    expect(frogs.get('frog-0-0')!.state.t).toBe('Dead')
  })
})

const stubWorld = (teamCount: number, frogsPerTeam: number, turnState: TurnState): any => {
  const { frogs, teams, teamOrder } = makeTeamsAndFrogs(teamCount, frogsPerTeam)
  return {
    frogs, teams, teamOrder, turnState,
    activeFrogDamaged: false,
    deathQueue: [],
    visualEvents: [],
    tick: 0,
  }
}

describe('turn interruption on damage', () => {
  it('skips to ResolvingPhysics when activeFrogDamaged is true during PlayerTurn', () => {
    const world = stubWorld(2, 1, {
      t: 'PlayerTurn', teamId: 'team-0', ticksRemaining: 100, phase: { t: 'Moving' },
    })
    world.activeFrogDamaged = true
    runTurnSystem(world, new Map())
    expect(world.turnState.t).toBe('ResolvingPhysics')
    expect((world.turnState as any).teamId).toBe('team-0')
    expect((world.turnState as any).ticksRemaining).toBe(MAX_RESOLVE_TICKS)
    expect(world.activeFrogDamaged).toBe(false)
  })

  it('skips to ResolvingPhysics when activeFrogDamaged is true during Retreat', () => {
    const world = stubWorld(2, 1, {
      t: 'Retreat', teamId: 'team-0', ticksRemaining: 100,
    })
    world.activeFrogDamaged = true
    runTurnSystem(world, new Map())
    expect(world.turnState.t).toBe('ResolvingPhysics')
    expect(world.activeFrogDamaged).toBe(false)
  })
})

describe('disconnected team skip', () => {
  it('immediately advances past a disconnected team PlayerTurn', () => {
    const world = stubWorld(3, 1, {
      t: 'PlayerTurn', teamId: 'team-1', ticksRemaining: 100, phase: { t: 'Moving' },
    })
    world.teams.get('team-1')!.connected = false
    runTurnSystem(world, new Map())
    // Should have advanced to team-2 (skipping disconnected team-1)
    expect(world.turnState.t).toBe('PlayerTurn')
    expect((world.turnState as any).teamId).toBe('team-2')
  })
})

describe('DeathQueue', () => {
  it('transitions from ResolvingPhysics to DeathQueue when deathQueue is non-empty', () => {
    const world = stubWorld(2, 1, {
      t: 'ResolvingPhysics', teamId: 'team-0', ticksRemaining: 1,
    })
    world.deathQueue = ['frog-1-0']
    runTurnSystem(world, new Map())
    expect(world.turnState.t).toBe('DeathQueue')
    expect((world.turnState as any).teamId).toBe('team-0')
  })

  it('advances to next team turn when ResolvingPhysics ends and deathQueue is empty', () => {
    const world = stubWorld(2, 1, {
      t: 'ResolvingPhysics', teamId: 'team-0', ticksRemaining: 1,
    })
    runTurnSystem(world, new Map())
    expect(world.turnState.t).toBe('PlayerTurn')
    expect((world.turnState as any).teamId).toBe('team-1')
  })

  it('counts down settleTicksRemaining when processing a death', () => {
    const world = stubWorld(2, 1, {
      t: 'DeathQueue', teamId: 'team-0', settleTicksRemaining: 50, currentFrogId: 'frog-1-0',
    })
    runTurnSystem(world, new Map())
    expect(world.turnState.t).toBe('DeathQueue')
    expect((world.turnState as any).settleTicksRemaining).toBe(49)
  })
})

describe('weapon sync at turn start', () => {
  it('equips team weapon on active frog at turn start', () => {
    const { frogs, teams, teamOrder } = makeTeamsAndFrogs(2, 2)
    teams.get('team-1')!.weapon = 'bazooka'
    let ts: TurnState = { t: 'ResolvingPhysics', teamId: 'team-0', ticksRemaining: 1 }
    ts = tickTurns(ts, teamOrder, frogs, teams)
    // Now it's team-1's turn
    expect((ts as any).teamId).toBe('team-1')
    expect(frogs.get('frog-1-0')!.weapon).toBe('bazooka')
    expect((ts as any).phase).toMatchObject({ t: 'WeaponSelected', weapon: 'bazooka', chargeFrames: 0 })
  })

  it('starts in Moving phase when team has no weapon', () => {
    const { frogs, teams, teamOrder } = makeTeamsAndFrogs(2, 1)
    let ts: TurnState = { t: 'ResolvingPhysics', teamId: 'team-0', ticksRemaining: 1 }
    ts = tickTurns(ts, teamOrder, frogs, teams)
    expect((ts as any).teamId).toBe('team-1')
    expect((ts as any).phase).toMatchObject({ t: 'Moving' })
  })
})

void RETREAT_TICKS // suppress unused-import warning; used as documentation of constant availability
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx vitest run tests/systems/turns.test.ts`
Expected: FAIL — `startTeamTurn` not exported, signatures changed

- [ ] **Step 3: Rewrite turns.ts for team-based logic**

Replace `src/systems/turns.ts` with:

```typescript
import type { TurnState, Frog, WeaponType, InputFrame } from '../core/types'
import type { World } from '../core/world'
import type { Team } from '../core/team'
import { activeFrogForTeam, advanceTeamFrogIndex, livingFrogCount } from '../core/team'
import { TURN_TICKS, RETREAT_TICKS, MAX_RESOLVE_TICKS } from '../core/loop'
import { releaseTongue } from './tongue'
import { explodeAt } from './damage'

const DEATH_SETTLE_TICKS = 120
const DEATH_EXPLOSION_RADIUS = 80
const DEATH_EXPLOSION_DAMAGE = 35

export function startTeamTurn(teamId: string): TurnState {
  return { t: 'PlayerTurn', teamId, ticksRemaining: TURN_TICKS, phase: { t: 'Moving' } }
}

/** Start a team's turn, equipping team weapon if present. */
function beginTeamTurn(teamId: string, teams: Map<string, Team>, frogs: Map<string, Frog>): TurnState {
  const team = teams.get(teamId)
  if (!team) return startTeamTurn(teamId)

  const activeFrog = activeFrogForTeam(team, frogs)
  if (!activeFrog) return startTeamTurn(teamId)

  if (team.weapon) {
    activeFrog.weapon = team.weapon
    return {
      t: 'PlayerTurn', teamId, ticksRemaining: TURN_TICKS,
      phase: { t: 'WeaponSelected', weapon: team.weapon, chargeFrames: 0 },
    }
  }

  activeFrog.weapon = null
  return startTeamTurn(teamId)
}

export function tickTurns(
  ts: TurnState,
  teamOrder: string[],
  frogs: Map<string, Frog>,
  teams: Map<string, Team>,
): TurnState {
  if (ts.t === 'WaitingForInputs' || ts.t === 'GameOver') return ts

  if (ts.t === 'PlayerTurn') {
    const next = { ...ts, ticksRemaining: ts.ticksRemaining - 1 }
    if (next.ticksRemaining <= 0) {
      return { t: 'Retreat', teamId: ts.teamId, ticksRemaining: RETREAT_TICKS }
    }
    return next
  }

  if (ts.t === 'Retreat') {
    const next = { ...ts, ticksRemaining: ts.ticksRemaining - 1 }
    if (next.ticksRemaining <= 0) return { t: 'ResolvingPhysics', teamId: ts.teamId, ticksRemaining: MAX_RESOLVE_TICKS }
    return next
  }

  if (ts.t === 'ResolvingPhysics') {
    const next = { ...ts, ticksRemaining: ts.ticksRemaining - 1 }
    if (next.ticksRemaining > 0) return next
    // Advance frog round-robin for the team whose turn just ended
    const currentTeam = teams.get(ts.teamId)
    if (currentTeam) advanceTeamFrogIndex(currentTeam, frogs)
    return advanceTurn(teamOrder, frogs, teams, ts.teamId)
  }

  return ts
}

export function advanceTurn(
  teamOrder: string[],
  frogs: Map<string, Frog>,
  teams: Map<string, Team>,
  currentTeamId: string,
): TurnState {
  // Count teams with living frogs
  const livingTeams = teamOrder.filter(tid => {
    const team = teams.get(tid)
    return team && livingFrogCount(team, frogs) > 0
  })
  if (livingTeams.length <= 1) {
    return { t: 'GameOver', winner: livingTeams[0] ?? 'nobody' }
  }

  // Find next connected team with living frogs
  const idx = teamOrder.indexOf(currentTeamId)
  for (let i = 1; i <= teamOrder.length; i++) {
    const candidateId = teamOrder[(idx + i) % teamOrder.length]
    const team = teams.get(candidateId)
    if (!team) continue
    if (livingFrogCount(team, frogs) === 0) continue
    if (!team.connected) continue
    return beginTeamTurn(candidateId, teams, frogs)
  }

  // All other living teams are disconnected — still give them a turn.
  // runTurnSystem will immediately skip disconnected teams.
  for (let i = 1; i <= teamOrder.length; i++) {
    const candidateId = teamOrder[(idx + i) % teamOrder.length]
    const team = teams.get(candidateId)
    if (!team) continue
    if (livingFrogCount(team, frogs) === 0) continue
    // Note: this team may be disconnected, but runTurnSystem handles skipping
    return beginTeamTurn(candidateId, teams, frogs)
  }

  return { t: 'GameOver', winner: livingTeams[0] ?? 'nobody' }
}

export function applyForfeit(teamId: string, frogs: Map<string, Frog>, teams: Map<string, Team>): void {
  const team = teams.get(teamId)
  if (!team) return
  const frog = activeFrogForTeam(team, frogs)
  if (frog) frog.state = { t: 'Dead' }
}

export function applyTurnInputs(world: World, inputs: Map<string, InputFrame>): void {
  const ts = world.turnState
  if (ts.t !== 'PlayerTurn') return

  const team = world.teams.get(ts.teamId)
  if (!team) return
  const input = inputs.get(team.connectionId ?? '')
  if (!input) return

  if (input.forfeit) {
    applyForfeit(ts.teamId, world.frogs, world.teams)
    return
  }

  const phase = ts.phase
  if (phase.t === 'WeaponSelected') {
    if (input.jump) {
      phase.chargeFrames = Math.min(phase.chargeFrames + 1, 120)
    }
  }
}

export function onCrateCollected(world: World, teamId: string, weapon: WeaponType): void {
  const ts = world.turnState
  if (ts.t !== 'PlayerTurn') return
  if (ts.teamId !== teamId) return
  if (ts.phase.t !== 'Moving' && ts.phase.t !== 'WeaponSelected') return

  const team = world.teams.get(teamId)
  if (!team) return

  // Store on team
  team.weapon = weapon

  ts.phase = { t: 'WeaponSelected', weapon, chargeFrames: 0 }
  const frog = activeFrogForTeam(team, world.frogs)
  if (frog) frog.weapon = weapon
}

export function onWeaponFired(world: World, resolveAtTick: number | null): void {
  const ts = world.turnState
  if (ts.t !== 'PlayerTurn' || ts.phase.t !== 'WeaponSelected') return

  // Consume weapon from team
  const team = world.teams.get(ts.teamId)
  if (team) team.weapon = null

  ts.phase = { t: 'Fired', resolveAtTick }
}

export function onProjectileResolved(world: World): void {
  const ts = world.turnState
  if (ts.t !== 'PlayerTurn' || ts.phase.t !== 'Fired') return
  ts.phase.resolveAtTick = world.tick
}

export function checkFiredResolution(world: World): void {
  const ts = world.turnState
  if (ts.t !== 'PlayerTurn' || ts.phase.t !== 'Fired') return
  const resolveAt = ts.phase.resolveAtTick
  if (resolveAt !== null && world.tick >= resolveAt) {
    world.turnState = { t: 'Retreat', teamId: ts.teamId, ticksRemaining: RETREAT_TICKS }
  }
}

export function runTurnSystem(world: World, inputs: Map<string, InputFrame>): void {
  // Skip disconnected team's turn immediately (per spec: no timer, no input wait)
  const ts0 = world.turnState
  if (ts0.t === 'PlayerTurn') {
    const team = world.teams.get(ts0.teamId)
    if (team && !team.connected) {
      world.turnState = advanceTurn(world.teamOrder, world.frogs, world.teams, ts0.teamId)
      return
    }
  }

  // Turn interruption: active frog took damage → skip to ResolvingPhysics
  if (world.activeFrogDamaged) {
    world.activeFrogDamaged = false
    const ts = world.turnState
    if (ts.t === 'PlayerTurn' || ts.t === 'Retreat') {
      const team = world.teams.get(ts.teamId)
      if (team) {
        const frog = activeFrogForTeam(team, world.frogs)
        if (frog) releaseTongue(frog, world)
      }
      world.turnState = { t: 'ResolvingPhysics', teamId: ts.teamId, ticksRemaining: MAX_RESOLVE_TICKS }
      return
    }
  }

  // DeathQueue processing
  if (world.turnState.t === 'DeathQueue') {
    tickDeathQueue(world)
    return
  }

  applyTurnInputs(world, inputs)
  checkFiredResolution(world)

  const wasRetreat = world.turnState.t === 'Retreat'
  const prevState = world.turnState
  world.turnState = tickTurns(world.turnState, world.teamOrder, world.frogs, world.teams)

  // If retreat just ended, force-release any frog still swinging
  if (wasRetreat && world.turnState.t !== 'Retreat') {
    for (const frog of world.frogs.values()) releaseTongue(frog, world)
  }

  // Intercept: if ResolvingPhysics just ended, check death queue before advancing
  if (prevState.t === 'ResolvingPhysics' && world.turnState.t !== 'ResolvingPhysics') {
    if (world.deathQueue.length > 0) {
      world.turnState = {
        t: 'DeathQueue',
        teamId: prevState.teamId,
        settleTicksRemaining: 0,
        currentFrogId: null,
      }
    }
  }
}

function tickDeathQueue(world: World): void {
  const ts = world.turnState
  if (ts.t !== 'DeathQueue') return

  if (ts.currentFrogId === null) {
    const frogId = world.deathQueue.shift()
    if (!frogId) {
      world.turnState = advanceTurn(world.teamOrder, world.frogs, world.teams, ts.teamId)
      return
    }

    const frog = world.frogs.get(frogId)
    if (frog) {
      const body = world.rapier.getRigidBody(frog.rapierBodyHandle)
      const pos = body.translation()
      const explodePos = { x: pos.x, y: pos.y }
      world.rapier.removeRigidBody(body)
      world.frogs.delete(frogId)
      explodeAt(explodePos, DEATH_EXPLOSION_RADIUS, DEATH_EXPLOSION_DAMAGE, world)
      world.visualEvents.push({ t: 'deathExplosion', pos: explodePos, radius: DEATH_EXPLOSION_RADIUS })
    }

    world.turnState = {
      t: 'DeathQueue',
      teamId: ts.teamId,
      settleTicksRemaining: DEATH_SETTLE_TICKS,
      currentFrogId: frogId ?? null,
    }
    return
  }

  ts.settleTicksRemaining--
  if (ts.settleTicksRemaining > 0) return

  ts.currentFrogId = null

  const nextFrogId = world.deathQueue.shift()
  if (!nextFrogId) {
    world.turnState = advanceTurn(world.teamOrder, world.frogs, world.teams, ts.teamId)
    return
  }

  const nextFrog = world.frogs.get(nextFrogId)
  if (nextFrog) {
    const body = world.rapier.getRigidBody(nextFrog.rapierBodyHandle)
    const pos = body.translation()
    const explodePos = { x: pos.x, y: pos.y }
    world.rapier.removeRigidBody(body)
    world.frogs.delete(nextFrogId)
    explodeAt(explodePos, DEATH_EXPLOSION_RADIUS, DEATH_EXPLOSION_DAMAGE, world)
    world.visualEvents.push({ t: 'deathExplosion', pos: explodePos, radius: DEATH_EXPLOSION_RADIUS })
  }

  world.turnState = {
    t: 'DeathQueue',
    teamId: ts.teamId,
    settleTicksRemaining: DEATH_SETTLE_TICKS,
    currentFrogId: nextFrogId,
  }
}
```

- [ ] **Step 4: Run turn tests**

Run: `npx vitest run tests/systems/turns.test.ts`
Expected: All tests PASS

- [ ] **Step 5: Commit**

```
git add src/systems/turns.ts tests/systems/turns.test.ts
git commit -m "feat: rewrite turn system for team-based round-robin"
```

---

## Chunk 2: Weapons, Crates, Collisions, Damage, Movement, Lockstep

### Task 5: Update weapons system for team weapon consumption

**Files:**
- Modify: `src/systems/weapons.ts:35-55`

- [ ] **Step 1: Update runWeaponsSystem to find active frog via team**

In `src/systems/weapons.ts`, add the import at the top (after existing imports):

```typescript
import { activeFrogForTeam } from '../core/team'
```

Replace lines 35-46 (the start of `runWeaponsSystem`) with:

```typescript
export function runWeaponsSystem(world: World, inputs: Map<string, InputFrame>): void {
  const ts = world.turnState
  if (ts.t !== 'PlayerTurn') {
    tickFusesInWorld(world)
    return
  }

  const team = world.teams.get(ts.teamId)
  if (!team) { tickFusesInWorld(world); return }
  const activeFrog = activeFrogForTeam(team, world.frogs)
  if (!activeFrog || activeFrog.state.t === 'Dead') { tickFusesInWorld(world); return }

  const input = inputs.get(team.connectionId ?? '')
  if (!input) { tickFusesInWorld(world); return }
```

- [ ] **Step 2: Verify weapon consumption path**

Note: `team.weapon = null` on fire is handled in `turns.ts` → `onWeaponFired()` (Task 4, line ~816). When `weapons.ts` calls `onWeaponFired(world, ...)` the team weapon is consumed there. No additional consumption logic needed in `weapons.ts`.

- [ ] **Step 3: Verify existing weapons tests still pass**

Run: `npx vitest run tests/systems/weapons.test.ts`
Expected: PASS (tickFuses and explodeAt tests don't use the changed code)

- [ ] **Step 4: Commit**

```
git add src/systems/weapons.ts
git commit -m "feat: update weapons system to use team-based active frog"
```

---

### Task 6: Update crate collection for team weapon storage — [SKIP]

**Files:**
- Modify: `src/entities/crate.ts`

**No changes needed.** The existing `collectCrate` function takes `playerId` from `frog.playerId`, which now stores the team ID. The `onCrateCollected` call in `collisions.ts` passes `frog.playerId` which is already the team ID. The crate code is compatible as-is.

---

### Task 7: Update collision system for team-based active frog

**Files:**
- Modify: `src/systems/collisions.ts:73-77`

- [ ] **Step 1: Update handleCollisions to find active frog via team**

In `src/systems/collisions.ts`, add import at top:

```typescript
import { activeFrogForTeam } from '../core/team'
```

Replace lines 73-77 (the active frog lookup in `handleCollisions`) with:

```typescript
export function handleCollisions(world: World): void {
  const ts = world.turnState
  let activeFrogId: string | null = null
  if (ts.t === 'PlayerTurn' || ts.t === 'Retreat') {
    const team = world.teams.get(ts.teamId)
    if (team) {
      const frog = activeFrogForTeam(team, world.frogs)
      activeFrogId = frog?.id ?? null
    }
  }
```

- [ ] **Step 2: Run collision tests**

Run: `npx vitest run tests/systems/collisions.test.ts`
Expected: PASS (pure `processCollisionEvents` tests don't use `handleCollisions`)

- [ ] **Step 3: Commit**

```
git add src/systems/collisions.ts
git commit -m "feat: update collision system to use team-based active frog lookup"
```

---

### Task 8: Update damage system

**Files:**
- Modify: `src/systems/damage.ts:29-31`

- [ ] **Step 1: Update active frog damage check**

In `src/systems/damage.ts`, replace lines 29-31 (the active frog damage check) with:

```typescript
    // Check if this is the active turn team's frog taking damage
    const ts = world.turnState
    if ((ts.t === 'PlayerTurn' || ts.t === 'Retreat') && frog.playerId === ts.teamId) {
      world.activeFrogDamaged = true
    }
```

- [ ] **Step 2: Also update the golf club check in weapons.ts**

In `src/systems/weapons.ts`, find the similar check (lines 119-122) inside the `golfclub` case and update it:

```typescript
          const ts = world.turnState
          if ((ts.t === 'PlayerTurn' || ts.t === 'Retreat') && other.playerId === ts.teamId) {
            world.activeFrogDamaged = true
          }
```

- [ ] **Step 3: Run weapons and damage tests**

Run: `npx vitest run tests/systems/weapons.test.ts`
Expected: PASS

- [ ] **Step 4: Commit**

```
git add src/systems/damage.ts src/systems/weapons.ts
git commit -m "feat: update damage checks to use teamId"
```

---

### Task 9: Update movement system

**Files:**
- Modify: `src/systems/movement.ts:11-20`

- [ ] **Step 1: Update active frog lookup**

In `src/systems/movement.ts`, add import at line 3:

```typescript
import { activeFrogForTeam } from '../core/team'
```

Replace line 20 (`const activeFrog = [...world.frogs.values()].find(f => f.playerId === ts.playerId)`) with:

```typescript
  const team = world.teams.get(ts.teamId)
  if (!team) return
  const activeFrog = activeFrogForTeam(team, world.frogs)
```

Replace line 26 (`const input = inputs.get(ts.playerId)`) with:

```typescript
  const input = inputs.get(team.connectionId ?? '')
```

These are the only two `ts.playerId` references in this file.

- [ ] **Step 2: Run full test suite to confirm no regressions**

Run: `npx vitest run`
Expected: All tests pass

- [ ] **Step 3: Commit**

```
git add src/systems/movement.ts
git commit -m "feat: update movement system to use team-based active frog"
```

---

### Task 10: Update lockstep buffer

**Files:**
- Modify: `src/net/lockstep.ts`
- Modify: `tests/net/lockstep.test.ts`

- [ ] **Step 1: Add markPlayerReconnected and swapConnectionId functions**

In `src/net/lockstep.ts`, add after `markPlayerDisconnected`:

```typescript
export function markPlayerReconnected(buf: LockstepBuffer, playerId: string): void {
  buf.disconnected.delete(playerId)
}

/** Swap a connection ID in playerOrder (used for reconnection: old connection → new connection). */
export function swapConnectionId(buf: LockstepBuffer, oldId: string, newId: string): void {
  const idx = buf.playerOrder.indexOf(oldId)
  if (idx !== -1) buf.playerOrder[idx] = newId
  if (buf.disconnected.has(oldId)) {
    buf.disconnected.delete(oldId)
    // Don't add newId to disconnected — they just reconnected
  }
}
```

Note: The lockstep buffer still uses connection IDs for indexing (as per spec). The `playerOrder` field here represents the list of connection IDs that need to provide input. In the team model, this will be populated with `team.connectionId` values. The name stays for backward compat — it means "input providers".

- [ ] **Step 2: Update lockstep tests**

In `tests/net/lockstep.test.ts`, add tests for reconnection:

```typescript
describe('markPlayerReconnected', () => {
  it('restores requirement for reconnected player inputs', () => {
    const buf = createLockstepBuffer(['p1', 'p2'])
    markPlayerDisconnected(buf, 'p2')
    // p2 disconnected — tick resolves with only p1
    addInputFrame(buf, 'p1', 0, frame())
    expect(getInputsForTick(buf, 0)).not.toBeNull()

    // Reconnect p2
    markPlayerReconnected(buf, 'p2')
    addInputFrame(buf, 'p1', 1, frame())
    expect(getInputsForTick(buf, 1)).toBeNull()  // now needs p2 again
    addInputFrame(buf, 'p2', 1, frame())
    expect(getInputsForTick(buf, 1)).not.toBeNull()
  })
})

describe('swapConnectionId', () => {
  it('replaces old connection ID with new one in playerOrder', () => {
    const buf = createLockstepBuffer(['p1', 'p2'])
    markPlayerDisconnected(buf, 'p2')
    swapConnectionId(buf, 'p2', 'p2-new')
    // p2-new should now be in playerOrder and NOT disconnected
    expect(buf.playerOrder).toContain('p2-new')
    expect(buf.disconnected.has('p2-new')).toBe(false)
    // Tick should require p2-new input
    addInputFrame(buf, 'p1', 0, frame())
    expect(getInputsForTick(buf, 0)).toBeNull()  // needs p2-new
    addInputFrame(buf, 'p2-new', 0, frame())
    expect(getInputsForTick(buf, 0)).not.toBeNull()
  })
})
```

Add the imports for `markPlayerReconnected` and `swapConnectionId` at the top.

- [ ] **Step 3: Run lockstep tests**

Run: `npx vitest run tests/net/lockstep.test.ts`
Expected: PASS

- [ ] **Step 4: Commit**

```
git add src/net/lockstep.ts tests/net/lockstep.test.ts
git commit -m "feat: add markPlayerReconnected to lockstep buffer"
```

---

### Task 11: Update render system

**Files:**
- Modify: `src/systems/render.ts:116-120`

- [ ] **Step 1: Update active player lookup for camera focus**

In `src/systems/render.ts`, add import:

```typescript
import { activeFrogForTeam } from '../core/team'
```

Replace lines 116-121 (active player lookup):

```typescript
  const ts = world.turnState
  const activeTeamId = ts.t === 'PlayerTurn' ? ts.teamId
    : ts.t === 'Retreat' ? ts.teamId
    : ts.t === 'DeathQueue' ? ts.teamId
    : null
  let focusPos: {x:number,y:number} | undefined
```

And update the camera focus frog finding (line 127): hoist `activeFrogForTeam` call outside the per-frog loop:

```typescript
    // Compute active frog once, outside the loop
    let activeFrog: { id: string } | null = null
    if (activeTeamId) {
      const team = world.teams.get(activeTeamId)
      if (team) activeFrog = activeFrogForTeam(team, world.frogs)
    }

    // ... inside the per-frog loop:
    if (activeFrog && frog.id === activeFrog.id && !focusPos) focusPos = pos
```

- [ ] **Step 2: Commit**

```
git add src/systems/render.ts
git commit -m "feat: update render system camera focus to use teams"
```

---

## Chunk 3: Server, Networking, Lobby

### Task 12: Update PartyKit server for heartbeat and reconnection

**Files:**
- Modify: `party/server.ts`

- [ ] **Step 1: Rewrite server.ts with team tracking, heartbeat, reconnection**

Replace `party/server.ts` with:

```typescript
import type * as Party from 'partykit/server'

export default class Server implements Party.Server {
  private hostConnectionId: string | null = null
  private gameStarted = false
  private teamAssignments = new Map<string, string>() // peerId → teamId
  private disconnectedTeams = new Set<string>()
  private lastHeartbeat = new Map<string, number>() // peerId → timestamp ms
  private heartbeatInterval: ReturnType<typeof setInterval> | null = null

  constructor(readonly room: Party.Room) {}

  onConnect(conn: Party.Connection): void {
    const isHost = this.hostConnectionId === null
    if (isHost) this.hostConnectionId = conn.id

    this.lastHeartbeat.set(conn.id, Date.now())

    // Start heartbeat checker if not already running
    if (!this.heartbeatInterval) {
      this.heartbeatInterval = setInterval(() => this.checkHeartbeats(), 3000)
    }

    if (this.gameStarted) {
      // Reconnection attempt
      const disconnectedList = [...this.disconnectedTeams]
      if (disconnectedList.length === 0) {
        conn.send(JSON.stringify({ t: 'rejectedFull' }))
        conn.close()
        return
      }

      if (disconnectedList.length === 1) {
        // Auto-assign
        const teamId = disconnectedList[0]
        this.assignTeam(conn.id, teamId)
        conn.send(JSON.stringify({ t: 'welcome', hostId: this.hostConnectionId, yourId: conn.id }))
        this.room.broadcast(
          JSON.stringify({ t: 'playerReconnected', peerId: conn.id, teamId }),
        )
      } else {
        // Let player choose
        conn.send(JSON.stringify({ t: 'welcome', hostId: this.hostConnectionId, yourId: conn.id }))
        conn.send(JSON.stringify({ t: 'chooseTeam', teams: disconnectedList }))
      }
      return
    }

    // Normal lobby join
    conn.send(JSON.stringify({
      t: 'welcome',
      hostId: this.hostConnectionId,
      yourId: conn.id,
    }))

    this.room.broadcast(
      JSON.stringify({ t: 'peerJoined', peerId: conn.id }),
      [conn.id],
    )
  }

  onMessage(message: string, sender: Party.Connection): void {
    let msg: { t: string; [key: string]: any }
    try { msg = JSON.parse(message) } catch { return }

    // Heartbeat — just update timestamp, don't relay
    if (msg.t === 'heartbeat') {
      this.lastHeartbeat.set(sender.id, Date.now())
      return
    }

    // Team claim during reconnection
    if (msg.t === 'claimTeam') {
      const teamId = msg.teamId as string
      if (!this.disconnectedTeams.has(teamId)) {
        sender.send(JSON.stringify({ t: 'rejectedFull' }))
        return
      }
      this.assignTeam(sender.id, teamId)
      this.room.broadcast(
        JSON.stringify({ t: 'playerReconnected', peerId: sender.id, teamId }),
      )
      return
    }

    // Only host may send start/restart
    if (msg.t === 'start' || msg.t === 'restart') {
      if (sender.id !== this.hostConnectionId) return
    }

    // Targeted fullSync — route only to specified connection
    if (msg.t === 'fullSync' && msg.target) {
      const target = msg.target as string
      for (const conn of this.room.getConnections()) {
        if (conn.id === target) {
          conn.send(message)
          return
        }
      }
      return
    }

    if (msg.t === 'start') {
      this.gameStarted = true
      // Set up team assignments
      const playerOrder = msg.playerOrder as string[]
      for (let i = 0; i < playerOrder.length; i++) {
        this.teamAssignments.set(playerOrder[i], `team-${i}`)
      }
    }

    // Stamp sender ID onto ready messages
    if (msg.t === 'ready') {
      const enriched = JSON.stringify({ ...msg, peerId: sender.id })
      this.room.broadcast(enriched, [sender.id])
      sender.send(enriched)
      return
    }

    // Relay to all other connections
    this.room.broadcast(message, [sender.id])
  }

  onClose(conn: Party.Connection): void {
    this.lastHeartbeat.delete(conn.id)

    if (this.gameStarted) {
      const teamId = this.teamAssignments.get(conn.id)
      if (teamId) {
        this.disconnectedTeams.add(teamId)
        this.teamAssignments.delete(conn.id)
        this.room.broadcast(
          JSON.stringify({ t: 'playerDisconnected', peerId: conn.id, teamId }),
        )
      }
    } else {
      this.room.broadcast(
        JSON.stringify({ t: 'peerLeft', peerId: conn.id }),
        [conn.id],
      )
    }

    if (conn.id === this.hostConnectionId) {
      const next = [...this.room.getConnections()][0]
      this.hostConnectionId = next?.id ?? null
      if (next) {
        this.room.broadcast(JSON.stringify({ t: 'hostChanged', hostId: this.hostConnectionId }))
      }
    }

    // Clean up interval if no connections remain
    if ([...this.room.getConnections()].length === 0 && this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval)
      this.heartbeatInterval = null
    }
  }

  private checkHeartbeats(): void {
    if (!this.gameStarted) return
    const now = Date.now()
    const timeout = 10_000 // 10 seconds

    for (const conn of this.room.getConnections()) {
      const last = this.lastHeartbeat.get(conn.id) ?? 0
      if (now - last > timeout) {
        const teamId = this.teamAssignments.get(conn.id)
        if (teamId && !this.disconnectedTeams.has(teamId)) {
          this.disconnectedTeams.add(teamId)
          this.teamAssignments.delete(conn.id)
          this.room.broadcast(
            JSON.stringify({ t: 'playerDisconnected', peerId: conn.id, teamId }),
          )
        }
      }
    }
  }

  private assignTeam(peerId: string, teamId: string): void {
    // Remove old assignment for this team
    for (const [pid, tid] of this.teamAssignments) {
      if (tid === teamId) this.teamAssignments.delete(pid)
    }
    this.teamAssignments.set(peerId, teamId)
    this.disconnectedTeams.delete(teamId)
  }
}
```

- [ ] **Step 2: Commit**

```
git add party/server.ts
git commit -m "feat: add heartbeat tracking, disconnect detection, reconnection to server"
```

---

### Task 13: Update client networking (party.ts)

**Files:**
- Modify: `src/net/party.ts`

- [ ] **Step 1: Rewrite party.ts with heartbeat, disconnect/reconnect handling**

Replace `src/net/party.ts` with:

```typescript
import PartySocket from 'partysocket'
import type { Msg, InputFrame, FrogSyncData, CrateSyncData } from '../core/types'
import type { LockstepBuffer } from './lockstep'
import { addInputFrame } from './lockstep'

export type RoomState = {
  socket: PartySocket
  hostId: string | null
  myId: string | null
  peerIds: string[]
  playerOrder: string[]
  frogsPerTeam: number
  players: Map<string, { name: string; ready: boolean }>
  onStart: (seed: number, map: string, playerOrder: string[], frogsPerTeam: number) => void
  onRestart: (seed: number) => void
  onPeerChange?: () => void
  onDisconnect?: (peerId: string, teamId: string) => void
  onReconnect?: (peerId: string, teamId: string) => void
  onChooseTeam?: (teams: string[]) => void
  onRejected?: () => void
  onFullSync?: (msg: any) => void
  heartbeatInterval: ReturnType<typeof setInterval> | null
}

export function connectToRoom(
  roomCode: string,
  onStart: RoomState['onStart'],
  onRestart: RoomState['onRestart'],
  buf: LockstepBuffer | null,
  onPeerChange?: () => void,
): RoomState {
  const socket = new PartySocket({ host: location.host, room: roomCode })
  const state: RoomState = {
    socket, hostId: null, myId: null, peerIds: [], playerOrder: [], frogsPerTeam: 3,
    players: new Map(), onStart, onRestart, onPeerChange,
    heartbeatInterval: null,
  }

  socket.addEventListener('message', (ev) => {
    const msg: Msg = JSON.parse(ev.data)
    switch (msg.t) {
      case 'welcome':
        state.hostId = msg.hostId
        state.myId = msg.yourId
        if (msg.hostId !== msg.yourId && !state.peerIds.includes(msg.hostId)) {
          state.peerIds.push(msg.hostId)
        }
        state.onPeerChange?.()
        // Start heartbeat
        if (!state.heartbeatInterval) {
          state.heartbeatInterval = setInterval(() => {
            state.socket.send(JSON.stringify({ t: 'heartbeat' }))
          }, 3000)
        }
        break
      case 'ready':
        state.players.set(msg.peerId, { name: msg.name, ready: true })
        state.onPeerChange?.()
        break
      case 'peerJoined':
        if (!state.peerIds.includes(msg.peerId)) state.peerIds.push(msg.peerId)
        state.onPeerChange?.()
        break
      case 'peerLeft':
        state.peerIds = state.peerIds.filter(id => id !== msg.peerId)
        state.players.delete(msg.peerId)
        state.onPeerChange?.()
        break
      case 'hostChanged':
        state.hostId = msg.hostId
        break
      case 'start':
        state.playerOrder = msg.playerOrder
        state.frogsPerTeam = msg.frogsPerTeam
        state.onStart(msg.seed, msg.map, msg.playerOrder, msg.frogsPerTeam)
        break
      case 'restart':
        state.onRestart(msg.seed)
        break
      case 'input':
        if (buf) addInputFrame(buf, msg.playerId, msg.tick, msg.frame)
        break
      case 'playerDisconnected':
        // Lockstep buffer updates handled by main.ts onDisconnect callback
        state.onDisconnect?.(msg.peerId, msg.teamId)
        break
      case 'playerReconnected':
        // Lockstep buffer updates handled by main.ts onReconnect callback
        state.onReconnect?.(msg.peerId, msg.teamId)
        break
      case 'fullSync':
        state.onFullSync?.(msg)
        break
      case 'chooseTeam':
        state.onChooseTeam?.(msg.teams)
        break
      case 'rejectedFull':
        state.onRejected?.()
        break
    }
  })

  socket.addEventListener('close', () => {
    if (state.heartbeatInterval) {
      clearInterval(state.heartbeatInterval)
      state.heartbeatInterval = null
    }
  })

  return state
}

export function sendInput(state: RoomState, playerId: string, tick: number, frame: InputFrame): void {
  state.socket.send(JSON.stringify({ t: 'input', tick, playerId, frame }))
}

export function sendStateSync(state: RoomState, tick: number, frogs: FrogSyncData[], crates: CrateSyncData[]): void {
  if (state.myId !== state.hostId) return
  state.socket.send(JSON.stringify({ t: 'stateSync', tick, frogs, crates }))
}

export function sendReady(state: RoomState, name: string): void {
  state.socket.send(JSON.stringify({ t: 'ready', name }))
}

export function sendStart(state: RoomState, seed: number, map: string, playerOrder: string[], frogsPerTeam: number): void {
  if (state.myId !== state.hostId) return
  state.socket.send(JSON.stringify({ t: 'start', seed, map, playerOrder, frogsPerTeam }))
}

export function sendRestart(state: RoomState, seed: number): void {
  if (state.myId !== state.hostId) return
  state.socket.send(JSON.stringify({ t: 'restart', seed }))
}

export function sendClaimTeam(state: RoomState, teamId: string): void {
  state.socket.send(JSON.stringify({ t: 'claimTeam', teamId }))
}
```

- [ ] **Step 2: Commit**

```
git add src/net/party.ts
git commit -m "feat: add heartbeat, disconnect/reconnect handlers to client networking"
```

---

### Task 14: Update lobby with frogs-per-team selector

**Files:**
- Modify: `src/ui/lobby.ts`

- [ ] **Step 1: Add frogs-per-team selector and update start message**

Replace `src/ui/lobby.ts` with:

```typescript
import type { RoomState } from '../net/party'
import { sendReady, sendStart } from '../net/party'

export function showLobby(onGameStart: (seed: number, map: string, playerOrder: string[], frogsPerTeam: number, roomState: RoomState, fullSync?: any) => void): void {
  const div = document.createElement('div')
  div.id = 'lobby'
  div.style.cssText = 'position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#1a1a2e;color:white;font-family:monospace;gap:16px'

  div.innerHTML = `
    <h1 style="font-size:2rem;margin:0">Rebate Attack Force 4</h1>
    <div id="lobby-create-join" style="display:flex;gap:12px">
      <button id="btn-create" style="padding:12px 24px;font-size:1rem;cursor:pointer">Create Game</button>
      <input id="input-code" placeholder="Room code" style="padding:12px;font-size:1rem;width:120px;text-transform:uppercase">
      <button id="btn-join" style="padding:12px 24px;font-size:1rem;cursor:pointer">Join</button>
    </div>
    <div id="lobby-room" style="display:none;text-align:center">
      <div id="room-code-display" style="font-size:1.5rem;letter-spacing:4px;margin:8px 0"></div>
      <div id="player-list" style="margin:12px 0;min-height:60px;text-align:left;display:inline-block"></div>
      <div id="host-settings" style="margin:8px 0;display:none">
        <label style="font-size:0.9rem">Frogs per team:
          <select id="frogs-per-team" style="padding:4px;font-size:0.9rem;margin-left:4px">
            <option value="1">1</option>
            <option value="2">2</option>
            <option value="3" selected>3</option>
            <option value="4">4</option>
            <option value="5">5</option>
            <option value="6">6</option>
            <option value="7">7</option>
            <option value="8">8</option>
          </select>
        </label>
      </div>
      <div style="margin:8px 0">
        <input id="player-name" placeholder="Your name" style="padding:8px;font-size:1rem">
        <button id="btn-ready" style="padding:8px 16px;font-size:1rem;cursor:pointer;margin-left:8px">Ready</button>
      </div>
      <button id="btn-start" style="padding:8px 16px;font-size:1rem;cursor:pointer;display:none;opacity:0.4" disabled>Start Game</button>
      <div id="start-hint" style="font-size:0.8rem;color:#888;margin-top:4px;display:none">All players must be ready</div>
    </div>
  `
  document.body.appendChild(div)

  let roomState: RoomState | null = null

  document.getElementById('btn-create')!.onclick = () => {
    const code = Math.random().toString(36).slice(2, 8).toUpperCase()
    showRoomUI(code)
  }

  document.getElementById('btn-join')!.onclick = () => {
    const code = (document.getElementById('input-code') as HTMLInputElement).value.trim().toUpperCase()
    if (code.length >= 4) showRoomUI(code)
  }

  function updatePlayerList(): void {
    if (!roomState) return
    const listEl = document.getElementById('player-list')!
    const allIds = [roomState.myId!, ...roomState.peerIds.filter(id => id !== roomState!.myId)]

    let html = ''
    for (const id of allIds) {
      const info = roomState.players.get(id)
      const name = info?.name ?? '???'
      const ready = info?.ready ?? false
      const isHost = id === roomState.hostId
      const isMe = id === roomState.myId
      const tag = [isHost ? 'host' : '', isMe ? 'you' : ''].filter(Boolean).join(', ')
      const tagStr = tag ? ` <span style="color:#888">(${tag})</span>` : ''
      const indicator = ready ? '<span style="color:#4f4">&#10003;</span>' : '<span style="color:#666">&#9679;</span>'
      html += `<div style="padding:2px 0">${indicator} ${name}${tagStr}</div>`
    }
    listEl.innerHTML = html

    const isHost = roomState.myId === roomState.hostId
    const totalPlayers = allIds.length
    const allReady = totalPlayers >= 2 && allIds.every(id => roomState!.players.get(id)?.ready)

    const btnStart = document.getElementById('btn-start') as HTMLButtonElement
    const startHint = document.getElementById('start-hint')!
    const hostSettings = document.getElementById('host-settings')!

    hostSettings.style.display = isHost ? '' : 'none'

    if (isHost) {
      btnStart.style.display = ''
      startHint.style.display = ''
      if (allReady) {
        btnStart.disabled = false
        btnStart.style.opacity = '1'
        startHint.textContent = `${totalPlayers} players ready`
        startHint.style.color = '#4f4'
      } else {
        btnStart.disabled = true
        btnStart.style.opacity = '0.4'
        const readyCount = allIds.filter(id => roomState!.players.get(id)?.ready).length
        startHint.textContent = `${readyCount}/${totalPlayers} ready${totalPlayers < 2 ? ' (need at least 2 players)' : ''}`
        startHint.style.color = '#888'
      }
    } else {
      btnStart.style.display = 'none'
      startHint.style.display = 'none'
    }
  }

  function showRoomUI(code: string): void {
    document.getElementById('lobby-create-join')!.style.display = 'none'
    document.getElementById('lobby-room')!.style.display = 'block'
    document.getElementById('room-code-display')!.textContent = `Room: ${code}`

    import('../net/party').then(({ connectToRoom }) => {
      roomState = connectToRoom(code, (seed, map, playerOrder, frogsPerTeam) => {
        div.remove()
        onGameStart(seed, map, playerOrder, frogsPerTeam, roomState!)
      }, (_seed) => {
        // restart handled in game
      }, null, () => {
        updatePlayerList()
      })

      // Handle fullSync for reconnecting players — starts the game with synced state
      roomState.onFullSync = (msg) => {
        // Reconnecting player: start game then apply snapshot
        // Pass the full sync message so startGame can apply positions/state
        const frogsPerTeam = msg.teams?.[0]?.frogIds?.length ?? 3
        // Build playerOrder from team data (using actual connection IDs)
        const playerOrder = msg.teams.map((t: any) => t.connectionId ?? t.playerId)
        div.remove()
        onGameStart(msg.seed ?? 0, 'dome', playerOrder, frogsPerTeam, roomState!, msg)
      }

      document.getElementById('btn-start')!.onclick = () => {
        if (roomState) {
          const seed = crypto.getRandomValues(new Uint32Array(1))[0]
          const allIds = [roomState.myId!, ...roomState.peerIds.filter(id => id !== roomState!.myId)]
          const frogsPerTeam = parseInt((document.getElementById('frogs-per-team') as HTMLSelectElement).value) || 3
          sendStart(roomState, seed, 'dome', allIds, frogsPerTeam)
          div.remove()
          onGameStart(seed, 'dome', allIds, frogsPerTeam, roomState)
        }
      }

      document.getElementById('btn-ready')!.onclick = () => {
        const name = (document.getElementById('player-name') as HTMLInputElement).value.trim() || 'Frog'
        if (roomState) {
          sendReady(roomState, name)
          const btn = document.getElementById('btn-ready') as HTMLButtonElement
          btn.disabled = true
          btn.textContent = 'Ready!'
          btn.style.opacity = '0.5'
        }
      }

      // Wire chooseTeam handler for reconnection
      roomState.onChooseTeam = (teams: string[]) => {
        showTeamChooser(teams)
      }

      // Wire rejected handler
      roomState.onRejected = () => {
        div.innerHTML = `
          <h1 style="font-size:2rem;margin:0;color:#e74c3c">Connection Rejected</h1>
          <p style="color:#888">No disconnected teams available to claim.</p>
          <button onclick="location.reload()" style="padding:8px 16px;cursor:pointer">Back to Lobby</button>
        `
      }
    })
  }

  function showTeamChooser(teams: string[]): void {
    const chooser = document.createElement('div')
    chooser.style.cssText = 'position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#1a1a2e;color:white;font-family:monospace;gap:16px;z-index:100'
    chooser.innerHTML = `
      <h2>Choose a Team to Rejoin</h2>
      <div id="team-buttons" style="display:flex;gap:12px;flex-wrap:wrap;justify-content:center"></div>
    `
    document.body.appendChild(chooser)

    const btnContainer = chooser.querySelector('#team-buttons')!
    for (const teamId of teams) {
      const btn = document.createElement('button')
      btn.textContent = teamId.replace('team-', 'Team ')
      btn.style.cssText = 'padding:12px 24px;font-size:1rem;cursor:pointer'
      btn.onclick = () => {
        if (roomState) {
          import('../net/party').then(({ sendClaimTeam }) => {
            sendClaimTeam(roomState!, teamId)
          })
        }
        chooser.remove()
        div.remove()
      }
      btnContainer.appendChild(btn)
    }
  }
}
```

- [ ] **Step 2: Commit**

```
git add src/ui/lobby.ts
git commit -m "feat: add frogs-per-team selector to lobby, update start message"
```

---

## Chunk 4: Game Initialization, Main Loop & HUD

### Task 15: Rewrite main.ts for multi-frog team spawning

**Files:**
- Modify: `src/main.ts`

This is the largest change — the game initialization and loop wiring. The key changes:
1. Accept `frogsPerTeam` parameter
2. Create teams and spawn multiple frogs per team
3. Update all `ts.playerId` references to `ts.teamId`
4. Use `team.connectionId` for input routing
5. Wire disconnect/reconnect callbacks

- [ ] **Step 1: Replace main.ts**

This task modifies `src/main.ts` incrementally. The following sections are **replacement blocks** — each block specifies which part of the existing file to replace. Sections not mentioned here should remain unchanged (e.g., `applyStateSync`, `gameStateHash`, map loading, crate spawning, Rapier init).

**Key search-and-replace operations:**

1. Every occurrence of `ts.playerId` → `ts.teamId`
2. Every occurrence of `startPlayerTurn` → `startTeamTurn`
3. Every frog lookup `f.playerId === ts.playerId` → team-based lookup

**Imports** — add (alongside existing imports):
```typescript
import { createTeam, activeFrogForTeam, teamForConnection } from './core/team'
import type { Team } from './core/team'
import { swapConnectionId, markPlayerReconnected, markPlayerDisconnected } from './net/lockstep'
import RAPIER from '@dimforge/rapier2d-compat'  // already available via world.rapier but needed for RigidBodyDesc/ColliderDesc in applyFullSync
```

**showLobby call** — update signature:
```typescript
showLobby(async (seed, _map, playerOrder, frogsPerTeam, roomState, fullSync) => {
  await startGame(playerOrder, seed, true, roomState, frogsPerTeam, fullSync)
})
```

**startGame signature** — add `frogsPerTeam` and `fullSync`:
```typescript
async function startGame(playerOrder: string[], seed: number, online: boolean, roomState?: RoomState, frogsPerTeam = 1, fullSync?: any)
```

**Team and frog creation** — replace the frog spawning loop (lines 91-112) with:
```typescript
  // Build team order
  const teamOrder = playerOrder.map((_, i) => `team-${i}`)
  const world = createWorld(mapMeta.gravity ?? 600, teamOrder, prng)
  // ... map loading stays the same ...

  // Spawn teams and frogs
  const PLAYER_COLORS = [
    0xe74c3c, 0x3498db, 0x2ecc71, 0xf39c12,
    0x9b59b6, 0x1abc9c, 0xe67e22, 0xe91e63,
  ]

  const totalFrogs = playerOrder.length * frogsPerTeam
  // Generate random spawn positions for all frogs
  const allSpawns = loadedMap.spawnCandidates
  const spawnPositions: { x: number; y: number }[] = []
  if (allSpawns.length > 0) {
    const sorted = [...allSpawns].sort((a, b) => a.x - b.x)
    for (let i = 0; i < totalFrogs; i++) {
      const idx = Math.round(i * (sorted.length - 1) / Math.max(totalFrogs - 1, 1))
      spawnPositions.push({ x: sorted[idx].x, y: -30 })
    }
    // Shuffle spawn positions using PRNG for randomness
    for (let i = spawnPositions.length - 1; i > 0; i--) {
      const j = Math.floor(prng() * (i + 1))
      ;[spawnPositions[i], spawnPositions[j]] = [spawnPositions[j], spawnPositions[i]]
    }
  } else {
    for (let i = 0; i < totalFrogs; i++) {
      spawnPositions.push({ x: 200 + i * 200, y: -30 })
    }
  }

  let spawnIdx = 0
  for (let t = 0; t < playerOrder.length; t++) {
    const teamId = `team-${t}`
    const connectionId = playerOrder[t]
    const color = PLAYER_COLORS[t % PLAYER_COLORS.length]
    const frogIds: string[] = []

    for (let f = 0; f < frogsPerTeam; f++) {
      const frogId = `frog-${t}-${f}`
      const spawn = spawnPositions[spawnIdx++] ?? { x: 200, y: -30 }
      const frog = createFrog(frogId, teamId, t, spawn, world.rapier)
      world.frogs.set(frog.id, frog)
      frogIds.push(frogId)

      const gfx = createFrogGfx(color, t)
      vp.layers[4].addChild(gfx.root)
      registerFrogGfx(frog.id, gfx)
    }

    const team = createTeam(teamId, connectionId, connectionId, frogIds, color)
    world.teams.set(teamId, team)
  }

  world.turnState = startTeamTurn(teamOrder[0])
```

**Apply fullSync snapshot for reconnecting players** — add after the spawning loop:
```typescript
  // If reconnecting, apply the full state snapshot from the host
  if (fullSync) {
    world.tick = fullSync.tick ?? 0
    world.turnState = fullSync.turnState ?? world.turnState

    // Restore PRNG state
    if (fullSync.prngState && (world.prng as any).setState) {
      (world.prng as any).setState(fullSync.prngState)
    }

    // Apply team state from snapshot
    for (const ts of fullSync.teams ?? []) {
      const team = world.teams.get(ts.id)
      if (team) {
        team.nextFrogIndex = ts.nextFrogIndex
        team.weapon = ts.weapon
        team.connected = ts.connected
        team.connectionId = ts.connectionId
      }
    }

    // Apply frog positions, HP, and state from snapshot
    for (const fs of fullSync.frogs ?? []) {
      const frog = world.frogs.get(fs.id)
      if (!frog) continue
      frog.hp = fs.hp
      if (fs.state === 'Dead') {
        frog.state = { t: 'Dead' }
        // Remove physics body for dead frogs
        const body = world.rapier.getRigidBody(frog.rapierBodyHandle)
        if (body) {
          world.rapier.removeRigidBody(body)
          world.frogs.delete(frog.id)
        }
        continue
      }
      const body = world.rapier.getRigidBody(frog.rapierBodyHandle)
      if (body) {
        body.setTranslation({ x: fs.x, y: fs.y }, true)
        body.setLinvel({ x: fs.vx, y: fs.vy }, true)
      }
    }

    // Create and position crates from snapshot (crates don't exist in the fresh world)
    for (const cs of fullSync.crates ?? []) {
      // Create a crate physics body at the synced position
      const body = world.rapier.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(cs.x, cs.y)
          .setLinearDamping(4.0)
          .setAngularDamping(3.0)
      )
      world.rapier.createCollider(
        RAPIER.ColliderDesc.cuboid(10, 10)
          .setMass(2.0)
          .setFriction(8.0)
          .setRestitution(0.05)
          .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
        body,
      )
      const crate = { id: cs.id, state: { t: 'Landed' as const }, rapierBodyHandle: body.handle }
      world.crates.set(cs.id, crate)
      // Note: crate GFX registration will be handled by the render system which auto-creates sprites
    }
  }
```

**Replace `startPlayerTurn` import** with `startTeamTurn`.

**Update all `ts.playerId` references** in main.ts to `ts.teamId`.

**Update getLocalInputs** — find active frog via team:
```typescript
  function getLocalInputs(_tick: number): Map<string, InputFrame> | null {
    const ts = world.turnState
    const activeTeamId = ts.t === 'PlayerTurn' ? ts.teamId
      : ts.t === 'Retreat' ? ts.teamId : null

    const allInputs = new Map<string, InputFrame>()
    for (const [teamId, team] of world.teams) {
      if (teamId === activeTeamId) {
        const activeFrog = activeFrogForTeam(team, world.frogs)
        const frogBody = activeFrog ? world.rapier.getRigidBody(activeFrog.rapierBodyHandle) : null
        // ... aim angle calculation same as before ...
        allInputs.set(team.connectionId ?? teamId, captureInput(DEFAULT_KEYS, angle))
      } else {
        allInputs.set(team.connectionId ?? teamId, { left:false, right:false, jump:false, mouseDown:false, aimAngle:0, elongate:false, contract:false, forfeit:false })
      }
    }
    return allInputs
  }
```

**Update getNetworkInputs** — use team.connectionId:
```typescript
  function getNetworkInputs(tick: number): Map<string, InputFrame> | null {
    if (!lockstepBuf || !roomState) return null
    const ts = world.turnState
    const activeTeamId = ts.t === 'PlayerTurn' ? ts.teamId
      : ts.t === 'Retreat' ? ts.teamId : null

    const myTeam = teamForConnection(world.teams, myPlayerId)
    const isMyTurn = myTeam && myTeam.id === activeTeamId

    if (isMyTurn && myTeam) {
      const activeFrog = activeFrogForTeam(myTeam, world.frogs)
      // ... same aim angle calculation ...
      const frame = captureInput(DEFAULT_KEYS, angle)
      if (activeFrog && frogBody && activeFrog.state.t !== 'Dead') {
        const p = frogBody.translation(), v = frogBody.linvel()
        frame.frogSnap = { x: p.x, y: p.y, vx: v.x, vy: v.y }
      }
      addInputFrame(lockstepBuf, myPlayerId, tick, frame)
      sendInput(roomState, myPlayerId, tick, frame)
    } else {
      const empty: InputFrame = { left:false, right:false, jump:false, mouseDown:false, aimAngle:0, elongate:false, contract:false, forfeit:false }
      addInputFrame(lockstepBuf, myPlayerId, tick, empty)
      sendInput(roomState, myPlayerId, tick, empty)
    }
    return getInputsForTick(lockstepBuf, tick)
  }
```

**Update frog snap system** (the first system in the array) — use team lookup:
```typescript
    (w: typeof world, inputs: Map<string, InputFrame>) => {
      if (!online) return
      const ts = w.turnState
      const activeTeamId = ts.t === 'PlayerTurn' ? ts.teamId : ts.t === 'Retreat' ? ts.teamId : null
      if (!activeTeamId) return
      const activeTeam = w.teams.get(activeTeamId)
      if (!activeTeam) return
      if (activeTeam.connectionId === myPlayerId) return  // I'm the authority
      const snap = inputs.get(activeTeam.connectionId ?? '')?.frogSnap
      if (!snap) return
      const frog = activeFrogForTeam(activeTeam, w.frogs)
      if (!frog || frog.state.t === 'Dead') return
      const body = w.rapier.getRigidBody(frog.rapierBodyHandle)
      body.setTranslation({ x: snap.x, y: snap.y }, true)
      body.setLinvel({ x: snap.vx, y: snap.vy }, true)
    },
```

**Update tongue system** — only run for active frog:
```typescript
    (w: typeof world, inputs: Map<string, InputFrame>) => {
      const ts = w.turnState
      const activeTeamId = ts.t === 'PlayerTurn' ? ts.teamId : ts.t === 'Retreat' ? ts.teamId : null
      if (!activeTeamId) return
      const team = w.teams.get(activeTeamId)
      if (!team) return
      const activeFrog = activeFrogForTeam(team, w.frogs)
      if (!activeFrog) return
      const input = inputs.get(team.connectionId ?? '')
      if (input) updateTongue(activeFrog, input, w)
    },
```

**Update turn boundary system** — use `ts.teamId`:
```typescript
    (_w) => {
      const ts = _w.turnState
      if (ts.t === 'PlayerTurn' && ts.teamId !== prevTurnTeamId) {
        prevTurnTeamId = ts.teamId
        spawnCrate(_w, loadedMap.widthPx)
        // host state sync ...
      }
    }
```

**Update render callback** — use `ts.teamId` and team lookups:
```typescript
      const activeTeamId = ts.t === 'PlayerTurn' ? ts.teamId
        : ts.t === 'Retreat' ? ts.teamId
        : ts.t === 'DeathQueue' ? ts.teamId
        : null
      const activeTeam = activeTeamId ? world.teams.get(activeTeamId) : null
      const activeFrog = activeTeam ? activeFrogForTeam(activeTeam, world.frogs) : null

      const playerInfos: PlayerInfo[] = [...world.teams.values()].map((team) => {
        const teamFrogs = [...world.frogs.values()].filter(f => f.playerId === team.id)
        const totalHp = teamFrogs.reduce((sum, f) => sum + Math.max(0, f.hp), 0)
        const maxHp = teamFrogs.length * 100
        const name = roomState?.players.get(team.connectionId ?? '')?.name ?? `Team ${team.id.replace('team-', '')}`
        return { playerId: team.id, name, hp: totalHp, maxHp, color: team.color, isActive: team.id === activeTeamId }
      })
```

**Wire disconnect/reconnect callbacks** on roomState:
```typescript
    if (online && roomState) {
      roomState.world = world  // allow party.ts to reference world for reconnection

      roomState.onDisconnect = (peerId, teamId) => {
        const team = world.teams.get(teamId)
        if (team) {
          team.connected = false
          // Note: do NOT null team.connectionId here — it's needed by swapConnectionId on reconnect
        }
        if (lockstepBuf) markPlayerDisconnected(lockstepBuf, peerId)
      }

      roomState.onReconnect = (peerId, teamId) => {
        const team = world.teams.get(teamId)
        if (!team) return
        const oldConnId = team.connectionId
        team.connected = true
        team.connectionId = peerId

        // Swap connection ID in lockstep buffer
        if (lockstepBuf) {
          if (oldConnId && oldConnId !== peerId) {
            swapConnectionId(lockstepBuf, oldConnId, peerId)
          } else {
            markPlayerReconnected(lockstepBuf, peerId)
          }
        }

        // If I'm the host, send fullSync to the reconnected player (targeted)
        if (roomState && roomState.myId === roomState.hostId) {
          const syncMsg = {
            t: 'fullSync',
            target: peerId,  // server will route only to this connection
            tick: world.tick,
            seed: 0,  // not needed — world is rebuilt from snapshot, not replayed
            teamOrder: world.teamOrder,
            teams: [...world.teams.values()].map(t => ({
              id: t.id, playerId: t.playerId, connectionId: t.connectionId, frogIds: t.frogIds,
              nextFrogIndex: t.nextFrogIndex, weapon: t.weapon, color: t.color, connected: t.connected,
            })),
            frogs: [...world.frogs.values()].map(f => {
              const body = world.rapier.getRigidBody(f.rapierBodyHandle)
              const pos = body.translation()
              const vel = body.linvel()
              return {
                id: f.id, playerId: f.playerId, hp: f.hp,
                x: pos.x, y: pos.y, vx: vel.x, vy: vel.y,
                state: f.state.t,
              }
            }),
            crates: [...world.crates.values()].map(c => {
              const body = world.rapier.getRigidBody(c.rapierBodyHandle)
              const pos = body.translation()
              return { id: c.id, x: pos.x, y: pos.y, weapon: c.weapon }
            }),
            turnState: world.turnState,
            prngState: (world.prng as any).getState?.() ?? 0,
          }
          roomState.socket.send(JSON.stringify(syncMsg))
        }
      }
    }
```

- [ ] **Step 2: Build to check for compile errors**

Run: `npx tsc --noEmit`
Expected: No errors (or fix any remaining `playerId` references)

- [ ] **Step 3: Run all tests**

Run: `npx vitest run`
Expected: All tests pass

- [ ] **Step 4: Commit**

```
git add src/main.ts
git commit -m "feat: rewrite main.ts for multi-frog teams, team-based input routing"
```

---

### Task 16: Update HUD for team display

**Files:**
- Modify: `src/render/hud-gfx.ts`

- [ ] **Step 1: No structural HUD changes needed**

The HUD already receives `PlayerInfo[]` which works for teams — just the data source changes (done in main.ts Task 15). The HP bars already show aggregated HP and team colors. No changes needed to hud-gfx.ts itself.

- [ ] **Step 2: Verify build**

Run: `npx tsc --noEmit`

- [ ] **Step 3: Commit (skip if no changes needed)**

---

### Task 17: Update frog color assignment

**Files:**
- Modify: `src/entities/frog.ts:31-37`

- [ ] **Step 1: Simplify color — use provided joinIndex for team color**

The current `createFrog` already accepts `joinIndex` and assigns color from `PLAYER_COLORS[joinIndex % 8]`. Since we'll pass the team index for all frogs in the same team, they'll all share the team's color. No change needed — this already works.

- [ ] **Step 2: Verify (skip if no changes needed)**

---

### Task 18: Full integration test

- [ ] **Step 1: Run all tests**

Run: `npx vitest run --reporter=verbose`
Expected: All tests pass

- [ ] **Step 2: Build the project**

Run: `npx tsc --noEmit && npx vite build`
Expected: Clean build, no errors

- [ ] **Step 3: Manual smoke test (if possible)**

Run: `npx vite dev`
Open browser → Create Game → verify frogs-per-team selector visible → Start with 2+ players

- [ ] **Step 4: Final commit of any remaining fixes**

```
git add -A
git commit -m "feat: complete teams, weapon persistence, and reconnection support"
```
