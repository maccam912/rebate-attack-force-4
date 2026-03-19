import * as PIXI from 'pixi.js'
import type { Frog, TurnState } from '../core/types'

export type HudGfx = {
  root: PIXI.Container
  healthBars: Map<string, PIXI.Container>
  timerText: PIXI.Text
  weaponBadge: PIXI.Text
  retreatBanner: PIXI.Text
  controlsPanel: PIXI.Container
  controlsText: PIXI.Text
}

const CTRL_BG_COLOR  = 0x000000
const CTRL_BG_ALPHA  = 0.45
const CTRL_PAD_X     = 12
const CTRL_PAD_Y     = 7

export function createHudGfx(parent: PIXI.Container): HudGfx {
  const root = new PIXI.Container()
  parent.addChild(root)

  const timerText = new PIXI.Text({ text: '30', style: { fontSize: 28, fill: 0xffffff, fontWeight: 'bold' } })
  timerText.anchor.set(0.5, 0)
  root.addChild(timerText)

  const weaponBadge = new PIXI.Text({ text: '', style: { fontSize: 16, fill: 0xffdd00 } })
  weaponBadge.anchor.set(1, 1)
  root.addChild(weaponBadge)

  const retreatBanner = new PIXI.Text({ text: 'RETREAT', style: { fontSize: 32, fill: 0xff4444, fontWeight: 'bold' } })
  retreatBanner.anchor.set(0.5, 0.5)
  retreatBanner.visible = false
  root.addChild(retreatBanner)

  // Controls panel
  const controlsPanel = new PIXI.Container()
  const ctrlBg = new PIXI.Graphics()
  ctrlBg.label = 'bg'
  const controlsText = new PIXI.Text({
    text: '',
    style: { fontSize: 13, fill: 0xdddddd, fontFamily: 'monospace', leading: 4 },
  })
  controlsText.label = 'text'
  controlsPanel.addChild(ctrlBg, controlsText)
  root.addChild(controlsPanel)

  return { root, healthBars: new Map(), timerText, weaponBadge, retreatBanner, controlsPanel, controlsText }
}

export function updateHud(
  hud: HudGfx,
  frogs: Map<string, Frog>,
  turnState: TurnState,
  screenW: number,
  screenH: number,
  activeFrogState?: string,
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

  if (turnState.t === 'GameOver') {
    hud.timerText.text = turnState.winner !== 'nobody' ? `${turnState.winner} wins!` : 'Draw!'
    hud.timerText.style.fill = 0xffd700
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

  // Controls panel
  updateControls(hud, turnState, activeFrogState ?? '', screenW, screenH)
}

function controlsLines(turnState: TurnState, activeFrogState: string): string[] {
  if (turnState.t === 'GameOver') return []

  if (turnState.t === 'Retreat') {
    return ['A D Walk   Enter Jump']
  }

  if (turnState.t !== 'PlayerTurn') return []

  const phase = turnState.phase

  // Tongue attached — swing controls
  if (activeFrogState === 'Tongue') {
    if (phase.t === 'WeaponSelected') {
      return [
        'A D Swing   W S Shorten/Lengthen',
        `Enter  Fire ${phase.weapon.toUpperCase()}`,
      ]
    }
    return [
      'A D Swing',
      'W Shorten   S Lengthen',
      'Release mouse to detach',
    ]
  }

  if (phase.t === 'Moving') {
    return [
      'A D Walk   Enter Jump',
      'Click  Shoot tongue  (aim with mouse)',
    ]
  }

  if (phase.t === 'WeaponSelected') {
    return [
      'A D Walk   Enter Jump',
      `Grapple + Enter  Fire ${phase.weapon.toUpperCase()}`,
    ]
  }

  if (phase.t === 'Fired') {
    return ['Watching…']
  }

  return []
}

function updateControls(
  hud: HudGfx,
  turnState: TurnState,
  activeFrogState: string,
  screenW: number,
  screenH: number,
): void {
  const lines = controlsLines(turnState, activeFrogState)
  if (!lines.length) {
    hud.controlsPanel.visible = false
    return
  }
  hud.controlsPanel.visible = true
  hud.controlsText.text = lines.join('\n')

  const tw = hud.controlsText.width  + CTRL_PAD_X * 2
  const th = hud.controlsText.height + CTRL_PAD_Y * 2

  const bg = hud.controlsPanel.getChildByLabel('bg') as PIXI.Graphics
  bg.clear()
  bg.roundRect(0, 0, tw, th, 6).fill({ color: CTRL_BG_COLOR, alpha: CTRL_BG_ALPHA })

  hud.controlsText.x = CTRL_PAD_X
  hud.controlsText.y = CTRL_PAD_Y

  // Bottom-centre of screen
  hud.controlsPanel.x = (screenW - tw) / 2
  hud.controlsPanel.y = screenH - th - 16
}

function createHealthBar(color: number): PIXI.Container {
  void color
  const c = new PIXI.Container()
  const bg = new PIXI.Graphics()
  bg.rect(0, 0, 120, 14).fill(0x333333)
  const fill = new PIXI.Graphics()
  fill.label = 'fill'
  const label = new PIXI.Text({ text: '100', style: { fontSize: 10, fill: 0xffffff } })
  label.label = 'label'
  c.addChild(bg, fill, label)
  return c
}

function updateHealthBar(bar: PIXI.Container, hp: number, barW: number, active: boolean): void {
  const fill = bar.getChildByLabel('fill') as PIXI.Graphics
  fill.clear()
  const pct = Math.max(0, hp / 100)
  const col = pct > 0.5 ? 0x2ecc71 : pct > 0.25 ? 0xf39c12 : 0xe74c3c
  fill.rect(0, 0, barW * pct, 14).fill(col)
  ;(bar.getChildByLabel('label') as PIXI.Text).text = String(Math.max(0, Math.round(hp)))
  bar.alpha = active ? 1.0 : 0.7
}
