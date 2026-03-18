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
import { runPhysicsSystem } from './systems/physics'
import { runTurnSystem, startPlayerTurn } from './systems/turns'
import { spawnCrate } from './entities/crate'
import { createHudGfx, updateHud } from './render/hud-gfx'
import { updateEffects } from './render/effects-gfx'
import { initInputListeners, captureInput, DEFAULT_KEYS, getMouseAimAngle } from './systems/input'
import type { InputFrame } from './core/types'
import * as PIXI from 'pixi.js'

async function main() {
  await initRapier()

  const canvas = document.getElementById('canvas') as HTMLCanvasElement
  const app = createPixiApp(canvas)
  const vp = createViewport(app)
  const hud = createHudGfx(vp.hud)

  const mapMeta = await fetch('/maps/dome.json').then(r => r.json())
  const prng = makePrng(Date.now())
  const playerOrder = ['p1', 'p2']
  const world = createWorld(mapMeta.gravity ?? 600, playerOrder, prng)

  const loadedMap = await loadMap(mapMeta, world.rapier)

  // Add terrain sprite
  const terrainTex = PIXI.Texture.from(mapMeta.image)
  const terrainSprite = new PIXI.Sprite(terrainTex)
  vp.layers[0].addChild(terrainSprite)

  const cam = createCamera(loadedMap.widthPx, loadedMap.heightPx)

  // Spawn frogs
  const spawns = loadedMap.spawnCandidates
  const frogIds: string[] = []
  for (let i = 0; i < playerOrder.length; i++) {
    const spawn = spawns[i % spawns.length] ?? { x: 200 + i * 400, y: 300 }
    const frog = createFrog(`frog-${i}`, playerOrder[i], i, spawn, world.rapier)
    world.frogs.set(frog.id, frog)
    frogIds.push(frog.id)

    const gfx = createFrogGfx(frog.color)
    vp.layers[4].addChild(gfx.root)
    registerFrogGfx(frog.id, gfx)
  }
  void frogIds

  world.turnState = startPlayerTurn(playerOrder[0])
  spawnCrate(world, loadedMap.widthPx)

  initInputListeners()

  let mouseX = 0, mouseY = 0
  canvas.addEventListener('mousemove', e => { mouseX = e.clientX; mouseY = e.clientY })

  // Two local players share the keyboard with the same keys (demo mode)
  // In networked mode this is replaced by lockstep inputs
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
        allInputs.set(pid, captureInput(DEFAULT_KEYS, angle))
      } else {
        allInputs.set(pid, { left:false, right:false, jump:false, fire:false, release:false, aimAngle:0, elongate:false, contract:false, forfeit:false })
      }
    }
    return allInputs
  }

  const systems = [
    (w: typeof world, inputs: Map<string, InputFrame>) => {
      for (const frog of w.frogs.values()) {
        const input = inputs.get(frog.playerId)
        if (input) updateTongue(frog, input, w)
      }
    },
    runWeaponsSystem,
    runPhysicsSystem,
    runTurnSystem,
  ]

  // Hook per-turn crate spawning: detect PlayerTurn transitions
  let prevTurnPlayerId: string | null = null
  systems.push((_w) => {
    const ts = _w.turnState
    if (ts.t === 'PlayerTurn' && ts.playerId !== prevTurnPlayerId) {
      prevTurnPlayerId = ts.playerId
      spawnCrate(_w, loadedMap.widthPx)
    }
  })

  startLoop({
    world,
    systems,
    getInputs: getLocalInputs,
    onStall: () => {},
    render: (_alpha) => {
      syncRender(world, vp, cam)
      updateAnimation(world)
      updateEffects()
      const sw = app.renderer.width / app.renderer.resolution
      const sh = app.renderer.height / app.renderer.resolution
      updateHud(hud, world.frogs, world.turnState, sw, sh)
    },
  })
}

main().catch(console.error)
