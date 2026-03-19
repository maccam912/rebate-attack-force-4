# Frog Polish Design

Polish the frog rendering from placeholder circles into cute, expressive vector-graphic frogs with characterful animations.

## 1. Body Shape — Egg Body with Belly Patch

Replace the plain `circle(0, 0, FROG_RADIUS)` in `redrawBody()` with an egg/pear-shaped path: narrower at the head, wider at the bottom, drawn via `moveTo`/`bezierCurveTo`. A lighter-tinted belly ellipse is overlaid at ~60% opacity.

Bulging eyes become ellipses positioned above the body outline, stroked with the body color so they appear to protrude from the head. Each eye gets a white highlight dot for shininess.

Body color comes from existing `frog.color`. Belly is a lighter version (blend toward white by ~40%).

## 2. Eyes — Middle Ground Expressions

Eye states, driven by `PawnState` and the existing proximity checks in `animation.ts`:

- **Idle**: Pupils track aim/threats (existing). Plus periodic **blink** every ~3-5s (random interval), eyes close for ~6 frames (squash eye ellipse to a line). Blink timer per-frog, offset by frog index so they don't sync.
- **Scared**: When a projectile is within ~150px, pupils shrink (radius 4→2) and eye whites widen slightly. Uses the existing `danger` proximity check with a distance threshold.
- **Charging jump**: Half-lid overlay (filled shape in body color) covers top ~40% of each eye. Pupils shift down. Determined squint.
- **Hurt**: X-eyes — two crossed lines per eye. Replaces current flat-line `closed` drawing.
- **Dead**: Flat horizontal lines in each eye (current behavior, kept as-is).

All expression transitions are instant — no tweening between states.

## 3. Legs — IK Anchor Walking

Replace the sine-wave forward kinematics with inverse kinematics and foot anchoring.

### Per-frog leg state (stored alongside FrogGfx)

- `leftFootTarget: Vec2`, `rightFootTarget: Vec2` — world-space anchor points where each foot is planted
- `leftFootLifted: boolean`, `rightFootLifted: boolean` — whether a foot is mid-step

### Algorithm

1. Each frame, compute ideal foot position: directly below hip at ground level (hip x + body x, body y + leg reach).
2. If distance from current anchor to ideal exceeds ~18px, the foot lifts and lerps toward the new ideal over ~8 frames, tracing a small upward arc (sine curve on y during lerp for a cute hop-step).
3. Feet alternate — only one lifts at a time. If both want to move, the one further from ideal goes first.
4. When airborne, both feet release from anchors and dangle (splay outward from body center).
5. When idle/stationary, feet stay planted — no jittering.

### Drawing

Two-segment IK from hip to foot anchor. Solve for knee position using two-bone IK (law of cosines for knee angle). Draw as quadratic bezier curves (bendy tubes) with `stroke-linecap: round`, colored a darker shade of the frog's body color. Oval pad feet as filled ellipses at the anchor point.

## 4. Jump Animation — Squash & Stretch Cycle

Four phases driven by existing `PawnState` transitions:

- **Squat** (`ChargingJump`): Body compresses — width ~1.35x, height ~0.6x, ramping with charge fraction (0→1 over 60 ticks). Legs tuck inward (IK targets pull toward body center and upward). Eyes squint (half-lids).
- **Launch** (transition `ChargingJump` → `Flight`): Body snaps to stretched — width ~0.7x, height ~1.4x. Legs extend downward trailing. Holds while vertical velocity is strongly negative. Eyes go wide.
- **Flight** (low vertical velocity): Body eases back toward 1.0x proportions. Legs splay slightly. Eyes track normally.
- **Land** (transition `Flight` → `Idle` via `groundContact`): Brief re-squash — width ~1.25x, height ~0.75x for ~8 frames, then spring back to 1.0x with ease-out-elastic overshoot (~12 frames total). Feet snap to ground anchors. This is a purely visual timer on the gfx side, not a new game state.

Squash/stretch applied to body graphic's scale. Eye and leg positions derived from body scale so everything stays cohesive.

## 5. Tongue — Curling with Mouth Opening

### Mouth

Small arc on the body (not currently drawn). When tongue is out (`state.t === 'Tongue'`), mouth opens — filled dark ellipse/oval on the side facing the tongue direction, sized proportional to tongue state.

### Tongue rendering

Replace the `Texture.WHITE` sprite line with a quadratic bezier curve drawn via `Graphics`:

- **Travelling**: Control point = midpoint of mouth→tip, offset perpendicular by a small oscillating amount for a natural curve. Pink (`0xff6688`), stroke width ~3.5px, rounded cap.
- **Attached**: Control point sags downward based on slack (rope length vs actual distance). Curve shifts naturally as frog swings.
- **Retract** (mouse released): Tongue tip lerps back toward mouth over ~6 frames with bezier curling inward. Purely visual — physics joint detaches immediately, tongue graphic lingers briefly.

### Tip

Small filled circle (~4px radius, slightly darker pink) at the end for a rounded "sticky" look.

## Files to modify

- `src/render/frog-gfx.ts` — body shape, eye expressions, leg IK drawing, squash/stretch. Main work.
- `src/systems/animation.ts` — pass additional state for expressions (danger distance, blink timer), land-squash visual timer.
- `src/systems/render.ts` — tongue bezier rendering (replace sprite lines with Graphics curves), mouth drawing.
- `src/core/types.ts` — potentially extend `FrogGfx` type with leg state, blink timer, land-squash timer.

## Out of scope

- Particle effects (dust, speed lines)
- Sound effects
- Different body shapes per player
- Facial animation tweening (transitions are instant)
