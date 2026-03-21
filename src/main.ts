import { createWorld, initRapier } from './core/world'
import { startLoop } from './core/loop'
import { makePrng } from './core/prng'
import { loadMap } from './maps/loader'
import { createFrog } from './entities/frog'
import { createPixiApp, createViewport, createCamera } from './render/pixi-setup'
import { syncRender } from './systems/render'
import { updateAnimation, registerFrogGfx } from './systems/animation'
import { createFrogGfx } from './render/frog-gfx'
import { updateTongue } from './systems/tongue'
import { runWeaponsSystem } from './systems/weapons'
import { runMovementSystem } from './systems/movement'
import { runPhysicsSystem } from './systems/physics'
import { runTurnSystem, startTeamTurn } from './systems/turns'
import { spawnCrate } from './entities/crate'
import { createHudGfx, updateHud, updateDebugPanel, type PlayerInfo } from './render/hud-gfx'
import { updateEffects, spawnExplosion, spawnDamageNumber, spawnShotgunBlast, spawnGolfSwing } from './render/effects-gfx'
import { addTrauma } from './render/camera-shake'
import { createParticlePool, updateParticles, drawParticles } from './render/particles'
import { initInputListeners, captureInput, DEFAULT_KEYS, getMouseAimAngle } from './systems/input'
import type { InputFrame, FrogSyncData, CrateSyncData } from './core/types'
import { createLockstepBuffer, addInputFrame, getInputsForTick, swapConnectionId, markPlayerReconnected, markPlayerDisconnected } from './net/lockstep'
import type { RoomState } from './net/party'
import { sendInput, sendStateSync } from './net/party'
import { createTeam, activeFrogForTeam, teamForConnection } from './core/team'
import RAPIER from '@dimforge/rapier2d-compat'
import * as PIXI from 'pixi.js'

async function main() {
  await initRapier()

  const isOnline = new URLSearchParams(location.search).has('online')

  if (isOnline) {
    const { showLobby } = await import('./ui/lobby')
    showLobby(async (seed, _map, playerOrder, frogsPerTeam, roomState, fullSync) => {
      await startGame(playerOrder, seed, true, roomState, frogsPerTeam, fullSync)
    })
    return
  }

  await startGame(['p1', 'p2'], Date.now(), false, undefined, 3)
}

async function startGame(playerOrder: string[], seed: number, online: boolean, roomState?: RoomState, frogsPerTeam = 1, fullSync?: any) {
  // Capture console.log so messages appear in the on-screen debug panel
  const dbgLog: string[] = []
  const _origLog = console.log
  console.log = (...args: unknown[]) => {
    _origLog.apply(console, args)
    const line = args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ')
    dbgLog.push(line)
    if (dbgLog.length > 6) dbgLog.shift()
  }

  const canvas = document.getElementById('canvas') as HTMLCanvasElement
  const app = await createPixiApp(canvas)
  const vp = createViewport(app)
  const hud = createHudGfx(vp.hud)

  const mapMeta = await fetch('/maps/level_with_binary_alpha.json').then(r => r.json())
  const prng = makePrng(seed)
  const teamOrder = playerOrder.map((_, i) => `team-${i}`)
  const world = createWorld(mapMeta.gravity ?? 600, teamOrder, prng)

  const loadedMap = await loadMap(mapMeta, world.rapier)
  world.mapW = loadedMap.widthPx
  world.mapH = loadedMap.heightPx

  // Sky background — fills transparent pixels inside map bounds so outside (app bg) looks distinct
  const skyBg = new PIXI.Graphics()
  skyBg.rect(0, 0, loadedMap.widthPx, loadedMap.heightPx).fill(0x000000)
  vp.layers[0].addChild(skyBg)

  // Add terrain sprite
  const terrainTex = await PIXI.Assets.load(mapMeta.image)
  const terrainSprite = new PIXI.Sprite(terrainTex)
  vp.layers[0].addChild(terrainSprite)

  // Faint map-boundary outline so players can see the edges
  const mapBorder = new PIXI.Graphics()
  mapBorder.rect(0, 0, loadedMap.widthPx, loadedMap.heightPx)
    .stroke({ width: 3, color: 0x000000, alpha: 0.35 })
  vp.layers[5].addChild(mapBorder)

  const cam = createCamera(loadedMap.widthPx, loadedMap.heightPx, app)

  // Particle system
  const particlePool = createParticlePool()
  const particleGfx = new PIXI.Graphics()
  vp.layers[2].addChild(particleGfx)

  // Spawn teams and frogs
  const PLAYER_COLORS = [
    0xe74c3c, 0x3498db, 0x2ecc71, 0xf39c12,
    0x9b59b6, 0x1abc9c, 0xe67e22, 0xe91e63,
  ]

  const totalFrogs = playerOrder.length * frogsPerTeam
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
  spawnCrate(world, loadedMap.widthPx)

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

    // Create and position crates from snapshot
    for (const cs of fullSync.crates ?? []) {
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
    }
  }

  initInputListeners(canvas)

  let mouseX = 0, mouseY = 0
  let lastAimAngle = 0
  canvas.addEventListener('mousemove', e => { mouseX = e.clientX; mouseY = e.clientY })

  // Lockstep buffer for networked mode
  const lockstepBuf = online ? createLockstepBuffer(playerOrder) : null
  const myPlayerId = online && roomState ? roomState.myId ?? playerOrder[0] : playerOrder[0]

  // Sync status updated by incoming hashCheck messages
  let syncOk: boolean | null = null

  // Wire incoming peer inputs into the lockstep buffer; also apply host state syncs
  if (online && roomState && lockstepBuf) {
    const origOnMessage = roomState.socket.onmessage
    void origOnMessage
    roomState.socket.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(ev.data)
        if (msg.t === 'input' && msg.playerId !== myPlayerId) {
          addInputFrame(lockstepBuf, msg.playerId, msg.tick, msg.frame)
        }
        if (msg.t === 'stateSync') {
          applyStateSync(world, msg.frogs, msg.crates)
        }
        if (msg.t === 'hashCheck') {
          const myHash = gameStateHash(world)
          const match = myHash === msg.hash
          if (!match) console.log(`DESYNC tick=${msg.tick} host=${msg.hash.toString(16)} me=${myHash.toString(16)}`)
          syncOk = match
        }
      } catch { /* ignore */ }
    })
  }

  function applyStateSync(w: typeof world, frogs: FrogSyncData[], crates: CrateSyncData[]): void {
    for (const fs of frogs) {
      const frog = w.frogs.get(fs.id)
      if (!frog || frog.state.t === 'Dead') continue
      const body = w.rapier.getRigidBody(frog.rapierBodyHandle)
      body.setTranslation({ x: fs.x, y: fs.y }, true)
      body.setLinvel({ x: fs.vx, y: fs.vy }, true)
      frog.hp = fs.hp
    }
    for (const cs of crates) {
      const crate = w.crates.get(cs.id)
      if (!crate || cs.state.t === 'Collected') continue
      const body = w.rapier.getRigidBody(crate.rapierBodyHandle)
      if (body) {
        body.setTranslation({ x: cs.x, y: cs.y }, true)
        body.setLinvel({ x: cs.vx, y: cs.vy }, true)
      }
      crate.state = cs.state
    }
  }

  function gameStateHash(w: typeof world): number {
    let h = 2166136261 >>> 0
    const mix = (v: number) => { h = Math.imul(h ^ (v | 0), 16777619) >>> 0 }
    mix(w.tick)
    for (const frog of w.frogs.values()) {
      if (frog.state.t === 'Dead') { mix(0xDEAD); continue }
      const b = w.rapier.getRigidBody(frog.rapierBodyHandle)
      const p = b.translation(), v = b.linvel()
      mix(Math.round(p.x * 10))
      mix(Math.round(p.y * 10))
      mix(Math.round(v.x * 10))
      mix(Math.round(v.y * 10))
      mix(Math.round(frog.hp))
    }
    return h
  }

  function getLocalInputs(_tick: number): Map<string, InputFrame> | null {
    const ts = world.turnState
    const activeTeamId = ts.t === 'PlayerTurn' ? ts.teamId
      : ts.t === 'Retreat' ? ts.teamId : null

    const allInputs = new Map<string, InputFrame>()
    for (const [teamId, team] of world.teams) {
      if (teamId === activeTeamId) {
        const activeFrog = activeFrogForTeam(team, world.frogs)
        const frogBody = activeFrog ? world.rapier.getRigidBody(activeFrog.rapierBodyHandle) : null
        const frogScreenX = frogBody
          ? (frogBody.translation().x * cam.zoom + vp.layers[0].parent!.x)
          : mouseX
        const frogScreenY = frogBody
          ? (frogBody.translation().y * cam.zoom + vp.layers[0].parent!.y)
          : mouseY
        const angle = getMouseAimAngle(mouseX, mouseY, frogScreenX, frogScreenY)
        lastAimAngle = angle
        allInputs.set(team.connectionId ?? teamId, captureInput(DEFAULT_KEYS, angle))
      } else {
        allInputs.set(team.connectionId ?? teamId, { left:false, right:false, jump:false, mouseDown:false, aimAngle:0, elongate:false, contract:false, forfeit:false })
      }
    }
    return allInputs
  }

  function getNetworkInputs(tick: number): Map<string, InputFrame> | null {
    if (!lockstepBuf || !roomState) return null
    const ts = world.turnState
    const activeTeamId = ts.t === 'PlayerTurn' ? ts.teamId
      : ts.t === 'Retreat' ? ts.teamId : null

    const myTeam = teamForConnection(world.teams, myPlayerId)
    const isMyTurn = myTeam && myTeam.id === activeTeamId

    if (isMyTurn && myTeam) {
      const activeFrog = activeFrogForTeam(myTeam, world.frogs)
      const frogBody = activeFrog ? world.rapier.getRigidBody(activeFrog.rapierBodyHandle) : null
      const frogScreenX = frogBody
        ? (frogBody.translation().x * cam.zoom + vp.layers[0].parent!.x)
        : mouseX
      const frogScreenY = frogBody
        ? (frogBody.translation().y * cam.zoom + vp.layers[0].parent!.y)
        : mouseY
      const angle = getMouseAimAngle(mouseX, mouseY, frogScreenX, frogScreenY)
      lastAimAngle = angle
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

  const systems = [
    // Apply authoritative frog position from active player's input.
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
    runMovementSystem,
    runWeaponsSystem,
    runPhysicsSystem,
    runTurnSystem,
  ]

  // Hook per-turn crate spawning and host state sync: detect PlayerTurn transitions
  let prevTurnTeamId: string | null = null
  systems.push((_w) => {
    const ts = _w.turnState
    if (ts.t === 'PlayerTurn' && ts.teamId !== prevTurnTeamId) {
      prevTurnTeamId = ts.teamId
      spawnCrate(_w, loadedMap.widthPx)

      // Host broadcasts authoritative state at each turn boundary so non-host
      // clients can correct any accumulated physics drift
      if (online && roomState && roomState.myId === roomState.hostId) {
        const frogsSnap: FrogSyncData[] = [..._w.frogs.values()]
          .filter(f => f.state.t !== 'Dead')
          .map(f => {
            const b = _w.rapier.getRigidBody(f.rapierBodyHandle)
            const p = b.translation(), v = b.linvel()
            return { id: f.id, hp: f.hp, x: p.x, y: p.y, vx: v.x, vy: v.y }
          })
        const cratesSnap: CrateSyncData[] = [..._w.crates.values()]
          .filter(c => c.state.t !== 'Collected')
          .map(c => {
            const b = _w.rapier.getRigidBody(c.rapierBodyHandle)
            const p = b.translation(), v = b.linvel()
            return { id: c.id, state: c.state, x: p.x, y: p.y, vx: v.x, vy: v.y }
          })
        sendStateSync(roomState, _w.tick, frogsSnap, cratesSnap)
      }
    }

    // Host broadcasts a state hash every 60 ticks for live desync detection
    if (online && roomState && roomState.myId === roomState.hostId && _w.tick % 60 === 0) {
      roomState.socket.send(JSON.stringify({ t: 'hashCheck', tick: _w.tick, hash: gameStateHash(_w) }))
    }
  })

  // Temporary debug exposure
  ;(window as any).__debug = { world, cam, vp }

    if (online && roomState) {
      roomState.onDisconnect = (peerId, teamId) => {
        const team = world.teams.get(teamId)
        if (team) {
          team.connected = false
        }
        if (lockstepBuf) markPlayerDisconnected(lockstepBuf, peerId)
      }

      roomState.onReconnect = (peerId, teamId) => {
        const team = world.teams.get(teamId)
        if (!team) return
        const oldConnId = team.connectionId
        team.connected = true
        team.connectionId = peerId

        if (lockstepBuf) {
          if (oldConnId && oldConnId !== peerId) {
            swapConnectionId(lockstepBuf, oldConnId, peerId)
          } else {
            markPlayerReconnected(lockstepBuf, peerId)
          }
        }

        // If I'm the host, send fullSync to the reconnected player
        if (roomState && roomState.myId === roomState.hostId) {
          const syncMsg = {
            t: 'fullSync',
            target: peerId,
            tick: world.tick,
            seed: 0,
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
              return { id: c.id, x: pos.x, y: pos.y, weapon: (c as any).weapon }
            }),
            turnState: world.turnState,
            prngState: (world.prng as any).getState?.() ?? 0,
          }
          roomState.socket.send(JSON.stringify(syncMsg))
        }
      }
    }

  startLoop({
    world,
    systems,
    getInputs: online ? getNetworkInputs : getLocalInputs,
    onStall: () => {},
    render: (_alpha) => {
      // Drain visual events from simulation
      for (const ev of world.visualEvents) {
        switch (ev.t) {
          case 'explosion':
            spawnExplosion(vp.layers[2], ev.pos, ev.radius)
            addTrauma(cam.shake, 0.6)
            break
          case 'deathExplosion':
            spawnExplosion(vp.layers[2], ev.pos, ev.radius)
            addTrauma(cam.shake, 0.5)
            break
          case 'shotgunBlast':
            spawnShotgunBlast(vp.layers[2], ev.pos, ev.pellets, particlePool)
            addTrauma(cam.shake, 0.3)
            break
          case 'golfSwing':
            spawnGolfSwing(vp.layers[2], ev.pos, ev.angle, particlePool)
            addTrauma(cam.shake, 0.15 * ev.strength)
            break
          case 'damage':
            spawnDamageNumber(vp.layers[5], ev.pos, ev.amount)
            break
        }
      }
      world.visualEvents.length = 0

      syncRender(world, vp, cam, particlePool)
      updateAnimation(world, lastAimAngle)
      updateEffects(particlePool)
      updateParticles(particlePool)
      drawParticles(particleGfx, particlePool)
      const sw = app.renderer.width / app.renderer.resolution
      const sh = app.renderer.height / app.renderer.resolution
      const ts = world.turnState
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

      updateHud(hud, world.turnState, sw, sh, activeFrog?.state.t, playerInfos)

      // Build debug panel content
      const dbgLines: string[] = []
      dbgLines.push(`tick:${world.tick} ${online ? (roomState?.myId === roomState?.hostId ? 'host' : 'client') : 'local'}`)
      for (const frog of world.frogs.values()) {
        dbgLines.push(`${frog.id}: ${frog.state.t} ${Math.round(frog.hp)}hp`)
      }
      if (dbgLog.length) dbgLines.push(...dbgLog)
      updateDebugPanel(hud, dbgLines, syncOk, sw)
    },
  })
}

main().catch(console.error)
