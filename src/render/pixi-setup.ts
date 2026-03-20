import * as PIXI from 'pixi.js'
import { type CameraShake, createCameraShake, updateShake } from './camera-shake'

export type Viewport = {
  app: PIXI.Application
  layers: PIXI.Container[]  // [terrain, crates, projectiles, dynamites, frogs, tongues]
  hud: PIXI.Container
}

export type Camera = {
  x: number; y: number; zoom: number
  targetX: number; targetY: number; targetZoom: number
  mapW: number; mapH: number
  shake: CameraShake
}

export async function createPixiApp(canvas: HTMLCanvasElement): Promise<PIXI.Application> {
  const app = new PIXI.Application()
  await app.init({
    canvas, width: window.innerWidth, height: window.innerHeight,
    antialias: false, resolution: window.devicePixelRatio,
    autoDensity: true, background: 0x1a2740,  // dark outside-map void
  })
  window.addEventListener('resize', () => app.renderer.resize(window.innerWidth, window.innerHeight))
  return app
}

export function createViewport(app: PIXI.Application): Viewport {
  const world = new PIXI.Container()
  const hud = new PIXI.Container()
  const layers = Array.from({ length: 6 }, () => new PIXI.Container())
  layers.forEach(l => world.addChild(l))
  app.stage.addChild(world, hud)
  return { app, layers, hud }
}

export function createCamera(mapW: number, mapH: number, app: PIXI.Application): Camera {
  const lw = app.renderer.width / app.renderer.resolution
  const lh = app.renderer.height / app.renderer.resolution
  const z = Math.min(lw / mapW, lh / mapH)
  return { x: mapW/2, y: mapH/2, zoom: z, targetX: mapW/2, targetY: mapH/2, targetZoom: z, mapW, mapH, shake: createCameraShake() }
}

export function updateCamera(cam: Camera, points: {x:number,y:number}[], vp: Viewport): void {
  if (!points.length) return
  let tx = 0, ty = 0
  for (const p of points) { tx += p.x; ty += p.y }
  tx /= points.length; ty /= points.length

  let spread = 100
  for (const p of points) spread = Math.max(spread, Math.abs(p.x-tx)*2, Math.abs(p.y-ty)*2)
  const w = vp.app.renderer.width / vp.app.renderer.resolution
  const h = vp.app.renderer.height / vp.app.renderer.resolution
  const minZoom = Math.min(w/cam.mapW, h/cam.mapH)
  cam.targetZoom = Math.max(Math.min(w/(spread*1.3), h/(spread*1.3), 2.0), minZoom)
  cam.targetX = Math.max(0, Math.min(tx, cam.mapW))
  cam.targetY = Math.max(0, Math.min(ty, cam.mapH))

  cam.x += (cam.targetX - cam.x) * 0.08
  cam.y += (cam.targetY - cam.y) * 0.08
  cam.zoom += (cam.targetZoom - cam.zoom) * 0.04
  const worldContainer = vp.layers[0].parent!
  worldContainer.scale.set(cam.zoom)
  const shakeOffset = updateShake(cam.shake)
  worldContainer.x = w/2 - cam.x * cam.zoom + shakeOffset.x
  worldContainer.y = h/2 - cam.y * cam.zoom + shakeOffset.y
}
