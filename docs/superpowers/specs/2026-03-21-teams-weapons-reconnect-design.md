# Teams, Weapon Persistence & Reconnection — Design Spec

## Problem Statement

The game currently supports one frog per player, weapons are discarded each turn, and there is no reconnection support. We need to:

1. Support multiple frogs per team (configurable by host, 1–8)
2. Interleaved round-robin turns across teams
3. Persist crate weapons between turns (team-shared, consumed on fire)
4. Detect disconnects via heartbeat and skip disconnected teams' turns
5. Allow reconnecting players to claim a disconnected team

## 1. Team Data Model

### New `Team` type (in `types.ts`)

```typescript
type Team = {
  id: string                    // "team-0", "team-1", etc.
  playerId: string              // Original player ID (team owner)
  connectionId: string | null   // Current active WebSocket connection (null = disconnected)
  frogIds: string[]             // Ordered list: ["frog-0-0", "frog-0-1", ...]
  nextFrogIndex: number         // Round-robin pointer into frogIds
  weapon: WeaponType | null     // Team-shared weapon (consumed on fire)
  color: number                 // Team color (shared by all team frogs)
  connected: boolean            // Heartbeat-based connection status
  lastHeartbeat: number         // Tick of last heartbeat received
}
```

### World changes

- Add `teams: Map<string, Team>` to the `World` type.
- Rename `playerOrder` to `teamOrder: string[]` — the interleaved turn rotation.
- Frog `playerId` field is retained (maps to `team.id` for backward compat lookups).
- Frog IDs follow the pattern `"frog-{teamIndex}-{frogIndex}"`.

### Helper functions

- `activeFrogForTeam(team: Team, frogs: Map<string, Frog>): Frog | null` — returns the frog at `team.frogIds[team.nextFrogIndex]`, skipping dead frogs. Returns null if all dead.
- `teamForConnection(teams: Map<string, Team>, connectionId: string): Team | null` — looks up team by current connection.
- `livingFrogCount(team: Team, frogs: Map<string, Frog>): number` — count of non-dead frogs.

## 2. Turn System

### Current behavior

`playerOrder` cycles through player IDs. Each player has one frog. `advanceTurn` picks the next living player.

### New behavior

1. `teamOrder: string[]` cycles through team IDs (interleaved).
2. When a team's turn starts, `team.nextFrogIndex` determines the active frog.
3. Dead frogs are skipped in the round-robin. `nextFrogIndex` advances to the next living frog after each turn.
4. Teams with all frogs dead are skipped in `teamOrder`.
5. **Game over**: only one team has living frogs remaining.

### TurnState changes

All `playerId` references in `TurnState` variants become `teamId`:

- `PlayerTurn` → carries `teamId` (and we derive the active frog from the team)
- `Retreat` → carries `teamId`
- `ResolvingPhysics` → carries `teamId`
- `DeathQueue` → carries `teamId`
- `GameOver` → `winner` becomes a `teamId` or `'nobody'`

### Disconnected team skip

When `advanceTurn` selects a team and `team.connected === false`, immediately skip to the next team. No turn timer, no input wait.

## 3. Weapon Persistence (Team-Shared)

### Current behavior

Crate pickup assigns weapon to frog. Weapon cleared at turn end or after firing.

### New behavior

1. Crate pickup stores weapon on the **team**: `team.weapon = randomWeapon`.
2. At turn start, the active frog receives `frog.weapon = team.weapon`.
3. On fire: `team.weapon = null`, `frog.weapon = null` (consumed).
4. If not fired during the turn, weapon persists on the team for the next active frog.
5. Picking up a new crate replaces any existing team weapon.

The `frog.weapon` field is a transient "currently equipped" value synced from the team each turn. `team.weapon` is the persistent storage.

## 4. Lobby Changes

### Host settings

A **"Frogs per team"** selector is added to the lobby UI (visible to host only):
- Range: 1–8
- Default: 3

### Start message

The `start` network message becomes:
```typescript
{ type: 'start', seed: number, map: string, playerOrder: string[], frogsPerTeam: number }
```

### Spawn logic

Instead of 1 frog per player, create `frogsPerTeam` frogs per player. All frogs get random positions across the map. Each team's frogs share the team's color.

## 5. Heartbeat & Reconnection

### Heartbeat (client)

Every 3 seconds, the client sends `{ type: 'heartbeat' }` to the PartyKit server via WebSocket.

### Heartbeat (server)

The server tracks `lastHeartbeat` per connection. A server-side interval runs every 3 seconds:
- If a connection hasn't sent a heartbeat in 10 seconds, broadcast `{ type: 'playerDisconnected', peerId }`.
- The `onClose` handler also broadcasts disconnect immediately.

### Client disconnect handling

On receiving `playerDisconnected`:
1. Mark the team as `connected: false`.
2. Add team to lockstep `disconnected` set (their inputs are no longer awaited).
3. Turn system skips their turns.

### Reconnection flow

1. Player joins the same room code.
2. Server detects this is a reconnect (room is in-game, player is new).
3. **If 1 disconnected team**: auto-assign. Server broadcasts `{ type: 'playerReconnected', peerId, teamId }`.
4. **If multiple disconnected teams**: server sends `{ type: 'chooseTeam', teams: [...disconnectedTeamIds] }`. Client shows selection UI. Player sends `{ type: 'claimTeam', teamId }`. Server validates (team must still be disconnected) and broadcasts reconnection.
5. All clients update: `team.connectionId = newPeerId`, `team.connected = true`, remove from lockstep disconnected set.
6. Reconnected player receives a full state sync (`stateSync` message with current world state).

### Server-side state

The PartyKit server maintains:
- `teamAssignments: Map<string, string>` — maps `peerId → teamId`
- `disconnectedTeams: Set<string>` — teams with no active connection
- `gameStarted: boolean` — whether the game is in progress (affects join behavior)

## 6. Spawn & Initialization Changes

### `createWorld` changes

Accepts `frogsPerTeam: number`. For each player in `playerOrder`:
1. Create a `Team` with `id: "team-{index}"`, `frogIds: []`, `nextFrogIndex: 0`, `weapon: null`, `connected: true`.
2. For `i` in `0..frogsPerTeam`:
   - Create frog `"frog-{teamIndex}-{i}"` at a random position.
   - Add frog ID to `team.frogIds`.
3. Add team to `world.teams`.

### `teamOrder` initialization

`teamOrder = playerOrder.map((_, i) => "team-" + i)` — same order as join order.

## 7. Files Affected

| File | Changes |
|------|---------|
| `src/core/types.ts` | Add `Team` type, update `World`, update `TurnState` variants |
| `src/core/world.ts` | Add `teams` to world, accept `frogsPerTeam` |
| `src/entities/frog.ts` | Update frog ID generation, multi-frog spawning |
| `src/systems/turns.ts` | Team-based turn rotation, disconnect skip, frog round-robin |
| `src/systems/weapons.ts` | Weapon stored on team, consumed on fire |
| `src/systems/collisions.ts` | Crate pickup stores weapon on team |
| `src/net/party.ts` | Heartbeat send, disconnect/reconnect handling, `chooseTeam` UI |
| `src/net/lockstep.ts` | Team-based disconnect tracking |
| `src/ui/lobby.ts` | Frogs-per-team selector, reconnect team chooser UI |
| `src/main.ts` | Multi-frog initialization, pass `frogsPerTeam`, team setup |
| `party/server.ts` | Heartbeat tracking, disconnect detection, reconnect logic |
| `src/render/hud-gfx.ts` | Show team frog count, active frog indicator |
| `src/render/frog-gfx.ts` | Team color for all frogs in a team |
| `src/systems/input.ts` | Map inputs to active frog via team lookup |

## 8. Key Invariants

- A team always has exactly `frogsPerTeam` frogs (some may be dead).
- Only one frog per team is active at a time; it's determined by `nextFrogIndex` skipping dead frogs.
- `team.weapon` is the source of truth for weapon persistence. `frog.weapon` is derived at turn start.
- A disconnected team's turns are skipped with zero delay.
- Reconnection requires claiming a disconnected team; you cannot create a new team mid-game.
- The lockstep buffer never waits for disconnected teams' inputs.
- Game over is reached when all frogs of all teams except one are dead.
