import * as PIXI from 'pixi.js'

export type Viewport = {
  app: PIXI.Application
  layers: PIXI.Container[]  // [terrain, crates, projectiles, dynamites, frogs, tongues]
  hud: PIXI.Container
}

export type Camera = {
  x: number; y: number; zoom: number
  targetX: number; targetY: number; targetZoom: number
  mapW: number; mapH: number
}

export function createPixiApp(canvas: HTMLCanvasElement): PIXI.Application {
  const app = new PIXI.Application({
    view: canvas, width: window.innerWidth, height: window.innerHeight,
    antialias: false, resolution: window.devicePixelRatio,
    autoDensity: true, backgroundColor: 0x87ceeb,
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

export function createCamera(mapW: number, mapH: number): Camera {
  const z = Math.min(window.innerWidth / mapW, window.innerHeight / mapH)
  return { x: mapW/2, y: mapH/2, zoom: z, targetX: mapW/2, targetY: mapH/2, targetZoom: z, mapW, mapH }
}

export function updateCamera(cam: Camera, points: {x:number,y:number}[], vp: Viewport): void {
  if (!points.length) return
  let tx = 0, ty = 0
  for (const p of points) { tx += p.x; ty += p.y }
  tx /= points.length; ty /= points.length

  let spread = 100
  for (const p of points) spread = Math.max(spread, Math.abs(p.x-tx)*2, Math.abs(p.y-ty)*2)
  const minZoom = Math.min(window.innerWidth/cam.mapW, window.innerHeight/cam.mapH)
  cam.targetZoom = Math.max(Math.min(window.innerWidth/(spread*1.3), window.innerHeight/(spread*1.3), 2.0), minZoom)
  cam.targetX = Math.max(0, Math.min(tx, cam.mapW))
  cam.targetY = Math.max(0, Math.min(ty, cam.mapH))

  cam.x += (cam.targetX - cam.x) * 0.08
  cam.y += (cam.targetY - cam.y) * 0.08
  cam.zoom += (cam.targetZoom - cam.zoom) * 0.04

  const w = vp.app.renderer.width / vp.app.renderer.resolution
  const h = vp.app.renderer.height / vp.app.renderer.resolution
  const worldContainer = vp.layers[0].parent!
  worldContainer.scale.set(cam.zoom)
  worldContainer.x = w/2 - cam.x * cam.zoom
  worldContainer.y = h/2 - cam.y * cam.zoom
}
