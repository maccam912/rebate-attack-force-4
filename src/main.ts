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
import { runTurnSystem, startPlayerTurn } from './systems/turns'
import { spawnCrate } from './entities/crate'
import { createHudGfx, updateHud, updateDebugPanel, type PlayerInfo } from './render/hud-gfx'
import { updateEffects, spawnExplosion, spawnDamageNumber, spawnShotgunBlast, spawnGolfSwing } from './render/effects-gfx'
import { addTrauma } from './render/camera-shake'
import { createParticlePool, updateParticles, drawParticles } from './render/particles'
import { initInputListeners, captureInput, DEFAULT_KEYS, getMouseAimAngle } from './systems/input'
import type { InputFrame, FrogSyncData, CrateSyncData } from './core/types'
import { createLockstepBuffer, addInputFrame, getInputsForTick } from './net/lockstep'
import type { RoomState } from './net/party'
import { sendInput, sendStateSync } from './net/party'
import * as PIXI from 'pixi.js'

async function main() {
  await initRapier()

  const isOnline = new URLSearchParams(location.search).has('online')

  if (isOnline) {
    const { showLobby } = await import('./ui/lobby')
    showLobby(async (seed, _map, playerOrder, roomState) => {
      await startGame(playerOrder, seed, true, roomState)
    })
    return
  }

  await startGame(['p1', 'p2'], Date.now(), false)
}

async function startGame(playerOrder: string[], seed: number, online: boolean, roomState?: RoomState) {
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
  const world = createWorld(mapMeta.gravity ?? 600, playerOrder, prng)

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

  // Spawn frogs — spread evenly across x, drop from above the map
  const allSpawns = loadedMap.spawnCandidates
  const spawnXs: number[] = allSpawns.length > 0
    ? (() => {
        const sorted = [...allSpawns].sort((a, b) => a.x - b.x)
        const count = playerOrder.length
        return Array.from({ length: count }, (_, i) =>
          sorted[Math.round(i * (sorted.length - 1) / Math.max(count - 1, 1))].x
        )
      })()
    : Array.from({ length: playerOrder.length }, (_, i) => 200 + i * 400)
  const frogIds: string[] = []
  for (let i = 0; i < playerOrder.length; i++) {
    const spawn = { x: spawnXs[i] ?? 200 + i * 400, y: -30 }
    const frog = createFrog(`frog-${i}`, playerOrder[i], i, spawn, world.rapier)
    world.frogs.set(frog.id, frog)
    frogIds.push(frog.id)

    const gfx = createFrogGfx(frog.color, i)
    vp.layers[4].addChild(gfx.root)
    registerFrogGfx(frog.id, gfx)
  }
  void frogIds

  world.turnState = startPlayerTurn(playerOrder[0])
  spawnCrate(world, loadedMap.widthPx)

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
    const activePlayerId = ts.t === 'PlayerTurn' ? ts.playerId
      : ts.t === 'Retreat' ? ts.playerId : null

    const allInputs = new Map<string, InputFrame>()
    for (const pid of playerOrder) {
      if (pid === activePlayerId) {
        const activeFrog = [...world.frogs.values()].find(f => f.playerId === pid)
        const frogBody = activeFrog ? world.rapier.getRigidBody(activeFrog.rapierBodyHandle) : null
        const frogScreenX = frogBody
          ? (frogBody.translation().x * cam.zoom + vp.layers[0].parent!.x)
          : mouseX
        const frogScreenY = frogBody
          ? (frogBody.translation().y * cam.zoom + vp.layers[0].parent!.y)
          : mouseY
        const angle = getMouseAimAngle(mouseX, mouseY, frogScreenX, frogScreenY)
        lastAimAngle = angle
        allInputs.set(pid, captureInput(DEFAULT_KEYS, angle))
      } else {
        allInputs.set(pid, { left:false, right:false, jump:false, mouseDown:false, aimAngle:0, elongate:false, contract:false, forfeit:false })
      }
    }
    return allInputs
  }

  function getNetworkInputs(tick: number): Map<string, InputFrame> | null {
    if (!lockstepBuf || !roomState) return null
    const ts = world.turnState
    const activePlayerId = ts.t === 'PlayerTurn' ? ts.playerId
      : ts.t === 'Retreat' ? ts.playerId : null

    if (activePlayerId === myPlayerId) {
      const activeFrog = [...world.frogs.values()].find(f => f.playerId === myPlayerId)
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
      // Include authoritative position so non-active clients snap before simulation
      if (activeFrog && frogBody && activeFrog.state.t !== 'Dead') {
        const p = frogBody.translation(), v = frogBody.linvel()
        frame.frogSnap = { x: p.x, y: p.y, vx: v.x, vy: v.y }
      }
      addInputFrame(lockstepBuf, myPlayerId, tick, frame)
      sendInput(roomState, myPlayerId, tick, frame)
    } else {
      // Non-active player: send empty inputs so the active peer's lockstep can advance
      const empty: InputFrame = { left:false, right:false, jump:false, mouseDown:false, aimAngle:0, elongate:false, contract:false, forfeit:false }
      addInputFrame(lockstepBuf, myPlayerId, tick, empty)
      sendInput(roomState, myPlayerId, tick, empty)
    }
    return getInputsForTick(lockstepBuf, tick)
  }

  const systems = [
    // Apply authoritative frog position from active player's input.
    // Only non-active clients snap — the active player IS the authority and never corrects themselves.
    (w: typeof world, inputs: Map<string, InputFrame>) => {
      if (!online) return
      const ts = w.turnState
      const activePlayerId = ts.t === 'PlayerTurn' ? ts.playerId : ts.t === 'Retreat' ? ts.playerId : null
      if (!activePlayerId || activePlayerId === myPlayerId) return
      const snap = inputs.get(activePlayerId)?.frogSnap
      if (!snap) return
      const frog = [...w.frogs.values()].find(f => f.playerId === activePlayerId)
      if (!frog || frog.state.t === 'Dead') return
      const body = w.rapier.getRigidBody(frog.rapierBodyHandle)
      body.setTranslation({ x: snap.x, y: snap.y }, true)
      body.setLinvel({ x: snap.vx, y: snap.vy }, true)
    },
    (w: typeof world, inputs: Map<string, InputFrame>) => {
      for (const frog of w.frogs.values()) {
        const input = inputs.get(frog.playerId)
        if (input) updateTongue(frog, input, w)
      }
    },
    runMovementSystem,
    runWeaponsSystem,
    runPhysicsSystem,
    runTurnSystem,
  ]

  // Hook per-turn crate spawning and host state sync: detect PlayerTurn transitions
  let prevTurnPlayerId: string | null = null
  systems.push((_w) => {
    const ts = _w.turnState
    if (ts.t === 'PlayerTurn' && ts.playerId !== prevTurnPlayerId) {
      prevTurnPlayerId = ts.playerId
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
      const activePlayerId = ts.t === 'PlayerTurn' ? ts.playerId
        : ts.t === 'Retreat' ? ts.playerId
        : ts.t === 'DeathQueue' ? ts.playerId
        : null
      const activeFrog = activePlayerId ? [...world.frogs.values()].find(f => f.playerId === activePlayerId) : null

      // Build player info for HP bars
      const playerInfos: PlayerInfo[] = playerOrder.map((pid, idx) => {
        const frogs = [...world.frogs.values()].filter(f => f.playerId === pid)
        const totalHp = frogs.reduce((sum, f) => sum + Math.max(0, f.hp), 0)
        const maxHp = frogs.length * 100
        const name = roomState?.players.get(pid)?.name ?? `Player ${idx + 1}`
        const color = frogs.length > 0 ? frogs[0].color : 0xcccccc
        return { playerId: pid, name, hp: totalHp, maxHp, color, isActive: pid === activePlayerId }
      })

      updateHud(hud, world.turnState, sw, sh, activeFrog?.state.t, playerInfos)

      // Build debug panel content
      const dbgLines: string[] = []
      dbgLines.push(`tick:${world.tick} ${online ? (roomState?.myId === roomState?.hostId ? 'host' : 'client') : 'local'}`)
      for (const frog of world.frogs.values()) {
        dbgLines.push(`${frog.playerId.slice(0,6)}: ${frog.state.t} ${Math.round(frog.hp)}hp`)
      }
      if (dbgLog.length) dbgLines.push(...dbgLog)
      updateDebugPanel(hud, dbgLines, syncOk, sw)
    },
  })
}

main().catch(console.error)
