# Knockback, Impact Damage & Death Queue

## Overview

Add universal weapon knockback, velocity-based impact damage, turn interruption on self-damage, and sequential death explosions with chain reactions. Modeled after Worms-style physics consequences.

## 1. Universal Weapon Knockback

All weapons must cause physics knockback on hit targets.

### Explosives (bazooka, grenade, dynamite)
Already handled by `explodeAt` which applies `BLAST_FORCE`-scaled impulses. No changes needed.

### Shotgun
Each pellet hit already calls `explodeAt` with radius 30. Pass a `blastForceMultiplier` parameter to `explodeAt` (default 1.0) and use 1.5 for shotgun pellets so hits feel punchier. No shooter recoil.

### Golf club
The primary knockback weapon. Already skips self (`frog.id === activeFrog.id` check exists). Increase impulse from `BLAST_FORCE * 3` to `BLAST_FORCE * 6` (scaled by charge strength). Add damage: flat `15 * strength` at full charge applied to any frog within the existing 40px hit range (no distance scaling — the range is already small). No self-knockback.

## 2. Impact Damage (Fall / Wall Hits)

Velocity-change-based: damage proportional to how much a frog decelerates on impact.

### Detection
- Before `rapier.step()`, snapshot each living frog's velocity and state
- After `rapier.step()` but **before `updateGroundContact`** (which transitions Flight/Jump → Idle), compute delta-v
- Only check frogs that were in `Flight` or `Jump` state at snapshot time (avoids false triggers from walk/idle Rapier micro-corrections)
- Use `deterministicHypot` (from `src/core/math.ts`) for the delta-v computation to preserve networked determinism

### Damage formula
- `IMPACT_THRESHOLD = 300` (px/s) — below this, no damage
- `IMPACT_DAMAGE_SCALE = 0.05`
- `damage = (deltaV - IMPACT_THRESHOLD) * IMPACT_DAMAGE_SCALE`
- Examples: 500 px/s delta = 10 damage, 1000 px/s delta = 35 damage

### Consequences
- Apply damage to frog HP
- Transition frog via `transitionPawn(frog, 'blasted')` → `Flight { hurt: true }` (ragdoll)
- Emit `damage` visual event for floating number
- If HP <= 0, call `transitionPawn(frog, 'hpZero')` and push frog ID onto `world.deathQueue`

## 3. Turn Interruption on Damage

If the active player's frog takes damage during `PlayerTurn` or `Retreat` phase (from any source — own explosion, impact damage, death explosion chain), their turn ends immediately.

### Detection mechanism
Both `explodeAt` and the impact damage system check, after applying damage: is the damaged frog the active turn player? If so, set a flag `world.activeFrogDamaged = true`. Then in `runTurnSystem`, at the start before normal tick processing, check this flag and transition to `ResolvingPhysics` if set. This works because system order is: weapons → physics → turns.

### Consequences
- Skip directly to `ResolvingPhysics` with `ticksRemaining = MAX_RESOLVE_TICKS`
- No retreat phase granted
- Release tongue via `releaseTongue(frog, world)` if mid-swing
- Frog ragdolls naturally via `Flight { hurt: true }`
- Clear the flag after handling

This applies to self-damage (punishes sloppy play, same as Worms).

## 4. Death Queue & Chain Reactions

### World fields

```typescript
// On World:
deathQueue: string[]           // frog IDs pending death explosion (canonical location)
activeFrogDamaged: boolean     // flag for turn interruption detection
```

The death queue lives on `World` as the single source of truth. The `DeathQueue` turn state does NOT duplicate the queue — it reads from `world.deathQueue`.

### New turn state

```typescript
// Added to TurnState union:
{ t: 'DeathQueue'; playerId: string; settleTicksRemaining: number; currentFrogId: string | null }
```

Note: no `queue` field here. The queue is `world.deathQueue`.

### Flow

1. When a frog's HP hits 0 anywhere in the simulation, `transitionPawn(frog, 'hpZero')` sets them to `Dead` as before. The **caller** (i.e., `explodeAt` or impact damage code) also pushes the frog's ID onto `world.deathQueue`. This means `explodeAt` needs a reference to `world.deathQueue` — add it as a parameter or pass the World object.

2. When `ResolvingPhysics` timer expires, check `world.deathQueue`:
   - If non-empty: transition to `DeathQueue` state (with `currentFrogId: null`)
   - If empty: advance to next player's turn via `advanceTurn` as normal

3. `DeathQueue` tick processing:
   - If `currentFrogId` is null: shift the first frog ID from `world.deathQueue`, explode at frog's **current resting position** (not where it was killed — it may have ragdolled/rolled), remove frog's rigid body from Rapier, remove frog from `world.frogs` map entirely (prevents any system from accessing the now-invalid body handle), emit `deathExplosion` visual event, set `currentFrogId`, reset `settleTicksRemaining` to 120 ticks (1 second)
   - If `currentFrogId` is set: count down settle timer. New deaths during settling get pushed to back of `world.deathQueue` by `explodeAt`
   - When settle timer expires: set `currentFrogId` to null. If `world.deathQueue` is empty, advance turn. If not, process next frog

### Death explosion parameters
- Radius: 80 (smaller than bazooka's 100)
- Max damage: 35 (weaker than bazooka's 50)
- Enough to chain-react but won't wipe the board in a cascade

### Cleanup on explosion
- Remove frog's rigid body from Rapier
- Remove frog entry from `world.frogs` map (prevents stale handle access crashes)
- Sprite removal handled by animation system detecting the frog is gone from the map

## 5. `explodeAt` Signature Change

`explodeAt` currently takes `frogs`, `frogPositions`, and an `applyImpulseCb`. It needs to also:
- Accept a `deathQueue: string[]` parameter (or the full `World`) so it can push dead frog IDs
- Accept an optional `blastForceMultiplier: number` (default 1.0) for shotgun knockback tuning
- Accept an optional `turnState` + `activeFrogDamagedCb` or similar so it can flag turn interruption

Simplest approach: refactor `explodeAt` to take `World` directly instead of the current decomposed parameters. This is a bigger signature change but eliminates the callback pattern and makes all side effects explicit.

## 6. Files Changed

| File | Changes |
|------|---------|
| `src/core/types.ts` | Add `DeathQueue` to `TurnState` union. Add `deathExplosion` to `VisualEvent` union |
| `src/core/world.ts` | Add `deathQueue: string[]` and `activeFrogDamaged: boolean` to `World` |
| `src/systems/weapons.ts` | Refactor `explodeAt` to take `World` + optional `blastForceMultiplier`. Golf club: increase knockback to `BLAST_FORCE * 6`, add flat damage. Shotgun: pass `blastForceMultiplier: 1.5`. All `explodeAt` callers: push dead frogs to `world.deathQueue`, flag `activeFrogDamaged` |
| `src/systems/physics.ts` | Snapshot velocities+states before step. After step, before `updateGroundContact`: compute delta-v using `deterministicHypot`, apply impact damage, push deaths to queue, flag turn interruption |
| `src/systems/turns.ts` | Check `activeFrogDamaged` flag at start of `runTurnSystem` → skip to `ResolvingPhysics`. Add `DeathQueue` handling in `tickTurns`: shift from `world.deathQueue`, explode, settle, repeat, advance. Intercept `ResolvingPhysics` expiry to check `world.deathQueue` before calling `advanceTurn` |
| `src/systems/animation.ts` | Detect frogs removed from `world.frogs` map and clean up their GFX entries |
| `src/main.ts` | Handle `deathExplosion` visual event (explosion + camera shake) |
| `src/entities/frog.ts` | No changes — death queue push is caller's responsibility |
