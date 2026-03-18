# Crate Before Attack — Browser Rebuild Design Spec
**Date:** 2026-03-17
**Stack:** TypeScript · Pixi.js · Rapier2D · Partykit

---

## Overview

A browser-based multiplayer 2D combat game inspired by Crate Before Attack (koalefant). Frogs swing across terrain using a grappling-hook tongue, collect weapon crates, and attack opponents in a turn-based format. Built with Pixi.js for rendering, Rapier2D for physics, and Partykit for multiplayer relay.

**MVP scope:** Core loop only — grappling hook movement, relaxed Shopper-mode combat (collect crate then attack, not hard-enforced), N-player online multiplayer (≥2, no hard cap), one map, 5 weapons, static terrain, procedural frog animation.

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
    physics.ts        # Rapier step, sync body→entity positions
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
    projectile.ts     # Projectile factory
  net/
    party.ts          # Partykit room connection, message types
    lockstep.ts       # Input buffer, tick confirmation, desync detection
  render/
    pixi-setup.ts     # Pixi app init, viewport/camera
    frog-gfx.ts       # Procedural frog graphics (limbs, eyes, tongue)
  ui/
    hud.ts            # Turn timer, health bars, weapon indicator
    lobby.ts          # Room creation/join screen
  maps/
    loader.ts         # PNG → terrain bitmap → Rapier polyline contours
party/
  server.ts           # Partykit relay server (~30 lines)
public/
  maps/               # PNG map images + JSON metadata
```

### Data Flow Per Tick

1. `input.ts` captures local keys → `InputFrame`
2. `network.ts` sends frame to Partykit, buffers incoming remote frames
3. `loop.ts` advances when all players' frames for tick N are received
4. Systems run in order: input apply → tongue → weapons → `physics.ts` (Rapier step) → turns
5. `render.ts` + `animation.ts` interpolate and draw at 60fps independent of physics tick

### Central World Type

```ts
type World = {
  frogs: Map<string, Frog>
  crates: Map<string, Crate>
  projectiles: Map<string, Projectile>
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

### Fixed-Tick Loop (`loop.ts`)

```
PHYSICS_HZ = 120
RENDER_HZ  = 60 (requestAnimationFrame)

accumulator += deltaTime
while accumulator >= PHYSICS_STEP:
    if allInputsReady(currentTick):
        applyInputs(currentTick)
        runSystems()          # tongue, weapons, turns
        rapierWorld.step()    # physics
        currentTick++
        accumulator -= PHYSICS_STEP
    else:
        break                 # stall and wait for network

renderAlpha = accumulator / PHYSICS_STEP
render(renderAlpha)           # interpolate between prev/current positions
```

The loop stalls when any player's input frame for tick N is missing — this is the lockstep guarantee.

### Determinism Contract

- No `Math.random()` in game logic — seeded PRNG (`mulberry32`) initialized from a shared seed broadcast at game start
- No `Date.now()` in simulation — tick counter only
- Rapier WASM binary pinned to exact version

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

- `fire` key: launch tongue toward `aimAngle`
- `release` key: detach tongue
- `elongate` / `contract` keys: adjust `restLength` while attached
- Swing direction: `left`/`right` inputs apply small tangential impulse while attached

### Visual Tongue

- Pixi `Graphics` polyline: frog mouth → wrap points → anchor
- Straight segments, no wobble

---

## 4. Networking (Deterministic Lockstep + Partykit)

### Room Lifecycle

- Player A creates room → Partykit assigns room ID → 6-char shareable code displayed
- Any number of additional players join via the code
- Each player broadcasts `{ t: 'ready' }` when ready
- Host broadcasts `{ t: 'start', seed, map, playerOrder }` once ≥2 players are ready
- `playerOrder` = array of all currently-ready player IDs in join order
- Non-ready players at start time are disconnected

### Message Types

```ts
type Msg =
  | { t: 'ready' }
  | { t: 'start'; seed: number; map: string; playerOrder: string[] }
  | { t: 'input'; tick: number; frame: InputFrame }
  | { t: 'ack'; tick: number }
  | { t: 'desync'; tick: number; hash: number }   // debug only
```

### InputFrame

```ts
type InputFrame = {
  left: boolean
  right: boolean
  jump: boolean
  fire: boolean
  release: boolean
  aimAngle: number     // quantized to uint16, 0–65535 mapped to 0–2π
  elongate: boolean
  contract: boolean
}
```

### Tick Buffer

- Each client maintains `inputBuffer: Map<tick, Map<playerId, InputFrame>>`
- Local input captured, stored locally, and broadcast each physics tick
- Loop only advances tick N when all `playerOrder.length` frames for tick N are present
- If a frame is late, loop stalls; "waiting..." indicator shows after 200ms stall
- Higher player counts increase stall probability — acceptable at ≤8 players

### Partykit Server (`party/server.ts`)

- Pure relay: receives a message from one connection and broadcasts to all others in the room
- No game logic, no state beyond connection list
- ~30 lines of code

---

## 5. Rendering & Procedural Frog Animation

### Pixi.js Setup

- `Application` with `antialias: false`, `resolution: devicePixelRatio`
- Single `viewport` container for camera transform — all game objects are children
- Layer order: terrain → crates → projectiles → frogs → tongue → HUD (HUD screen-space, not in viewport)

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

- Tracks weighted average of all active frogs + in-flight projectiles + tongue anchor
- Smoothly lerps toward target position each frame
- Zoom: `minZoom = viewportSize / mapSize`, `maxZoom = 2.0`
- Camera world bounds clamp to `[0, mapWidth] × [0, mapHeight]`

---

## 6. Entity State Machines

### Frog PawnState

```ts
type PawnState =
  | { t: 'Idle' }
  | { t: 'Walk' }
  | { t: 'Jump' }
  | { t: 'Flight'; hurt: boolean }
  | { t: 'Tongue'; phase: TonguePhase }
  | { t: 'Dead' }
```

State transitions are the only place velocity impulses and joint creation/removal happen.

### Crate State

```ts
type CrateState =
  | { t: 'Falling' }
  | { t: 'Landed' }
  | { t: 'Collected'; byPlayer: string }
```

Crates spawn at random positions above terrain on turn start, drop under gravity, land, and wait for pickup.

### Projectile State

```ts
type ProjectileState =
  | { t: 'Flying' }
  | { t: 'Exploded'; tick: number }
```

On `Exploded`, a circle overlay expands in Pixi for blast radius visualization, then entity is destroyed.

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

type TurnPhase = 'Moving' | 'WeaponSelected' | 'Fired'
```

### Turn Flow

1. **PlayerTurn / Moving** — active frog receives inputs, can swing/walk/jump, can pick up crate (→ `WeaponSelected`)
2. **PlayerTurn / WeaponSelected** — same movement freedom, weapon shown in HUD, fire input triggers weapon
3. **PlayerTurn / Fired** — movement locked, weapon in flight, transitions to `Retreat` when projectile resolves
4. **Retreat** — active frog moves freely for `RETREAT_TICKS` (~5s at 120Hz), no firing
5. **ResolvingPhysics** — all inputs ignored, simulation runs until bodies sleep or timeout, then next player's turn

### Turn Timer

- `ticksRemaining` counts down at 120 ticks/s
- At 0 in `PlayerTurn`: immediately transition to `Retreat`
- HUD displays `Math.ceil(ticksRemaining / 120)` seconds, turns red under 10s

### Player Rotation

- `playerOrder: string[]` from start message, any length ≥2
- Dead players skipped automatically
- Last frog standing → `GameOver`

### Crate Spawning

- One crate spawns at start of each `PlayerTurn`
- Dropped from random X position at top of map (seeded PRNG)

---

## 8. Weapons & Crates

### MVP Weapon Set

| Weapon | Behavior |
|--------|----------|
| Bazooka | Projectile affected by gravity, explodes on terrain/frog contact |
| Grenade | Arcing throw, 3s fuse, explodes on contact after fuse; countdown shown above grenade |
| Shotgun | Hitscan, 5 pellets spread, direct impulse + damage, no projectile entity |
| Dynamite | Placed at frog's feet, 5s fuse, large explosion radius |
| Golf Club | Melee, strength charged by hold duration, large directional impulse on hit frog |

### Weapon Selection

- Collecting a crate assigns a random weapon (seeded PRNG)
- One weapon per turn, shown in HUD
- `fire` input triggers weapon; behavior depends on active weapon type

### Aiming

- `aimAngle` from `InputFrame` drives a visual aim arrow on the active frog
- Bazooka/grenade use `aimAngle` for launch direction
- Golf club uses `aimAngle` for swing direction and hit arc

### Explosion System

```ts
explodeAt(pos: Vec2, radius: number, damage: number, world: World): void
```

- Pure function, no side effects outside `World`
- Iterates all frogs, computes distance, applies `impulse = direction * (1 - dist/radius) * BLAST_FORCE`
- Applies `damage = MAX_DAMAGE * (1 - dist/radius)`
- Pixi: expanding circle overlay, fades over ~20 frames

### Crate Collection

- Crate collider is `ball(12)`, dynamic
- Collision event with frog body → `Collected` transition, weapon assigned, crate entity destroyed

---

## 9. Map System

### Map Format

- PNG image: opaque pixels = solid terrain, transparent = air
- Any dimensions — the game derives all sizing from the loaded image
- Bundled maps in `public/maps/`
- Loaded via offscreen `<canvas>` pixel buffer read

### Terrain Collision

- Pixel buffer downsampled to 4px/cell for performance
- Marching squares traces bitmap into polyline contours
- Each contour → `ColliderDesc.polyline()` on fixed rigid body
- Supports caves, overhangs, enclosed spaces, multi-island layouts
- Computed once at load, never modified

### Terrain Rendering

- Original PNG displayed 1:1 as a `Sprite`
- Optional separate sky PNG at same dimensions for background layer
- Pixi world bounds set to image dimensions at load time

### Frog Spawn Points

- Candidate positions: surface points from contours with clear space above (~2 frog radii)
- Assigned via seeded PRNG, spread across full map width

### Map Metadata (`public/maps/<name>.json`)

```ts
type MapMeta = {
  name: string
  image: string
  sky?: string
  gravity?: number
  spawnRegions?: { x: number; y: number; w: number; h: number }[]
}
```

### MVP Map

- One bundled map: a closed dome/bowl shape suitable for learning the tongue mechanic
- Dimensions are whatever the PNG happens to be; camera adapts automatically

---

## 10. UI & HUD

### HUD (Screen-Space)

- Health bars for all players in a row across the top: player color, frog icon, name, HP bar
- Active player's bar highlighted
- At 8 players bars are compact but legible; above 8 may wrap or shrink (acceptable)
- Turn timer centered, turns red under 10s
- Active weapon badge bottom-right, hidden when no weapon held
- "RETREAT" banner during retreat phase
- Damage numbers: pooled `PIXI.Text` objects, float up from frogs on hit, fade over ~40 frames

### Lobby Screen

- **Create Game**: generates room, displays 6-char code + shareable link, shows player list with ready states
- **Join Game**: text input for code → connects
- Each player has a Ready toggle; colors assigned by join order from a fixed palette of 8
- Host sees "Start Game" button once ≥2 players are ready
- Non-ready players at start time are dropped

### In-Game Menus

- `ESC` → pause overlay with "Forfeit" and "Resume"
- Forfeit removes that player's frogs from play, game continues
- Game Over: winner announced, "Play Again" (same players, new seed) and "Back to Lobby"

### No Localization for MVP

English only, strings hardcoded.

---

## Tech Stack Summary

| Concern | Technology |
|---------|-----------|
| Language | TypeScript |
| Rendering | Pixi.js |
| Physics | Rapier2D (WASM) |
| Multiplayer relay | Partykit |
| Networking model | Deterministic lockstep |
| PRNG | mulberry32 (seeded) |
| Build tool | Vite |
| Runtime | Browser (desktop) |
