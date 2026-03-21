# Knockback, Impact Damage & Death Queue

## Overview

Add universal weapon knockback, velocity-based impact damage, turn interruption on self-damage, and sequential death explosions with chain reactions. Modeled after Worms-style physics consequences.

## 1. Universal Weapon Knockback

All weapons must cause physics knockback on hit targets.

### Explosives (bazooka, grenade, dynamite)
Already handled by `explodeAt` which applies `BLAST_FORCE`-scaled impulses. No changes needed.

### Shotgun
Each pellet hit already calls `explodeAt` with radius 30. Increase knockback by applying a `BLAST_FORCE * 1.5` multiplier for shotgun pellet blasts so hits feel punchier. No shooter recoil.

### Golf club
The primary knockback weapon. Increase impulse from `BLAST_FORCE * 3` to `BLAST_FORCE * 6` (scaled by charge strength). Add damage: `maxDamage * 0.3 * strength` (~15 at full charge), scaled by distance within the 40px hit range. No self-knockback.

## 2. Impact Damage (Fall / Wall Hits)

Velocity-change-based: damage proportional to how much a frog decelerates on impact.

### Detection
- Before `rapier.step()`, snapshot each living frog's velocity
- After `rapier.step()`, compute `deltaV = hypot(oldVx - newVx, oldVy - newVy)`
- Only check frogs in `Flight` or `Jump` state (avoids false triggers from walk/idle Rapier micro-corrections)

### Damage formula
- `IMPACT_THRESHOLD = 300` (px/s) — below this, no damage
- `IMPACT_DAMAGE_SCALE = 0.05`
- `damage = (deltaV - IMPACT_THRESHOLD) * IMPACT_DAMAGE_SCALE`
- Examples: 500 px/s delta = 10 damage, 1000 px/s delta = 35 damage

### Consequences
- Apply damage to frog HP
- Transition frog to `Flight { hurt: true }` (ragdoll)
- Emit `damage` visual event for floating number
- If HP <= 0, transition to `Dead` and push to death queue

## 3. Turn Interruption on Damage

If the active player's frog takes damage during `PlayerTurn` or `Retreat` phase (from any source — own explosion, impact damage, death explosion chain), their turn ends immediately:

- Skip directly to `ResolvingPhysics` with `ticksRemaining = MAX_RESOLVE_TICKS`
- No retreat phase granted
- Release tongue if mid-swing
- Frog ragdolls naturally via `Flight { hurt: true }`

This applies to self-damage (punishes sloppy play, same as Worms).

## 4. Death Queue & Chain Reactions

### New state

```typescript
// Added to TurnState union:
{ t: 'DeathQueue'; queue: string[]; settleTicksRemaining: number; currentFrogId: string | null }
```

### New world field

```typescript
deathQueue: string[]  // frog IDs pending death explosion
```

### Flow

1. When a frog's HP hits 0 anywhere in the simulation, `transitionPawn(frog, 'hpZero')` sets them to `Dead` as before. Additionally, push their ID onto `world.deathQueue`.

2. When `ResolvingPhysics` timer expires, check `world.deathQueue`:
   - If non-empty: transition to `DeathQueue` state
   - If empty: advance to next player's turn as normal

3. `DeathQueue` tick processing:
   - If `currentFrogId` is null: pop next frog from queue, explode at frog's **current resting position** (not where it was killed — it may have ragdolled/rolled), set `currentFrogId`, reset `settleTicksRemaining` to 240 ticks (2 seconds)
   - If `currentFrogId` is set: count down settle timer. New deaths during settling get pushed to back of queue
   - When settle timer expires: set `currentFrogId` to null. If queue empty, advance turn. If not, process next frog

### Death explosion parameters
- Radius: 100 (same as bazooka)
- Max damage: 50
- Small/medium — enough to chain but not game-ending

### Cleanup on explosion
- Remove frog's rigid body from Rapier immediately
- Remove frog sprite (vaporized)
- No corpse remains

## 5. Files Changed

| File | Changes |
|------|---------|
| `src/core/types.ts` | Add `DeathQueue` to `TurnState` union. Add `deathExplosion` to `VisualEvent` union |
| `src/core/world.ts` | Add `deathQueue: string[]` to `World` |
| `src/systems/weapons.ts` | Golf club: increase knockback to `BLAST_FORCE * 6`, add damage. Shotgun: bump pellet knockback. `explodeAt`: push dead frogs onto `world.deathQueue` |
| `src/systems/physics.ts` | Snapshot velocities before step, compute delta-v after, apply impact damage for `Flight`/`Jump` frogs over threshold |
| `src/systems/turns.ts` | Add `DeathQueue` handling in `tickTurns`. Turn interruption on active frog damage. Check `deathQueue` after `ResolvingPhysics` |
| `src/systems/animation.ts` | Remove frog sprite on death explosion |
| `src/main.ts` | Handle `deathExplosion` visual event |
| `src/entities/frog.ts` | No changes to `transitionPawn` |
