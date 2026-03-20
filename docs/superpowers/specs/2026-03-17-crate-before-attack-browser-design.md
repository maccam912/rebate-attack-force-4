# Rebate Attack Force 4 — Browser Rebuild Design Spec
**Date:** 2026-03-17
**Stack:** TypeScript · Pixi.js · Rapier2D · Partykit

---

## Overview

A browser-based multiplayer 2D combat game inspired by Crate Before Attack (koalefant). Frogs swing across terrain using a grappling-hook tongue, collect weapon crates, and attack opponents in a turn-based format. Built with Pixi.js for rendering, Rapier2D for physics, and Partykit for multiplayer relay.

**MVP scope:** Core loop only — grappling hook movement, N-player online multiplayer (≥2, no hard cap), one map, 5 weapons, static terrain, procedural frog animation.

**Shopper rule:** Weapons are obtained only from crates — there is no other weapon source. This naturally enforces the collect-before-attack flow without additional UI gates or penalties. If a player's turn expires before collecting a crate, they transition directly to Retreat with no weapon fired.

---

## 1. Architecture Overview

### Directory Structure

```
src/
  core/
    world.ts          # Central World struct: entities, physics, turn state
    loop.ts           # Fixed-tick scheduler (120Hz physics, 60fps render)
    types.ts          # Shared entity/component types
  systems/
    physics.ts        # Rapier step, collision event drain, sync body→entity positions
    input.ts          # Local input capture → InputFrame
    network.ts        # Partykit client, input broadcast/receive, tick buffer
    tongue.ts         # Grappling hook joint logic
    weapons.ts        # Projectile creation, explosion, crate spawning
    turns.ts          # Turn timer, phase transitions, player rotation
    render.ts         # Pixi scene graph sync from entity state
    animation.ts      # Procedural frog limb/eye animation
  entities/
    frog.ts           # Frog factory + PawnState machine
    crate.ts          # Weapon crate factory
    projectile.ts     # Projectile factory (Bazooka, Grenade)
    dynamite.ts       # Dynamite entity (placed, timed fuse)
  net/
    party.ts          # Partykit room connection, message types
    lockstep.ts       # Input buffer, stall/disconnect handling
  render/
    pixi-setup.ts     # Pixi app init, viewport/camera
    frog-gfx.ts       # Procedural frog graphics (limbs, eyes, tongue)
  ui/
    hud.ts            # Turn timer, health bars, weapon indicator
    lobby.ts          # Room creation/join screen
  maps/
    loader.ts         # PNG → terrain bitmap → Rapier polyline contours
party/
  server.ts           # Partykit relay server with host enforcement (~50 lines)
public/
  maps/               # PNG map images + JSON metadata
```

### Data Flow Per Tick

1. `input.ts` captures local keys → `InputFrame`
2. `network.ts` sends frame to Partykit, buffers incoming remote frames
3. `loop.ts` advances when all players' frames for tick N are received (or drops timed-out players)
4. Systems run in order: input apply → tongue → weapons → `physics.ts` (Rapier step → drain collision events → handleCollisions) → turns
5. `render.ts` + `animation.ts` interpolate and draw at 60fps independent of physics tick

### Central World Type

```ts
type World = {
  frogs: Map<string, Frog>
  crates: Map<string, Crate>
  projectiles: Map<string, Projectile>
  dynamites: Map<string, Dynamite>
  rapier: RAPIER.World
  pixi: PIXI.Application
  prng: () => number        // seeded mulberry32
  tick: number
  turnState: TurnState
}
```

All systems receive `World` as their only argument — no globals.

---

## 2. Physics & Game Loop

### Rapier2D Setup

- Gravity: `(0, 9.8)` scaled to feel right for frog mass (per-map override available)
- Physics runs at **120Hz** fixed timestep (`1/120s`)
- Frog/projectile/crate colliders: `ColliderDesc.ball(radius)` — circles only
- Terrain: `ColliderDesc.polyline()` on fixed rigid bodies (from marching squares contours)
- Rapier WASM binary pinned to exact version in `package.json`
- SIMD disabled in Rapier WASM build for cross-browser determinism
- Collision events enabled: `new RAPIER.EventQueue(true)` passed to each `rapierWorld.step()`

### Fixed-Tick Loop (`loop.ts`)

```
PHYSICS_HZ = 120
RENDER_HZ  = 60 (requestAnimationFrame)

accumulator += deltaTime
while accumulator >= PHYSICS_STEP:
    if allInputsReady(currentTick):
        applyInputs(currentTick)
        runSystems()                    # tongue, weapons, turns
        rapierWorld.step(eventQueue)    # physics
        handleCollisions(eventQueue, world)
        currentTick++
        accumulator -= PHYSICS_STEP
    else:
        checkStallTimeout(currentTick, world)
        break

renderAlpha = accumulator / PHYSICS_STEP
render(renderAlpha)
```

### Determinism Contract

- No `Math.random()` in game logic — seeded PRNG (`mulberry32`) initialized from a shared seed broadcast at game start
- No `Date.now()` in simulation — tick counter only
- Rapier WASM binary pinned to exact version
- Marching squares uses **integer arithmetic only**: pixel values are uint8 (solid = alpha > 127, empty otherwise), all contour vertex coordinates are integer pixel indices multiplied by cell size (4). No floating-point path in terrain generation, ensuring identical collider geometry across all clients loading the same PNG.

---

## 3. Grappling Hook (Tongue)

### Tongue Tip as Travelling Projectile

- The tongue tip is a position (not a physics body) that advances at `TONGUE_SPEED` each tick along the aim vector
- Each tick, a short ray cast checks for terrain hit between last tip position and new tip position
- On hit: attach. If tip exceeds `MAX_TONGUE_LENGTH` with no hit: miss, retract, return to Idle
- A moving target (frog) can dodge a tongue mid-flight

### Bungee Snap on Attach

- At attach time: `restLength = hitDistance * BUNGEE_FACTOR` (e.g. `1.3`) — slightly longer than actual distance
- Each tick while attached, `restLength` moves toward `hitDistance` at a spring rate — gives a snapping-back feel
- After snap completes, normal elongate/contract controls take over

### Rope Wrapping

- The rope is a stack of **wrap points** (terrain contact points), with the original anchor at the bottom
- Each tick, ray cast from frog to top wrap point. If terrain intersects, push a new wrap point at the intersection
- Each tick, check if ray from frog to second-from-top wrap point is clear — if so, pop the top wrap point
- The Rapier joint is always recreated between frog and the **top wrap point**; `restLength` = total rope length minus consumed segments
- Prevents the frog from ever being pulled into a concave terrain pocket

### Tongue State Machine

```ts
type TonguePhase =
  | { t: 'Idle' }
  | { t: 'Travelling'; tipPos: Vec2; direction: Vec2 }
  | { t: 'Attached'; anchorPos: Vec2; restLength: number; wrapPoints: Vec2[] }
```

### Controls

- `fire` key: launch tongue toward `aimAngle` (only when `PawnState` is not `Dead`)
- `release` key: detach tongue → frog enters `Flight`
- `elongate` / `contract` keys: adjust `restLength` while `Attached`
- Swing direction: `left`/`right` inputs apply small tangential impulse while `Attached`

### Visual Tongue

- Pixi `Graphics` polyline: frog mouth → wrap points → anchor
- Straight segments, no wobble

---

## 4. Networking (Deterministic Lockstep + Partykit)

### Host Identity

- The **host** is the first connection to the Partykit room (Player A who created it)
- The Partykit server stores `hostConnectionId` on the first `onConnect` event
- On each new connection, the server sends `{ t: 'welcome', hostId: string, yourId: string }` to the new joiner so every client knows who the host is
- The server only relays a `start` or `restart` message if it originates from the host connection; messages of those types from non-host connections are silently dropped

### Room Lifecycle

- Player A creates room → Partykit assigns room ID → 6-char shareable code displayed
- Any number of additional players join via the code; each receives a `welcome` message
- Each player broadcasts `{ t: 'ready', name: string }` when ready
- Host broadcasts `{ t: 'start', seed, map, playerOrder }` once ≥2 players are ready
- `playerOrder` = array of all currently-ready player IDs in join order
- Non-ready players at start time are disconnected by the server

### Message Types

```ts
type Msg =
  | { t: 'welcome'; hostId: string; yourId: string }
  | { t: 'ready'; name: string }
  | { t: 'start'; seed: number; map: string; playerOrder: string[] }
  | { t: 'input'; tick: number; frame: InputFrame }
  | { t: 'restart'; seed: number }        // host only; same playerOrder, new seed
  | { t: 'desync'; tick: number; hash: number }
    // debug only; hash = FNV-1a uint32 of all frog positions + velocities quantized to integer pixels
```

### InputFrame

```ts
type InputFrame = {
  left: boolean
  right: boolean
  jump: boolean
  fire: boolean
  release: boolean
  aimAngle: number     // uint16: encode = Math.round(angle / (2π) * 65536) % 65536; decode = (encoded / 65536) * 2π
  elongate: boolean
  contract: boolean
  forfeit: boolean     // one-tick signal: if true, frog is killed deterministically in sim
}
```

### Tick Buffer & Disconnect Handling

- Each client maintains `inputBuffer: Map<tick, Map<playerId, InputFrame>>`
- Local input captured, stored locally, and broadcast each physics tick
- Loop only advances tick N when all `playerOrder.length` frames for tick N are present
- If a frame is late, the loop stalls; "waiting..." indicator shows after 200ms
- **Disconnect timeout:** If a stall exceeds `STALL_TIMEOUT_TICKS = 360` (3 seconds at 120Hz), the missing player(s) are removed from `playerOrder` and their frogs are killed. Simulation resumes. If ≤1 player remains, `GameOver` is triggered.
- **Play Again with disconnected player:** The Partykit server tracks live connections. When the host broadcasts `{ t: 'restart' }`, the server filters `playerOrder` to only currently-connected clients before relaying, preventing stalls from ghost players.

### Partykit Server (`party/server.ts`)

- Stores `hostConnectionId` (first connection to the room)
- Relays all messages to all other connections in the room, except:
  - `start` and `restart` messages from non-host connections are dropped
- ~50 lines of code

### Play Again Flow

- On the Game Over screen, host clicks "Play Again"
- Host generates a new seed via `crypto.getRandomValues()` and broadcasts `{ t: 'restart', seed: newSeed }`
- All clients re-initialize the `World` with the same `playerOrder` and new seed, without reconnecting

---

## 5. Rendering & Procedural Frog Animation

### Pixi.js Setup

- `Application` with `antialias: false`, `resolution: devicePixelRatio`
- Single `viewport` container for camera transform — all game objects are children
- Layer order: terrain → crates → projectiles → dynamites → frogs → tongue → HUD (HUD screen-space, not in viewport)

### Procedural Frog (`frog-gfx.ts`)

```
FrogContainer
  ├── body         Graphics circle — squash/stretch based on velocity
  ├── leftEye      Graphics (white circle + pupil)
  ├── rightEye     Graphics (white circle + pupil)
  ├── leftLeg      Graphics line (2-bone IK chain, foot targets terrain)
  ├── rightLeg     Graphics line (2-bone IK chain, foot targets terrain)
  └── tongue       Graphics line (shared with tongue system)
```

### Body Squash/Stretch

- Airborne: stretch along velocity direction, `scaleY = 1 - speed*K`, `scaleX = 1 + speed*K`
- Landing: squash spike on contact tick, recover over ~8 frames with a spring
- Death: inflate uniformly over ~30 frames then pop

### Eye Tracking

- Pupil offset: `normalize(nearestDanger - eyePos) * PUPIL_RADIUS`
- `nearestDanger` = closest projectile or enemy frog, fallback to aim direction
- Eyes close (eyelid drawn, pupil hidden) during hurt state

### Leg IK

- 2-bone chain per leg: thigh + shin; hip fixed relative to frog body center
- Foot target: short downward ray from hip; plants on terrain hit, dangles when airborne
- Foot position lerps toward target at rate proportional to frog speed
- When swinging, legs dangle following pendulum offset from body rotation

### Camera (`pixi-setup.ts`)

- Tracks weighted average of all active frogs + in-flight projectiles + tongue anchors (extracted from each frog's `TonguePhase.Attached.anchorPos` where present)
- Smoothly lerps toward target position each frame
- Zoom: `minZoom = viewportSize / mapSize`, `maxZoom = 2.0`
- Camera world bounds clamp to `[0, mapWidth] × [0, mapHeight]`

---

## 6. Entity State Machines

### Frog PawnState

```ts
type PawnState =
  | { t: 'Idle' }           // grounded, no movement input
  | { t: 'Walk' }           // grounded, horizontal input
  | { t: 'Jump' }           // just jumped, brief pre-flight state
  | { t: 'Flight'; hurt: boolean }   // airborne, no tongue
  | { t: 'Tongue'; phase: TonguePhase }  // tongue active (any sub-phase)
  | { t: 'Dead' }
```

**Transition table:**

| From | Event | To |
|------|-------|----|
| Idle / Walk | jump input | Jump |
| Idle / Walk | fire tongue input | Tongue(Travelling) |
| Idle / Walk | no ground contact | Flight(hurt=false) |
| Jump | (immediate next tick) | Flight(hurt=false) |
| Flight | ground contact | Idle |
| Flight | fire tongue input | Tongue(Travelling) |
| Tongue(Travelling) | terrain hit | Tongue(Attached) — joint created |
| Tongue(Travelling) | max length exceeded | Flight(hurt=false) |
| Tongue(Attached) | release input | Flight(hurt=false) — joint destroyed |
| Tongue(Attached) | frog hits terrain | Tongue(Attached) — continues swinging |
| Any (except Dead) | hp reaches 0 | Dead — Rapier body removed |
| Dead | — | (terminal) |

Velocity impulses and joint creation/removal happen **only** at transition points, not inside state update logic.

### Crate State

```ts
type CrateState =
  | { t: 'Falling' }
  | { t: 'Landed' }
  | { t: 'Collected'; byPlayer: string }
```

### Projectile State (Bazooka, Grenade)

```ts
type ProjectileState =
  | { t: 'Flying'; fuseRemaining: number | null }
    // fuseRemaining: null = no fuse (Bazooka explodes on contact always)
    // fuseRemaining: number = ticks until fuse expires; contact only triggers explosion when fuseRemaining <= 0
  | { t: 'Exploded'; tick: number }
```

- **Bazooka**: `fuseRemaining: null` — explodes on any terrain or frog contact
- **Grenade**: `fuseRemaining: 360` (3s at 120Hz) — bounces off terrain and frogs until fuse hits 0, then explodes on next contact or immediately when counter reaches 0

**Fuse tick-down (weapons system, every tick):** For every `Flying` projectile where `fuseRemaining !== null`, decrement `fuseRemaining` by 1. If it reaches 0, call `explodeAt()` immediately and transition to `Exploded` — this happens regardless of whether any collision event fires that tick. The collision event handler only checks armed grenades (fuseRemaining <= 0) as an additional trigger; the unconditional tick-down is the primary expiry mechanism.

### Dynamite Entity (separate from Projectile)

```ts
type DynamiteState =
  | { t: 'Placed'; fuseRemaining: number }   // 600 ticks = 5s
  | { t: 'Exploded'; tick: number }
```

- Placed at the active frog's feet when fired; the frog's Rapier body is unaffected
- Static collider (does not move after placement)
- Explodes when `fuseRemaining` reaches 0; fuse countdown displayed above it

### Collision Event Handling

`physics.ts` drains Rapier's event queue after each step via `eventQueue.drainCollisionEvents()`. Events are passed to `handleCollisions(events, world)` which runs immediately after the step in the systems pipeline. Processing order within one tick:

1. Crate-frog contacts → crate `Collected`, weapon assigned to frog
2. Projectile-terrain contacts → check fuse; if armed, `Exploded`, call `explodeAt()`
3. Projectile-frog contacts → same fuse check as above
4. If a frog is killed mid-tick (hp → 0), all subsequent events involving that frog are skipped

---

## 7. Turn Structure

### TurnState

```ts
type TurnState =
  | { t: 'WaitingForInputs' }
  | { t: 'PlayerTurn'; playerId: string; ticksRemaining: number; phase: TurnPhase }
  | { t: 'Retreat'; playerId: string; ticksRemaining: number }
  | { t: 'ResolvingPhysics'; ticksRemaining: number }
  | { t: 'GameOver'; winner: string }

type TurnPhase =
  | { t: 'Moving' }
  | { t: 'WeaponSelected'; weapon: WeaponType; chargeFrames: number }
    // chargeFrames: incremented each tick while active player's InputFrame has fire === true
    // reset to 0 when fire is released; used by Golf Club for resolveAtTick calculation
  | { t: 'Fired'; resolveAtTick: number | null }
    // resolveAtTick: tick at which Fired → Retreat transition occurs
```

### Turn Flow

1. **PlayerTurn / Moving** — active frog receives all inputs, can swing/walk/jump. Crate pickup (collision event) → `WeaponSelected`.
2. **PlayerTurn / WeaponSelected** — same movement freedom, weapon shown in HUD. `fire` input → `Fired`.
3. **PlayerTurn / Fired** — movement locked. `resolveAtTick: number | null` is set at fire time:
   - Bazooka/Grenade: `resolveAtTick = null` at fire time (waiting for projectile). When the projectile transitions to `Exploded`, `handleCollisions` sets `resolveAtTick = currentTick` directly on `TurnState`. The turns system transitions to `Retreat` when `resolveAtTick !== null && tick >= resolveAtTick`.
   - Shotgun: `resolveAtTick = currentTick + 5` (muzzle flash duration)
   - Golf Club: `resolveAtTick = currentTick + min(chargeFrames, MAX_GOLF_CHARGE_TICKS) + 10` (swing animation). `MAX_GOLF_CHARGE_TICKS = 120` (1s). Turn timer expiry during charge fires at accumulated charge.
   - Dynamite: `resolveAtTick = currentTick + 5` (placement animation; fuse continues independently)
   - When `resolveAtTick !== null && tick >= resolveAtTick` → transition to `Retreat`
4. **Retreat** — active frog moves freely for `RETREAT_TICKS` (~600 ticks = 5s), no firing.
5. **ResolvingPhysics** — all inputs ignored. Each tick: iterate all dynamic Rapier bodies via `rapierWorld.forEachRigidBody()`; if all return `body.isSleeping() === true`, or if `MAX_RESOLVE_TICKS = 480` (4s) have elapsed, transition to the next player's turn.

**Turn timer expiry in `Moving` or `WeaponSelected`:** if `ticksRemaining` hits 0 before firing, transition directly to `Retreat` (no weapon fired).

### Turn Timer

- `ticksRemaining` counts down at 120 ticks/s
- HUD displays `Math.ceil(ticksRemaining / 120)` seconds, turns red under 10s

### Player Rotation

- `playerOrder: string[]` from start message, any length ≥2
- Dead and disconnected players are skipped automatically
- Last frog standing → `GameOver`

### Forfeit

- A player forfeits by sending an `InputFrame` with `forfeit: true`
- The turns system checks `forfeit` on the active player's frame each tick; if true, the frog transitions to `Dead` immediately (same as hp reaching 0)
- `forfeit` on a non-active player's frame is ignored
- This keeps forfeit deterministic within the lockstep sim — no out-of-band message needed

### Crate Spawning

- One crate spawns at start of each `PlayerTurn`, always, regardless of any uncollected crates already on the map — multiple crates can accumulate
- Dropped from random X position at top of map (seeded PRNG)

---

## 8. Weapons & Crates

### MVP Weapon Set

| Weapon | Entity type | Behavior |
|--------|-------------|----------|
| Bazooka | Projectile | Dynamic body, gravity-affected, explodes on any contact (`fuseRemaining: null`) |
| Grenade | Projectile | Dynamic body, bounces; explodes on contact only after 3s fuse (`fuseRemaining: 360`) or immediately when fuse hits 0 |
| Shotgun | None (hitscan) | 5 ray casts in a spread from frog position; each hit frog receives impulse + damage; `resolveAtTick = tick + 5` |
| Dynamite | Dynamite | Placed at frog's feet, static, 5s fuse; `resolveAtTick = tick + 5` for turn purposes |
| Golf Club | None (melee) | Single ray cast in swing arc; hit frog receives large impulse proportional to charge duration; `resolveAtTick = tick + chargeFrames + 10` |

### Weapon Selection

- Collecting a crate assigns a random weapon (seeded PRNG) from the table above
- One weapon per turn, shown in HUD badge
- If turn expires before collecting a crate, no weapon is available and `fire` does nothing

### Aiming

- `aimAngle` drives a visual aim arrow on the active frog during `Moving` and `WeaponSelected` phases
- Bazooka/Grenade: `aimAngle` sets launch direction
- Shotgun: `aimAngle` sets the center of the pellet spread
- Golf Club: `aimAngle` determines swing arc center; charge time set by hold duration of `fire` input (tracked as tick count)
- Dynamite: no aim, placed at feet

### Explosion System

```ts
explodeAt(pos: Vec2, radius: number, damage: number, world: World): void
```

- Pure function, no side effects outside `World`
- Iterates all living frogs, computes distance
- `impulse = direction * (1 - dist/radius) * BLAST_FORCE` (zero effect beyond radius)
- `damage = MAX_DAMAGE * (1 - dist/radius)`
- Pixi: expanding circle overlay, fades over ~20 frames

### Crate Collection

- Crate collider: `ball(12)`, dynamic
- Collision event with frog body: collection only triggers if `turnState.t === 'PlayerTurn'` AND the frog is the active player AND `phase.t === 'Moving' || phase.t === 'WeaponSelected'` → `Collected`, weapon assigned, crate destroyed
- All other frog-crate collisions (non-active player, Retreat phase, ResolvingPhysics) → ignored; crate remains on map

---

## 9. Map System

### Map Format

- PNG image: opaque pixels (alpha > 127) = solid terrain, transparent = air
- Any dimensions — the game derives all sizing from the loaded image
- Bundled maps in `public/maps/`
- Loaded via offscreen `<canvas>` pixel buffer read

### Terrain Collision (Deterministic)

- Pixel buffer downsampled to 4px/cell: a cell is solid if any of its 4×4 pixels are solid (integer majority check, no floating point)
- Marching squares traces the binary grid into polyline contours using **integer arithmetic only** — all vertex coordinates are `cellIndex * 4` (integer pixel coordinates)
- Each contour → `ColliderDesc.polyline()` on a fixed rigid body
- Identical PNG → identical contours → identical colliders on all clients
- Computed once at load, never modified

### Terrain Rendering

- Original PNG displayed 1:1 as a `Sprite`
- Optional separate sky PNG at same dimensions for background layer
- Pixi world bounds set to image dimensions at load time

### Frog Spawn Points

- Candidate positions: surface points from contours with clear space of ≥3 frog radii above
- Computed at runtime (not pre-baked into map JSON)
- Assigned via seeded PRNG, spread across full map width
- **Minimum requirement:** if fewer valid candidates exist than `playerOrder.length`, remaining players reuse candidates with a small PRNG offset to avoid exact overlap. The map is not considered invalid.

### Map Metadata (`public/maps/<name>.json`)

```ts
type MapMeta = {
  name: string
  image: string
  sky?: string
  gravity?: number      // per-map gravity override, defaults to 9.8
  spawnRegions?: { x: number; y: number; w: number; h: number }[]  // optional hints for spawn candidate search
}
```

### MVP Map

- One bundled map: a closed dome/bowl shape suitable for learning the tongue mechanic
- Dimensions are whatever the PNG happens to be; camera adapts automatically

---

## 10. UI & HUD

### HUD (Screen-Space)

- Health bars for all players in a row across the top: player color swatch, name, HP bar
- Active player's bar highlighted with a border
- At 8 players bars are compact but legible; above 8 they wrap to a second row (acceptable)
- Turn timer centered, turns red under 10s
- Active weapon badge bottom-right, hidden during `Moving` phase; visible during `WeaponSelected` and `Fired` phases
- "RETREAT" banner during Retreat phase
- Damage numbers: pooled `PIXI.Text` objects, float up from frogs on hit, fade over ~40 frames

### Player Colors

- 8-color fixed palette assigned by join order: `palette[joinIndex % 8]`
- For player index ≥8, the palette cycles with a slightly reduced brightness: `Math.floor(joinIndex / 8)` steps darker
- Acceptable visual jank above 8 players

### Lobby Screen

- **Create Game**: generates room, displays 6-char code + shareable link, shows player list with ready states and colors
- **Join Game**: text input for code → connects, receives `welcome` message
- Each player has a Ready toggle
- Host sees "Start Game" button once ≥2 players are ready
- Non-ready players at start time are dropped by the server

### In-Game Menus

- `ESC` → pause overlay with "Forfeit" and "Resume"
- Forfeit kills that player's frog; game continues with remaining players
- Game Over: winner announced, "Play Again" (host generates new seed, broadcasts `restart`) and "Back to Lobby"

### No Localization for MVP

English only, strings hardcoded.

---

## Tech Stack Summary

| Concern | Technology |
|---------|-----------|
| Language | TypeScript |
| Rendering | Pixi.js |
| Physics | Rapier2D (WASM, SIMD disabled) |
| Multiplayer relay | Partykit |
| Networking model | Deterministic lockstep |
| PRNG | mulberry32 (seeded) |
| Build tool | Vite |
| Runtime | Browser (desktop) |
