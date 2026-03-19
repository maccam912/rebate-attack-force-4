# Frog Polish Design

Polish the frog rendering from placeholder circles into cute, expressive vector-graphic frogs with characterful animations.

## 1. Body Shape — Egg Body with Belly Patch

Replace the plain `circle(0, 0, FROG_RADIUS)` in `redrawBody()` with an egg/pear-shaped path: narrower at the head, wider at the bottom, drawn via `moveTo`/`bezierCurveTo`. A lighter-tinted belly ellipse is overlaid at ~60% opacity.

Bulging eyes become ellipses positioned above the body outline, stroked with the body color so they appear to protrude from the head. Each eye gets a white highlight dot for shininess.

Body color comes from existing `frog.color`. Belly is a lighter version (blend toward white by ~40%).

## 2. Eyes — Middle Ground Expressions

Eye states, driven by `PawnState` and the existing proximity checks in `animation.ts`:

- **Idle / Walk**: Pupils track aim/threats (existing). Plus periodic **blink** every ~3-5s (random interval), eyes close for ~6 frames (squash eye ellipse to a line). Blink timer stored per-frog in `FrogGfx`, updated in `updateAnimation()`, offset by frog index so frogs don't blink in sync.
- **Scared**: When the nearest threat (already tracked via `danger`) is within 150px, pupils shrink (radius 4→2) and eye whites widen slightly. Add a distance check: `Math.hypot(danger.x - rootPos.x, danger.y - rootPos.y) < 150` — both params are already passed to `updateFrogGfx()`. Beyond 150px, use normal idle eyes.
- **Charging jump**: Half-lid overlay (filled shape in body color) covers top ~40% of each eye. Pupils shift down. Determined squint.
- **Hurt** (`Flight` with `hurt: true`): X-eyes — two crossed lines per eye. Replaces current flat-line drawing.
- **Dead**: Currently dead frogs are skipped in `animation.ts` (`if (frog.state.t === 'Dead') continue`). To show dead frogs with flat-line eyes, remove the `continue` for dead frogs and instead: skip the `gfx.root.x/y = pos` position update (keep gfx at last-set position), draw flat horizontal lines in each eye, and grey out / reduce alpha on the body. Dead frogs remain visible but inert.

All expression transitions are instant — no tweening between states.

## 3. Legs — IK Anchor Walking

Replace the sine-wave forward kinematics with inverse kinematics and foot anchoring.

### Per-frog leg state (stored in FrogGfx in `src/render/frog-gfx.ts`)

- `leftFootTarget: Vec2`, `rightFootTarget: Vec2` — world-space anchor points where each foot is planted
- `leftFootLifted: boolean`, `rightFootLifted: boolean` — whether a foot is mid-step
- `leftStepT: number`, `rightStepT: number` — lerp progress (0→1) during a step

### Ground detection for foot placement

No ray cast is needed in the rendering layer. Use a simple heuristic: the ideal foot y-position is `bodyY + THIGH + SHIN` (the full leg reach below the hip). This places feet at the natural resting length below the body. When the frog is on the ground (physics keeps the body at a consistent height above terrain), this naturally puts feet at ground level. When airborne, the feet dangle at this same offset, which looks correct because the legs splay.

### Algorithm

1. Each frame, compute ideal foot position: `(hipX + bodyX, bodyY + legReach)` where legReach = THIGH + SHIN.
2. If distance from current anchor to ideal exceeds ~18px, the foot lifts and lerps toward the new ideal over ~8 frames, tracing a small upward arc (sine curve on y during lerp for a cute hop-step).
3. Feet alternate — only one lifts at a time. If both want to move, the one further from ideal goes first.
4. When airborne (`vel.y` magnitude > 80, matching existing `airborne` check), both feet release from anchors and dangle (splay outward from body center).
5. When idle/stationary, feet stay planted — no jittering.

### Drawing

Two-segment IK from hip to foot anchor. Solve for knee position using two-bone IK (law of cosines for knee angle). Draw as quadratic bezier curves (bendy tubes) with `stroke-linecap: round`, colored a darker shade of the frog's body color. Oval pad feet as filled ellipses at the anchor point.

Note: The existing leg `Graphics` objects already use per-frame `g.clear()` — this pattern is kept. Both legs and tongue are small geometry, but legs have up to 16 `clear()` calls per frame (2 per frog) which is already working fine in the current codebase. The tongue is the same — acceptable at this scale. The sprite-segment approach for tongue is preferred purely because it matches the existing tongue rendering pattern, not because `Graphics.clear()` would be a problem.

## 4. Jump Animation — Squash & Stretch Cycle

Four phases driven by existing `PawnState` transitions. Detecting transitions requires storing `prevStateT: string` per frog in `FrogGfx` and comparing each frame.

- **Squat** (`ChargingJump`): Body compresses — width ~1.35x, height ~0.6x (matching existing code at `frog-gfx.ts:43`), ramping with charge fraction (0→1 over 60 ticks). Legs tuck inward (IK targets pull toward body center and upward). Eyes squint (half-lids).
- **Launch** (detected when `prevStateT === 'ChargingJump'` and current is `Flight`, OR when `Flight` with `vel.y < -200`): Body snaps to stretched — width ~0.7x, height ~1.4x. Legs extend downward trailing. Holds while `vel.y < -200` (strong upward velocity in screen coords where negative y = up). Eyes go wide.
- **Flight** (`vel.y >= -200`): Body eases back toward 1.0x proportions via lerp. Legs splay slightly. Eyes track normally.
- **Land** (detected when `prevStateT === 'Flight'` and current is `Idle`): Set a `landSquashTimer` on `FrogGfx` to 20 (total frames for the effect). For first 8 frames: width ~1.25x, height ~0.75x. For remaining 12 frames: spring back to 1.0x with ease-out-elastic overshoot. Feet snap to ground anchors.

Squash/stretch applied to body graphic's scale. Eye and leg positions derived from body scale so everything stays cohesive.

## 5. Tongue — Curling with Mouth Opening

### Mouth

Small arc on the body (not currently drawn). When tongue is out (`state.t === 'Tongue'`), mouth opens — filled dark ellipse/oval on the side facing the tongue direction. For `Travelling` phase, direction comes from `TonguePhase.direction`. For `Attached` phase, compute direction as `normalize(anchorPos - frogPos)`.

### Tongue rendering

Replace the `Texture.WHITE` sprite line in `render.ts`. Since PixiJS v8 has geometry caching issues with per-frame `Graphics.clear()` (the existing sprite approach was chosen to avoid this), use one of two approaches:

**Preferred: Reuse the sprite approach but with multiple segments.** Approximate the bezier curve with 3-4 short sprite segments (same `Texture.WHITE` stretched/rotated technique as current). This avoids the geometry caching issue entirely while still producing a visible curve. The tongue is thin enough that 3-4 segments reads as smooth.

**Fallback: Single persistent `Graphics` per frog.** If the sprite segmentation doesn't look good enough, use a `Graphics` object per frog (created once, cleared each frame). Since there are at most ~8 frogs and only one tongue active at a time, the performance impact of a single `Graphics.clear()` per frame is negligible.

- **Travelling**: Curve from mouth to tip, slight perpendicular offset at midpoint for natural arc. Pink (`0xff6688`), width ~3.5px.
- **Attached**: Midpoint sags downward based on slack (rope length vs actual distance). Curve shifts naturally as frog swings.
- **Retract** (mouse released): Store a `tongueRetractTimer: number` and `tongueRetractFrom: Vec2` in `FrogGfx`. When tongue detaches, set timer to 6 and save the last tip position. Each frame, lerp the visual tip back toward the mouth with bezier curling inward. Purely visual — physics joint detaches immediately.

### Tip

Small filled circle (~4px radius, slightly darker pink) at the end for a rounded "sticky" look.

## Files to modify

- `src/render/frog-gfx.ts` — body shape, eye expressions, leg IK drawing, squash/stretch. Extend `FrogGfx` type with leg state, blink timer, land-squash timer, previous state, tongue retract timer. Main work.
- `src/systems/animation.ts` — pass additional state for expressions (no new params needed for scared — computed from existing `danger` and `rootPos`). Remove dead-frog skip to enable dead rendering. Update blink timers. Detect state transitions for land-squash.
- `src/systems/render.ts` — tongue bezier/segmented rendering (replace single sprite lines), mouth drawing.
- `src/entities/frog.ts` — reference for `FROG_RADIUS`, `PawnState` transitions. May need to ensure `transitionPawn` handles dead frog visibility.

## Out of scope

- Particle effects (dust, speed lines)
- Sound effects
- Different body shapes per player
- Facial animation tweening (transitions are instant)
