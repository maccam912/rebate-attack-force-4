import type { Frog, Crate, Projectile, Dynamite } from '../core/types'
import type { World } from '../core/world'
import { activeFrogForTeam } from '../core/team'
import { collectCrate } from '../entities/crate'

type CollisionEvent = { handle1: number; handle2: number; started: boolean }

type CollisionContext = {
  activeFrogId: string | null
  onCrateCollect: (crateId: string) => void
  onProjectileExplode: (projId: string) => void
  turnPhase: 'Moving' | 'WeaponSelected' | 'Fired' | 'Retreat' | 'other'
}

export function processCollisionEvents(
  events: CollisionEvent[],
  frogs: Frog[],
  crates: Crate[],
  projectiles: Projectile[],
  dynamites: Dynamite[],
  ctx: CollisionContext,
): void {
  void dynamites  // used by handleCollisions but not needed in pure tests

  const frogByHandle = new Map(frogs.map(f => [f.rapierBodyHandle, f]))
  const crateByHandle = new Map(crates.map(c => [c.rapierBodyHandle, c]))
  const projByHandle = new Map(projectiles.map(p => [p.rapierBodyHandle, p]))

  for (const ev of events) {
    if (!ev.started) continue

    const handles = [ev.handle1, ev.handle2]

    // --- Crate collection ---
    for (const [crateHandle, crate] of crateByHandle) {
      if (!handles.includes(crateHandle)) continue
      if (crate.state.t !== 'Falling' && crate.state.t !== 'Landed') continue

      const otherHandle = handles.find(h => h !== crateHandle)
      const frog = otherHandle !== undefined ? frogByHandle.get(otherHandle) : undefined
      if (!frog) continue
      if (frog.state.t === 'Dead') continue
      if (frog.id !== ctx.activeFrogId) continue
      if (ctx.turnPhase !== 'Moving' && ctx.turnPhase !== 'WeaponSelected') continue

      ctx.onCrateCollect(crate.id)
      break
    }

    // --- Projectile explosion ---
    for (const [projHandle, proj] of projByHandle) {
      if (!handles.includes(projHandle)) continue
      if (proj.state.t !== 'Flying') continue

      // Bazooka: explode on any contact (fuseRemaining null)
      // Grenade: explode only when fuse <= 0
      const fuse = proj.state.fuseRemaining
      if (fuse !== null && fuse > 0) continue

      // Check the other body is not another projectile (skip proj-proj)
      const otherHandle = handles.find(h => h !== projHandle)
      if (otherHandle !== undefined && projByHandle.has(otherHandle)) continue

      // If hit a dead frog, skip
      const hitFrog = otherHandle !== undefined ? frogByHandle.get(otherHandle) : undefined
      if (hitFrog && hitFrog.state.t === 'Dead') continue

      ctx.onProjectileExplode(proj.id)
      break
    }
  }
}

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

  const turnPhase: CollisionContext['turnPhase'] =
    ts.t === 'PlayerTurn'
      ? ts.phase.t === 'Moving' ? 'Moving'
        : ts.phase.t === 'WeaponSelected' ? 'WeaponSelected'
        : 'Fired'
      : ts.t === 'Retreat' ? 'Retreat'
      : 'other'

  // Collision events give COLLIDER handles; resolve to rigid body handles
  const events: { handle1: number; handle2: number; started: boolean }[] = []
  world.eventQueue.drainCollisionEvents((h1, h2, started) => {
    const rb1 = world.rapier.getCollider(h1).parent()?.handle
    const rb2 = world.rapier.getCollider(h2).parent()?.handle
    if (rb1 !== undefined && rb2 !== undefined) {
      events.push({ handle1: rb1, handle2: rb2, started })
    }
  })

  processCollisionEvents(
    events,
    [...world.frogs.values()],
    [...world.crates.values()],
    [...world.projectiles.values()],
    [...world.dynamites.values()],
    {
      activeFrogId,
      turnPhase,
      onCrateCollect: (crateId) => {
        const frog = activeFrogId ? world.frogs.get(activeFrogId) : null
        if (frog) collectCrate(crateId, frog.playerId, world)
      },
      onProjectileExplode: (projId) => {
        // Mark fuse to 0 so weapons tickFuses explodes it this tick
        const proj = world.projectiles.get(projId)
        if (proj && proj.state.t === 'Flying') {
          proj.state.fuseRemaining = 0
        }
      },
    },
  )
}
