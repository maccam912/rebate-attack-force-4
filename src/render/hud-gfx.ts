import * as PIXI from 'pixi.js'
import type { Frog, TurnState } from '../core/types'

export type HudGfx = {
  root: PIXI.Container
  healthBars: Map<string, PIXI.Container>
  timerText: PIXI.Text
  weaponBadge: PIXI.Text
  retreatBanner: PIXI.Text
}

export function createHudGfx(parent: PIXI.Container): HudGfx {
  const root = new PIXI.Container()
  parent.addChild(root)

  const timerText = new PIXI.Text('30', { fontSize: 28, fill: 0xffffff, fontWeight: 'bold' })
  timerText.anchor.set(0.5, 0)
  root.addChild(timerText)

  const weaponBadge = new PIXI.Text('', { fontSize: 16, fill: 0xffdd00 })
  weaponBadge.anchor.set(1, 1)
  root.addChild(weaponBadge)

  const retreatBanner = new PIXI.Text('RETREAT', { fontSize: 32, fill: 0xff4444, fontWeight: 'bold' })
  retreatBanner.anchor.set(0.5, 0.5)
  retreatBanner.visible = false
  root.addChild(retreatBanner)

  return { root, healthBars: new Map(), timerText, weaponBadge, retreatBanner }
}

export function updateHud(
  hud: HudGfx,
  frogs: Map<string, Frog>,
  turnState: TurnState,
  screenW: number,
  screenH: number,
): void {
  // Timer
  hud.timerText.x = screenW / 2
  hud.timerText.y = 10

  if (turnState.t === 'PlayerTurn') {
    const secs = Math.ceil(turnState.ticksRemaining / 120)
    hud.timerText.text = String(secs)
    hud.timerText.style.fill = secs <= 10 ? 0xff4444 : 0xffffff

    const phase = turnState.phase
    if (phase.t === 'WeaponSelected' || phase.t === 'Fired') {
      hud.weaponBadge.text = phase.t === 'WeaponSelected' ? phase.weapon.toUpperCase() : ''
      hud.weaponBadge.visible = true
    } else {
      hud.weaponBadge.visible = false
    }
  } else {
    hud.timerText.text = ''
    hud.weaponBadge.visible = false
  }

  hud.weaponBadge.x = screenW - 16
  hud.weaponBadge.y = screenH - 16

  hud.retreatBanner.visible = turnState.t === 'Retreat'
  hud.retreatBanner.x = screenW / 2
  hud.retreatBanner.y = screenH / 2 - 60

  // Health bars (one per player, top row)
  const frogArr = [...frogs.values()]
  frogArr.forEach((frog, i) => {
    let bar = hud.healthBars.get(frog.id)
    if (!bar) {
      bar = createHealthBar(frog.color)
      hud.root.addChild(bar)
      hud.healthBars.set(frog.id, bar)
    }
    const barW = Math.min(120, (screenW - 20) / frogArr.length - 10)
    bar.x = 10 + i * (barW + 8)
    bar.y = 10
    updateHealthBar(bar, frog.hp, barW,
      turnState.t === 'PlayerTurn' && frog.playerId === turnState.playerId)
  })
}

function createHealthBar(color: number): PIXI.Container {
  void color  // reserved for future color-coded bars
  const c = new PIXI.Container()
  const bg = new PIXI.Graphics()
  bg.beginFill(0x333333); bg.drawRect(0, 0, 120, 14); bg.endFill()
  const fill = new PIXI.Graphics()
  fill.name = 'fill'
  const label = new PIXI.Text('100', { fontSize: 10, fill: 0xffffff })
  label.name = 'label'
  c.addChild(bg, fill, label)
  return c
}

function updateHealthBar(bar: PIXI.Container, hp: number, barW: number, active: boolean): void {
  const fill = bar.getChildByName('fill') as PIXI.Graphics
  fill.clear()
  const pct = Math.max(0, hp / 100)
  const col = pct > 0.5 ? 0x2ecc71 : pct > 0.25 ? 0xf39c12 : 0xe74c3c
  fill.beginFill(col); fill.drawRect(0, 0, barW * pct, 14); fill.endFill()
  ;(bar.getChildByName('label') as PIXI.Text).text = String(Math.max(0, Math.round(hp)))
  bar.alpha = active ? 1.0 : 0.7
}
