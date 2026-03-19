# Crate Before Attack — Comprehensive Game Report

> **Purpose:** This document is intended to serve as a complete reference such that a developer who has never played the game could recreate it from scratch.

---

## Executive Summary

**Crate Before Attack** (CBA) is an indie, browser-based, multiplayer 2D combat game developed solo by **koalefant** (Evgeny Andreeshchev). Players control **frogs** that navigate destructible terrain using a **sticky tongue as a grappling hook**, then engage opponents in **turn-based combat** reminiscent of the *Worms* franchise—specifically its community "Shopper" game mode, where collecting weapon crates before attacking is the core rule. The game is written entirely in **Rust**, compiled to **WebAssembly** for browser play, rendered via **WebGL**, and uses a custom open-source 2D physics engine called **circle2d**. It features procedural animation, destructible pixel-based terrain, multiple game modes (Shopper, Race, Training), online and local multiplayer, AI opponents, deterministic replay, and a visual scripting system under development.[^1][^2][^3]

---

## Table of Contents

1. [Game Overview & Concept](#1-game-overview--concept)
2. [Core Gameplay Mechanics](#2-core-gameplay-mechanics)
3. [Movement System: The Tongue / Grappling Hook](#3-movement-system-the-tongue--grappling-hook)
4. [Weapons & Combat](#4-weapons--combat)
5. [Game Modes](#5-game-modes)
6. [Turn Structure & Rules](#6-turn-structure--rules)
7. [AI System](#7-ai-system)
8. [Physics Engine: circle2d](#8-physics-engine-circle2d)
9. [Terrain System & Destruction](#9-terrain-system--destruction)
10. [Procedural Animation](#10-procedural-animation)
11. [Art Style & Visual Design](#11-art-style--visual-design)
12. [Audio System](#12-audio-system)
13. [Multiplayer & Networking](#13-multiplayer--networking)
14. [Camera System](#14-camera-system)
15. [User Interface & Localization](#15-user-interface--localization)
16. [Map System & Custom Maps](#16-map-system--custom-maps)
17. [Leaderboards & Ghost Racing](#17-leaderboards--ghost-racing)
18. [Visual Scripting System](#18-visual-scripting-system)
19. [Tech Stack & Architecture](#19-tech-stack--architecture)
20. [Development Timeline & Changelog](#20-development-timeline--changelog)
21. [Key Repositories & Resources](#21-key-repositories--resources)
22. [Confidence Assessment](#22-confidence-assessment)
23. [Footnotes](#23-footnotes)

---

## 1. Game Overview & Concept

Crate Before Attack is a **hybrid realtime / turn-based** multiplayer combat game. The name directly references the classic "Crate Before Attack" rule from the Worms Armageddon "Shopper" community mode, where a player must collect a weapon crate before they are allowed to attack.[^4]

**Core Premise:**
- Players control **frog characters** on a 2D map.
- Frogs use their **sticky tongue** as a grappling hook to swing across terrain.
- Weapon crates spawn on the map; players must collect them to obtain weapons.
- Players take turns: during your turn you move, collect crates, and attack.
- The objective is to eliminate all opposing frogs.

**Genre Tags:** Action, Platformer, Strategy, 2D, Grappling-Hook, Local Multiplayer, Rope, Shopper, Turn-Based, Worms.[^5]

**Platform:** Browser-based (desktop only, requires keyboard and mouse). No mobile support.[^1]

**Status:** In early development (as of late 2020). The developer acknowledges bugs and low content.[^1]

---

## 2. Core Gameplay Mechanics

### 2.1 Real-Time / Turn-Based Hybrid

The game combines **real-time physics-driven movement** with a **turn-based attack structure**:

- During your turn, you have a **turn timer** (approximately 30 seconds) to perform actions.[^6]
- Movement (swinging, walking, jumping) happens in **real time** with full physics.
- Weapon firing and combat also occur in real time during your turn window.
- After attacking, there is a **retreat phase** where you can reposition before your turn ends.[^7]
- Between turns, the game state is static; control passes to the next player.

### 2.2 Player Characters (Frogs)

- Characters are **frogs** rendered with a stylized cartoon aesthetic.
- Each frog has **health points** that decrease when hit by weapons or environmental hazards.
- Frogs have **eye animation** that tracks the closest danger (projectiles, pets/hares).[^8]
- Frogs close their eyes when another frog is climbing on them.[^9]
- Frogs recover from hurt state whenever health deduction is displayed.[^9]
- Frogs can be pushed: when stacked, pushed frogs step back towards the background to free the way.[^9]

### 2.3 Physics Simulation

- The physics engine runs at **120Hz** (120 physics steps per second).[^10]
- Rolling and sliding mechanics are implemented.[^10]
- Bodies experience gravity, friction, restitution (bounce), and constrained velocities.
- The physics are **deterministic** (critical for replay and networking), achieved through optional **fixed-point arithmetic** in the circle2d engine.[^11]

---

## 3. Movement System: The Tongue / Grappling Hook

The tongue/grappling hook ("roping") is the **defining mechanic** of the game.

### 3.1 Tongue Mechanics

- The frog shoots its **sticky tongue** to attach to terrain surfaces.
- Once attached, the frog **swings** like a pendulum from the attachment point.
- Players can **elongate or contract** the tongue to adjust swing radius.
- The frog can **release** the tongue to launch into the air, becoming a projectile following physics.
- The tongue can be **re-shot** mid-air to chain grapples (swift roping).

### 3.2 Physics of Swinging

- Velocity after releasing the tongue is **constrained to the rotation arc**, making motion less affected by tongue contraction/elongation.[^9]
- A **minimum bounce velocity** is applied when the tongue is attached horizontally, allowing vertical motion initiation.[^9]
- Swinging direction **reverses when upside-down** for intuitive controls.[^12]
- Two players can potentially swing on the same tongue/rope, requiring robust joint management.

### 3.3 Control Options

- **"Hold to Stay Attached"** option: when enabled, the tongue releases when the key is released, reducing key presses during fast motion.[^13]
- Frogs are more "bouncy" while hanging on the tongue after a September 2020 update; they lose less energy, making controls feel more energetic.[^13]
- **Jump backward** is triggered with double-enter.[^13]
- Controls require keyboard and mouse input.

---

## 4. Weapons & Combat

### 4.1 Known Weapons

The first alpha release included **"six familiar weapons"**[^10] — the exact list is not fully publicly documented, but based on devlog references, gameplay footage, and the Worms Shopper heritage, the confirmed and likely weapons include:

| Weapon | Type | Description | Source |
|--------|------|-------------|--------|
| **Bazooka** | Projectile | Wind-affected rocket with splash damage; a staple of the genre | Inferred from Worms-style gameplay[^14] |
| **Grenade** | Throwable | Timer-fused explosive that arcs over terrain | Inferred from Worms-style gameplay[^14] |
| **Shotgun** | Hitscan | Close-to-medium range multi-pellet weapon | Inferred from Worms-style gameplay[^14] |
| **Dynamite** | Placed Explosive | High-damage delayed explosion | Confirmed: orientation bugfix referenced in Alpha 4 notes[^15] |
| **Mine** | Deployed Trap | Proximity or timed detonation; affected by explosions | Confirmed: bugfix noted "mines not being affected by explosions"[^15]; graphics batching bug with large numbers of mines[^16] |
| **Golf Club** | Melee | Added July 2020; allows strong and precise melee attacks with controllable strength | Confirmed in July devlog[^8] |
| **Boxing Gloves** | Melee | Close-range attack; bugfix noted "boxing gloves not being reset at end of turn" | Confirmed in July bugfix notes[^8] |
| **Hare** | Autonomous Pet/Weapon | A controllable hare creature (similar to Worms' "Super Sheep"); procedurally animated. Can get stuck. Has detonation mechanic with retreat time | Confirmed: "Retreat time ending right after Hare detonation" bugfix; "Hare getting stuck and doing annoying sounds" bugfix; "Added hare outline" for visibility[^8] |

### 4.2 Weapon Mechanics

- Weapons are obtained by **collecting crates** that spawn on the map.
- Weapon **damage, explosion, and blast radiuses** were tweaked over development.[^8]
- Explosions interact with terrain (destructible), physics bodies, and other explosives (mines).
- Crates can be caught **mid-air** (added in August 2020).[^16]

### 4.3 Combat Flow

1. Player's turn begins.
2. Player uses tongue to move across the map.
3. Player collects a weapon crate (Shopper rules: must collect before attacking).
4. Player aims and fires the weapon.
5. After attack, a **retreat timer** starts allowing repositioning.
6. Turn ends, passes to next player.

---

## 5. Game Modes

### 5.1 Shopper Mode

The default competitive mode, named after the Worms community ruleset:
- Players must collect a weapon crate before attacking.
- Standard turn-based combat until all enemy frogs are eliminated.
- Supports both local and online multiplayer.[^10]

### 5.2 Race Mode

Added in Alpha 3 (May 2020):
- Players race through a map as fast as possible.
- **Turn Time** option allows racing on huge maps with alternating short turns.[^13]
- Originally featured AI opponents; later replaced with **online ghost** opponents.[^17]
- Supports **leaderboards** and **ghost replay** of real players.[^17]
- Zoom feature helps navigate large racing maps.[^15]

### 5.3 Training Mode (Crate Training)

Added in Alpha 3, expanded in August 2020:
- Practice movement skills before engaging other players.[^12]
- Configurable options:[^16]
  - **Start Crates**: initial number of crates on the map.
  - **Crates to Keep**: number of crates maintained by spawning new ones.
  - **Wait for First Pickup**: gives new players extra time to learn controls.
- Has its own **leaderboard**.[^17]

### 5.4 Quick Game

- Starts a quick match against an **AI opponent**.[^9]
- Serves as an easy entry point for new players.

---

## 6. Turn Structure & Rules

### 6.1 Turn Timer

- Each turn has a **time limit** (approximately 30 seconds).[^6]
- Players must plan movement, crate collection, and attack within this window.

### 6.2 Turn Phases

1. **Movement Phase**: Realtime—use tongue to traverse terrain.
2. **Collection Phase**: Pick up weapon crate(s).
3. **Attack Phase**: Fire weapon at opponents.
4. **Retreat Phase**: Post-attack movement window to reposition.

### 6.3 Frog Placement

- The **frog placement algorithm** prevents spawning in inaccessible holes.[^9]
- Improved over development to handle edge cases.

---

## 7. AI System

### 7.1 AI Architecture

The AI uses a **decision tree** architecture for navigation and combat:[^18]

- AI can play **Shopper and Training modes**.[^9]
- AI can both **attack and retreat**.[^19]
- AI uses **distance maps** for navigation—these answer the question: "What is the distance to the closest crate considering obstacles?" The gradient of such a map indicates the direction to move to reach the crate.[^20]
- AI was enabled in **racing mode** for local games.[^15]

### 7.2 Distance Maps for Navigation

The AI navigation system generates distance maps:
- A grid-based representation where each cell contains the distance to the nearest objective (crate) considering obstacle geometry.
- The gradient of this distance map provides directional guidance.
- This is essentially a **flood-fill / Dijkstra-based pathfinding** approach adapted for the continuous 2D terrain.[^20]

---

## 8. Physics Engine: circle2d

The game is powered by **circle2d**, a custom, open-source 2D physics engine written in Rust by the developer.[^21]

### 8.1 Repository

- **GitHub**: [koalefant/circle2d](https://github.com/koalefant/circle2d)[^21]
- **License**: Open source (not production-ready by author's own admission)
- **Live Demo**: https://koalefant.github.io/circle2d/

### 8.2 Supported Shapes

The engine supports only:
- **Circles** (`Shape::Circle(radius)`)
- **Distance fields / Maps** (`Shape::Map`) — used for terrain collision
- **Hollow** (`Shape::Hollow`) — non-colliding bodies[^22]

This is intentionally minimalist. All game entities (frogs, projectiles, crates) are represented as circles colliding with each other and with the terrain distance field.

### 8.3 Core Architecture

```
┌─────────────────────────────────────────────────────┐
│                      World                           │
│                                                      │
│  ┌──────────┐  ┌──────────────┐  ┌───────────────┐  │
│  │  Bodies   │  │  Spatial Hash │  │  Contacts     │  │
│  │ (SlotMap) │  │  (Grid-based) │  │  (Persistent) │  │
│  └──────────┘  └──────────────┘  └───────────────┘  │
│                                                      │
│  ┌──────────────────────┐  ┌──────────────────────┐  │
│  │  Sleeping/Islands    │  │  SDF Functions       │  │
│  │  (Contact Graph)     │  │  (Circle-Map Collide)│  │
│  └──────────────────────┘  └──────────────────────┘  │
└─────────────────────────────────────────────────────┘
```

### 8.4 Key Data Structures

**World** (`src/world.rs`)[^22]:
```rust
pub struct World {
    bodies: slotmap::SlotMap<BodyKey, Body>,
    pub active_bodies: BTreeSet<BodyKey>,
    sleeping_islands: BTreeSet<BodyKey>,
    island_roots: slotmap::SecondaryMap<BodyKey, BodyKey>,
    island_nexts: slotmap::SecondaryMap<BodyKey, BodyKey>,
    island_prevs: slotmap::SecondaryMap<BodyKey, BodyKey>,
    idle_times: slotmap::SecondaryMap<BodyKey, Real>,
    pub persistent_contacts: BTreeMap<(BodyKey, BodyKey), PersistentContact>,
    pub sleeping_contacts: BTreeMap<(BodyKey, BodyKey), PersistentContact>,
    pub spatial_hash: SpatialHash,
    pub bounce_velocity: Real,
    pub max_velocity: Real,
    pub max_angular_velocity: Real,
    pub collision_shape_flags: ShapeFlags,
}
```

**Body** (`src/world.rs`)[^22]:
```rust
pub struct Body {
    pos: Real2,
    rotation: Real,
    velocity: Real2,
    angular_velocity: Real,
    force: Real2,
    torque: Real,
    typ: BodyType,        // Static or Dynamic
    inv_mass: Real,
    inv_inertia: Real,
    friction: Real,
    restitution: Real,
    max_penetration: Real,
    shape: Shape,
    shape_flags: ShapeFlags,
    owner: Option<BodyOwner>,
}
```

### 8.5 Collision Detection

- **Circle-Circle**: Standard distance check between centers vs. sum of radii.[^22]
- **Circle-Map**: Uses **signed distance field (SDF)** evaluation. The `find_circle_contacts()` function in `src/sdf.rs` performs:
  1. Evaluate distance function at circle center.
  2. If penetrating, compute contact point via SDF normal.
  3. For deep penetration, subsample 32 directions around the circle to find all contact points using `march_inflate()`.
  4. Group contacts by normal similarity using a distance threshold.[^23]
- **Ray Marching**: `march_circle()` in `src/sdf.rs` performs sphere marching along a line segment to find the first intersection with terrain.[^23]

### 8.6 Spatial Hashing

The `SpatialHash` (`src/spatial_hash.rs`) provides broadphase collision detection:[^24]
- Grid-based spatial hash using `FxHashMap<(i32, i32), Vec<(BodyKey, ShapeFlags)>>`.
- Each body is registered in all grid cells it overlaps.
- `find_neighbours()` collects all bodies in cells overlapping a query region.
- Map bodies (terrain) are stored separately and always returned as potential colliders.

### 8.7 Contact Resolution

- Uses **persistent contacts** (`PersistentContact`) with warm starting.
- Contact points store accumulated impulses (`p_n`, `p_t`, `p_n_b`) for iterative solving.
- Each contact point computes `mass_n` (normal mass), `mass_t` (tangential mass), `bias` (position correction), and `bounce`.
- Inspired by **Box2D-Lite** by Erin Catto and **Chipmunk2D**.[^21]

### 8.8 Sleeping System

- Bodies form **islands** via contact graph (island_roots, island_nexts, island_prevs).
- Islands with low kinetic energy for sufficient `idle_times` are moved to sleeping state.
- Sleeping contacts are stored separately from active contacts.

### 8.9 Fixed-Point Arithmetic

The engine supports optional **fixed-point math** (`feature = "fixed_point"`) for deterministic simulation:[^25]

- `Fixed64` type: 32.32 fixed-point number stored as `i64`.
- `Fixed2` type: 2D vector of `Fixed64`.
- Implements all arithmetic operators, sqrt (integer square root algorithm), floor, ceil, round.
- Division uses a precise algorithm adapted from Hacker's Delight `divlu.c`.[^25]
- Based on a fragment of the **XMunkki/FixPointCS** library.[^25]
- When `fixed_point` feature is disabled, `Real = f32` and `Real2 = glam::Vec2`.

### 8.10 Dependencies

From `Cargo.toml`:[^26]
- `glam 0.9.5` — fast math library for vectors/matrices
- `slotmap 0.4.0` — slot-map data structure for entity storage
- `rustc-hash 1.1.0` — fast hash implementation (FxHash)
- `serde` / `serde_derive` (optional) — serialization
- `miniquad 0.3.0-alpha.19` (dev dependency) — minimal cross-platform graphics for examples

---

## 9. Terrain System & Destruction

### 9.1 Image-Based Terrain

- Terrain maps are loaded from **PNG images**.[^10]
- Each pixel represents solid or empty space.
- Maps can be custom user-provided PNG files (import feature since Alpha 1).[^10]
- Maps support a **sky layer** in addition to the main terrain layer, uploaded as a ZIP archive containing multiple images.[^9]

### 9.2 Collision Maps (Distance Fields)

- Terrain collision uses **signed distance fields (SDFs)**.
- Each point in the terrain has a computed distance to the nearest surface.
- Collision maps are **generated offline** for bundled levels (September 2020), improving startup times.[^13]

### 9.3 Terrain Normal Generation

The developer improved terrain normal generation in June 2020:[^27]
- **Old method**: Naive signed distance field gradient — produced unstable/noisy normals.
- **New method**: **Convex hull of local terrain fragment** generated with **Graham scan** algorithm — produces stable, predictable normals.
- Stable normals are critical for predictable physics collisions (rolling, sliding, bouncing).

### 9.4 Destructible Terrain

- Explosions from weapons modify the terrain bitmap.
- This alters the SDF and collision map in affected regions.
- Terrain destruction is a core tactical element — create passages, remove cover, or isolate opponents.

### 9.5 Memory Optimization

- PNG maps use **8-bit palette color format** quantization for faster downloads.[^13]
- Shader-based upscaling for 8-bit images avoids expanding to full color in memory.[^15]
- Example: "Pizza map went down from 1.9GB to 140MB in memory."[^15]
- Downloads are **cached in IndexedDB** in the browser for fast subsequent loads.[^13]

---

## 10. Procedural Animation

### 10.1 Frog Animation

- Frogs are **procedurally animated** rather than using pre-baked sprite animations.[^1]
- Movement, swinging, landing, and walking are all generated algorithmically in response to physics state.
- Death animation includes a playful **inflation** effect.[^28]

### 10.2 Eye Animation

Added July 2020:[^8]
- Frogs **track the closest danger** with their eyes (projectiles, hares, etc.).
- Frogs **close eyes** when another frog is climbing on them.[^9]

### 10.3 Hare Animation

The developer documented the hare's procedural animation system:[^29]
- The hare's motion is based on a **simple colliding ball** simulation.
- A **predicted landing point** (red) and **last contact point** (blue) define the pose.
- The pose is a **function of**: predicted landing point, last contact point, current position, and velocity.
- Simple decision logic determines whether a **short or long jump** is taken on each bounce.
- Despite simplicity, the result appears sophisticated.

---

## 11. Art Style & Visual Design

### 11.1 Aesthetic

- **Stylized, cartoony 2D** art with a whimsical, lighthearted tone.
- Bold shapes, simple textures, bright colors.
- Prioritizes **readability and dynamic movement** over high-detail texturing.
- Character designs are exaggerated and expressive (large eyes, stretchy tongue).

### 11.2 Map Art

- Early maps used simple programmer art / geometric shapes.
- Artist-painted maps were commissioned from freelance artists:
  - **Space map**: by Maxim Kovalenko ([illustrators.ru profile](https://illustrators.ru/users/id5585)).[^9]
  - **Ruins map**: by Kesha Astafyev ([Behance profile](https://www.behance.net/spoon_tar)).[^8]
  - **Dinosaurs map**: by Maxim Kovalenko.[^30]
  - **Dungeon map**: by Kesha Astafyev.[^16]
- Maps have a **hand-painted, illustrative** feel when artist-created.
- Multiple map layers: **main terrain layer** and **sky/background layer**.[^9]

### 11.3 Rendering Pipeline

- **WebGL**-based rendering in the browser.[^31]
- GPU performance optimized by **merging multiple render passes** (clear/sky/terrain) into a single pass — reduced frame time by 40%.[^16]
- **"Fast Map Filtering"** option improves graphics performance for big maps on older GPUs.[^13]
- Frog rendering was fixed for mobile devices (pixelation issue), though mobile is not officially supported.[^13]

---

## 12. Audio System

### 12.1 Audio Format

- Originally used **Vorbis** audio codec.
- Switched to **Opus** codec because Vorbis is not supported by Safari.[^12]

### 12.2 Known Audio Details

- Audio includes sound effects for weapons, movement, and ambient events.
- Audio volume bugs caused clipping and inaudible sounds at times (fixed June 2020).[^9]
- Rolling sound could fail to stop if game was interrupted (fixed August 2020).[^16]
- Hare could get stuck producing "annoying sounds" (fixed July 2020).[^8]
- Audio was completely non-functional on macOS initially (fixed).[^9]
- Network desynchronization could be caused by reading sound system state (fixed October 2020).[^17]

---

## 13. Multiplayer & Networking

### 13.1 Modes

- **Local hot-seat**: Multiple players on the same machine, taking turns.[^10]
- **Online multiplayer**: Play against others over the internet.[^1]
- Multiple local players can be added to an online multiplayer game.[^9]
- **Private matches**: Host a game joinable only through a secret link.[^9]

### 13.2 Deterministic Networking

The game uses **deterministic lockstep-style** networking:
- Game logic is fully deterministic (enabled by fixed-point physics).
- Only **player inputs** are transmitted between clients, not full game state.
- This enables low-bandwidth networking and supports **match observation** via deterministic replay.[^8]

### 13.3 Match Observation

Added July 2020:[^8]
- Players can **join and watch a game already in progress**.
- The observer receives all prior inputs and **replays them deterministically** to catch up to the live game state.

### 13.4 Lobby System

- In-game **chat** with text messaging.[^8][^9]
- **User list** with **country flags**.[^8]
- List of online matches shows details: map preview, game mode, joined users.[^8]
- **Map preview** when selecting a map.[^8]

### 13.5 Network Optimizations

- **Network buffer size** increased by 50% to reduce interruptions on bad connections.[^12]
- Fixes for: game not connecting in background tabs, network buffering causing accelerated playback, desync at game beginning, desync from sound system state reading.[^8][^16][^17]

---

## 14. Camera System

Enhanced in August 2020:[^16]
- Camera **tracks all action** and positions itself to keep the most important elements in frame.
- Multiple **points of interest** are tracked (shown as colored areas in debug view).
- Zoom feature available for large maps.[^15]

---

## 15. User Interface & Localization

### 15.1 Localization

As of July 2020, the game is localized in three languages:[^8]
- **English**
- **Russian**
- **Spanish**

### 15.2 UI Features

- Player selection UI supports adding multiple local players to multiplayer games.[^9]
- Map selection with preview thumbnails.[^8]
- Match detail view in lobby.[^8]
- F-keys consumed to prevent browser reload (F5).[^12]
- Browser context menu suppressed during gameplay.[^8]
- Accessibility: tagged as **High-contrast** on itch.io.[^5]

---

## 16. Map System & Custom Maps

### 16.1 Bundled Maps

Known maps include:
- **Dome** (the first and only map in Alpha 1)[^10]
- **Space** (first artist-painted map, June 2020)[^9]
- **Dinosaurs** (July 2020)[^30]
- **Ruins** (July 2020)[^8]
- **Dungeon** (August 2020, easier version of Training Box)[^16]
- Various racing maps (e.g., "Pizza")

### 16.2 Custom Map Import

- Users can import **custom PNG maps**.[^10]
- Maps can also be uploaded as **ZIP archives** containing multiple images (main + sky layer).[^9]
- 8-bit palette color quantization reduces memory and download size.[^13][^15]

---

## 17. Leaderboards & Ghost Racing

### 17.1 Leaderboards

Added October 2020:[^17]
- Available for both **Training** and **Race** modes.
- Results displayed as an **interactive histogram** where each cell corresponds to a single result.
- Carefully designed to fit various dataset sizes regardless of resolution or window size.

### 17.2 Online Ghosts

Added October 2020:[^17]
- **Quick Race** mode now pits the player against **ghosts of real players** (replacing AI opponents).
- One ghost is the player's **own best result**.
- Another ghost is a **random player of similar skill level**.

---

## 18. Visual Scripting System

The developer began work on an **in-game visual scripting system** in June 2020:[^9]
- Purpose: **player-friendly game customization** and easier automation for the developer.
- Design challenge: creating a presentation that is not as wasteful as traditional node-based scripting.
- A **Script Editor** exists (crash bug was fixed in August 2020).[^16]
- Details of the scripting language and capabilities are not publicly documented beyond these mentions.

---

## 19. Tech Stack & Architecture

### 19.1 Full Technology Stack

| Layer | Technology | Details |
|-------|-----------|---------|
| **Language** | Rust | Systems programming language; chosen for performance + safety[^3] |
| **Compilation Target** | WebAssembly (Wasm) | Compiled from Rust for browser execution[^31] |
| **Rendering** | WebGL | 2D rendering in the browser[^31] |
| **Physics** | circle2d (custom) | Open-source 2D physics engine; circular shapes + SDFs[^21] |
| **Math** | glam 0.9.5 | Fast vector/matrix math[^26] |
| **Entity Storage** | slotmap 0.4.0 | Generational arena for body management[^26] |
| **Hashing** | rustc-hash (FxHash) | Fast, non-cryptographic hash for spatial hashing[^26] |
| **Serialization** | serde / serde_derive | For game state serialization, networking[^26] |
| **Audio Codec** | Opus (formerly Vorbis) | Opus for Safari compatibility[^12] |
| **Build System** | Cargo | Rust's standard build system[^3] |
| **Client Caching** | IndexedDB | Browser-side caching of map downloads[^13] |
| **Fixed-Point Math** | Custom Fixed64 (32.32) | For deterministic simulation; based on XMunkki/FixPointCS[^25] |
| **Graphics Examples** | miniquad 0.3.0-alpha.19 | Dev dependency for running physics demos[^26] |

### 19.2 Architectural Principles

The developer discussed several architectural principles in the Rust devlog:[^3]

1. **Discriminated Unions for State Machines**: Game entities modeled as finite state machines using Rust enums:
   ```rust
   pub enum PawnState {
       Walk,
       PreJump { jump_type: JumpType },
       Jump { end_time: FixedTime },
       Rope,
       RopeLaunch,
       Flight { hurt: bool },
       Idle,
       Burst,
   }
   ```
   Each variant can carry state-specific data. Match expressions provide safe decomposition.

2. **Serde for Networking**: Rust enums used extensively for server states and protocol messages, with serde handling serialization.[^3]

3. **Multi-Crate Project Structure**: The project is split into multiple Rust crates so performance-critical code (physics, rendering, sound) can be compiled with optimizations even in debug builds.[^3]

4. **Explicit Deep Copies**: Rust's move semantics ensure deep copies are always explicit and avoidable when possible.[^3]

5. **Result<> Error Handling**: Exhaustive error handling throughout, especially in server code.[^3]

### 19.3 Performance Characteristics

- **Debug builds** can be 10–30× slower than release due to "zero-cost" abstractions (especially iterators).[^3]
- **Compile times** are significant (described as "in C++ land").[^3]
- Debug symbol generation sometimes disabled to reduce iteration time.[^3]
- GPU frame time reduced by 40% through render pass merging.[^16]

---

## 20. Development Timeline & Changelog

### Pre-Release (Early 2020)

- **~February 2020**: Development began in Rust (3 months before the first devlog post about Rust).[^3]
- **April 20, 2020**: "Inflation" — death animation experiments.[^28]
- **April 28, 2020**: Procedural hare animation showcase.[^29]

### Alpha 1 — May 3, 2020[^10]

- First public build.
- Features: first-class roping, six familiar weapons, Shopper rules, online play and local hot-seat, single map (Dome), custom PNG map import, 120Hz physics with rolling/sliding, procedural animation.

### Alpha 2 — ~May 8, 2020

- Bugfixes: crash during tongue elongation/contraction, Safari Vorbis crash (switched to Opus), collision with newly placed projectiles, random session seed.

### Alpha 3 — May 16, 2020[^12]

- **Race mode** added.
- **Crate Training** mode added.
- Crash handler for bug reporting.
- Reverse swing direction when upside-down.
- Network buffer increased 50%.

### Alpha 4 — May 24, 2020[^15]

- 8-bit PNG memory optimization (Pizza map: 1.9GB → 140MB).
- Zoom feature for large maps.
- AI enabled in racing mode.
- Bugfixes: mines/explosions interaction, mid-air jumps, dynamite orientation, turn indicators.

### May 2020 (Additional)

- AI decision tree for navigation.[^18]
- Distance maps for AI pathfinding.[^20]
- AI attack and retreat behavior.[^19]

### June 2020[^9]

- **Space map** (first artist-painted map by Maxim Kovalenko).
- Sky layer support for maps (ZIP archive upload).
- Improved AI for Shopper and Training modes.
- Quick Game option (vs AI).
- Improved frog placement algorithm.
- Frog pile escape mechanic.
- Physics improvements: minimum bounce velocity, tongue velocity constraints, better terrain normals.
- In-game chat.
- Private matches with secret links.
- Multi-local-player in online games.
- Visual scripting system started.
- Audio fixes (MacOS, volume bugs).

### July 2020[^8]

- **Golf Club** weapon.
- **Eye animation** (danger tracking).
- **Ruins** and **Dinosaurs** maps.
- **Match observation** via deterministic replay.
- Lobby improvements: chat, user list with country flags, match details.
- Map preview on selection.
- **Localization** (English, Russian, Spanish).
- Damage/explosion radius tweaks.
- Bugfixes: background tab connection, jerky water, boxing gloves reset, hare detonation retreat, network buffering, context menu, hare stuck/sounds, hare visibility.

### August 2020[^16]

- **Dungeon** map (by Kesha Astafyev).
- Training mode enhancements (Start Crates, Crates to Keep, Wait for First Pickup).
- Mid-air crate catching.
- **Intelligent camera** system.
- GPU performance: merged render passes (40% frame time reduction).
- Bugfixes: Play Again button, Script Editor crash, rolling sound, desync, mine rendering, UI scroll/clip issues.

### September 2020[^13]

- Bouncier tongue physics.
- "Hold to Stay Attached" control option.
- Race mode Turn Time option.
- Offline collision map generation.
- 8-bit palette quantization for maps.
- IndexedDB caching.
- Fast Map Filtering GPU option.
- Bugfixes: tongue reshoot direction, slide-preventing-bounce, backward jump, Safari maximize, mobile frog rendering.

### October 2020[^17]

- **Leaderboards** (histogram-based, for Training and Race).
- **Online ghosts** for Quick Race mode.
- Bugfixes: network desync from sound state, escape+debug crash, joining just-started game.

---

## 21. Key Repositories & Resources

| Resource | URL | Description |
|----------|-----|-------------|
| **Official Website** | [cratebeforeattack.com](https://cratebeforeattack.com/) | Main site with devlogs and playable game |
| **circle2d Physics Engine** | [github.com/koalefant/circle2d](https://github.com/koalefant/circle2d) | Open-source Rust 2D physics engine |
| **circle2d Live Demo** | [koalefant.github.io/circle2d/](https://koalefant.github.io/circle2d/) | Interactive browser demo |
| **itch.io Page** | [koalefant.itch.io/crate-before-attack](https://koalefant.itch.io/crate-before-attack) | Game page with devlog |
| **Game Jolt Page** | [gamejolt.com/games/crate-before-attack/498087](https://gamejolt.com/games/crate-before-attack/498087) | Game listing |
| **IndieDB Page** | [indiedb.com/games/crate-before-attack](https://www.indiedb.com/games/crate-before-attack) | Articles and news |
| **Rust Gamedev Newsletter** | Various PRs on [rust-gamedev/rust-gamedev.github.io](https://github.com/rust-gamedev/rust-gamedev.github.io) | Featured in Newsletters #10-#13 |
| **Kesha Astafyev** (artist) | [behance.net/spoon_tar](https://www.behance.net/spoon_tar) | Ruins, Dungeon maps |
| **Maxim Kovalenko** (artist) | [illustrators.ru/users/id5585](https://illustrators.ru/users/id5585) | Space, Dinosaurs maps |

---

## 22. Confidence Assessment

### High Confidence (Verified from primary sources)

- **Tech stack**: Rust, WebAssembly, WebGL, circle2d — confirmed via official devlogs and GitHub source code.
- **Physics engine internals**: Full source code of circle2d is available on GitHub; data structures, algorithms, and architecture are directly verified.
- **Fixed-point math system**: Verified from `src/fixed_math.rs` source code.
- **Game modes**: Shopper, Race, Training — confirmed across multiple devlogs.
- **Development timeline**: All changelog entries sourced directly from official devlog posts.
- **Art pipeline**: Artist credits and map names confirmed from devlogs.
- **Procedural animation**: Hare and frog animation details confirmed from official posts.
- **Deterministic replay**: Confirmed via match observation feature description.

### Medium Confidence (Inferred from strong evidence)

- **Weapon list**: Golf Club, Dynamite, Mines, Boxing Gloves, and Hare are directly confirmed from bugfix notes. Bazooka, Grenade, and Shotgun are very strongly implied by the "six familiar weapons" label and Worms Shopper heritage but not individually named in devlogs.
- **Deterministic lockstep networking**: The observation/replay system strongly implies deterministic input-based networking, but the exact network protocol is not publicly documented.
- **Terrain destruction**: Implied by the game's Worms heritage and weapon explosion mechanics, but not explicitly detailed in available devlogs.

### Low Confidence (Reasonable inference)

- **Exact control bindings**: Keyboard/mouse is confirmed, but specific key mappings are not publicly documented in the sources I found.
- **Visual scripting system details**: Only briefly mentioned; the full scope and current state are unknown.
- **Audio system details**: Sound formats are confirmed; specific sound design, music presence, or audio middleware are not documented.
- **Post-October 2020 development**: No publicly available updates were found after October 2020; the current state of the project is unknown.

---

## 23. Footnotes

[^1]: [Crate Before Attack — Official Website](https://cratebeforeattack.com/) — Main page describing the game as a multiplayer game with frogs, sticky tongue, hybrid realtime/turn-based, browser-playable, early development.

[^2]: [Crate Before Attack — itch.io](https://koalefant.itch.io/crate-before-attack) — Game listing page with devlog links.

[^3]: [Rust Experiment — CBA Devlog](https://cratebeforeattack.com/posts/20200502-rust/) — Detailed technical post about choosing Rust, covering Cargo, traits, discriminated unions (PawnState enum), macros, serde, safety/performance, compile times, debug performance, borrow checker experience.

[^4]: [Shopper — Worms Knowledge Base](https://worms2d.info/Shopper) — Defines the "Crate Before Attack" rule in the Worms Shopper community mode.

[^5]: [itch.io Game Tags](https://koalefant.itch.io/crate-before-attack/devlog/152391/improved-terrain-normal-generation) — Genre: Action, Platformer, Strategy. Tags: 2D, grappling-hook, Local multiplayer, rope, shopper, Turn-based, worms. Accessibility: High-contrast.

[^6]: [Miniplay.com — Crate Before Attack](https://www.miniplay.com/game/crate-before-attack) — References approximately 30-second turn timer.

[^7]: July Update bugfix notes reference "Retreat time ending right after Hare detonation" — confirms retreat phase mechanic.

[^8]: [July Update — CBA Devlog](https://cratebeforeattack.com/posts/20200731-july-update/) — Golf Club weapon, eye animation, Ruins/Dinosaurs maps, match observation via deterministic replay, lobby improvements (chat, flags, match details), map previews, localization (EN/RU/ES), weapon damage tweaks, bugfixes.

[^9]: [June Update — CBA Devlog](https://cratebeforeattack.com/posts/20200630-june-update/) — Space map, sky layers, improved AI (Shopper/Training), Quick Game, frog placement, frog pile escape, physics improvements (bounce velocity, tongue velocity constraint, terrain normals), chat, private matches, multi-local-player online, visual scripting, audio bugfixes.

[^10]: [First Public Build (Alpha 1) — CBA Devlog](https://cratebeforeattack.com/posts/20200503-release-alpha-1/) — Six familiar weapons, Shopper rules, online + local hot-seat, Dome map, custom PNG import, 120Hz physics, procedural animation.

[^11]: Determinism implied by match observation feature (July Update) requiring deterministic replay of inputs. Fixed-point support confirmed in circle2d source code (`feature = "fixed_point"`).

[^12]: [Alpha 3 Update — CBA Devlog](https://cratebeforeattack.com/posts/20200516-update-alpha-3/) — Race mode, Crate Training, crash handler, Opus audio (from Vorbis), reverse swing upside-down, network buffer increase.

[^13]: [September Update — CBA Devlog](https://cratebeforeattack.com/posts/20201001-september-update/) — Bouncy tongue, Hold to Stay Attached, Race Turn Time, offline collision maps, 8-bit quantization, IndexedDB caching, Fast Map Filtering, bugfixes.

[^14]: Inferred from "six familiar weapons" label in Alpha 1 and Worms Shopper heritage. Bazooka, Grenade, Shotgun are iconic Worms staples.

[^15]: [Alpha 4 Update — CBA Devlog](https://cratebeforeattack.com/posts/20200524-update-alpha-4/) — 8-bit PNG optimization (1.9GB→140MB), zoom, AI racing, bugfixes (mines/explosions, mid-air jumps, dynamite orientation, turn indicators).

[^16]: [August Update — CBA Devlog](https://cratebeforeattack.com/posts/20200831-august-update/) — Dungeon map, Training options, mid-air crate catching, intelligent camera, GPU optimization (merged passes, 40% improvement), bugfixes.

[^17]: [October Update — CBA Devlog](https://cratebeforeattack.com/posts/20201029-october-update/) — Leaderboards (histogram), online ghosts for Quick Race, bugfixes (desync from sound state, escape+debug crash, joining just-started game).

[^18]: [Decision Tree of AI — itch.io devlog](https://koalefant.itch.io/crate-before-attack/devlog/146910/decision-tree-of-ai) — AI decision tree for navigation.

[^19]: [AI Attack and Retreat — itch.io devlog](https://koalefant.itch.io/crate-before-attack/devlog/150608/work-in-progress-ai-attack-and-retreat) — AI attack and retreat behavior.

[^20]: [Distance Maps for Navigation — itch.io devlog](https://koalefant.itch.io/crate-before-attack/devlog/144887/adding-distance-maps-for-navigation) — Distance maps for AI pathfinding to nearest crate.

[^21]: [circle2d README — GitHub](https://github.com/koalefant/circle2d) — "Little physics library used for my game CrateBeforeAttack." Supports circular shapes and distance fields. Borrows from Box2D-Lite and Chipmunk2D.

[^22]: [circle2d `src/world.rs`](https://github.com/koalefant/circle2d/blob/master/src/world.rs) — World, Body, Shape, BodyDef, PersistentContact, ContactPoint structs; collision detection implementation.

[^23]: [circle2d `src/sdf.rs`](https://github.com/koalefant/circle2d/blob/master/src/sdf.rs) — sd_circle, march_circle (sphere marching), march_inflate, find_circle_contacts functions.

[^24]: [circle2d `src/spatial_hash.rs`](https://github.com/koalefant/circle2d/blob/master/src/spatial_hash.rs) — SpatialHash implementation with grid-based broadphase.

[^25]: [circle2d `src/fixed_math.rs`](https://github.com/koalefant/circle2d/blob/master/src/fixed_math.rs) — Fixed64 (32.32 fixed-point), Fixed2, all arithmetic ops, sqrt, division (Hacker's Delight divlu). Based on XMunkki/FixPointCS fragment.

[^26]: [circle2d `Cargo.toml`](https://github.com/koalefant/circle2d/blob/master/Cargo.toml) — Dependencies: glam 0.9.5, slotmap 0.4.0, rustc-hash 1.1.0, serde (optional), miniquad (dev).

[^27]: [Improved Terrain Normal Generation — itch.io devlog](https://koalefant.itch.io/crate-before-attack/devlog/152391/improved-terrain-normal-generation) — Switched from naive SDF gradient to Graham scan convex hull.

[^28]: [Inflation — CBA Devlog](https://cratebeforeattack.com/posts/20200420-inflation/) — Death animation inflation experiment.

[^29]: [Hare Animation — CBA Devlog](https://cratebeforeattack.com/posts/20200428-hare-animation/) — Procedural hare animation based on colliding ball, predicted landing point, last contact point, velocity.

[^30]: [New Map Dinosaurs — itch.io devlog](https://koalefant.itch.io/crate-before-attack/devlog/159570/new-map-dinosaurs) — Second artist-painted map.

[^31]: [Rust Gamedev Newsletter #12 — GitHub PR](https://github.com/rust-gamedev/rust-gamedev.github.io/pull/216) — Confirms Rust + WebAssembly + WebGL stack for Crate Before Attack.
