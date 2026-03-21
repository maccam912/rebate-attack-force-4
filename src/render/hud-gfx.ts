import * as PIXI from 'pixi.js'
import type { TurnState } from '../core/types'

export type PlayerInfo = {
  playerId: string
  name: string
  hp: number
  maxHp: number
  color: number
  isActive: boolean
}

export type HudGfx = {
  root: PIXI.Container
  timerText: PIXI.Text
  weaponBadge: PIXI.Text
  retreatBanner: PIXI.Text
  controlsPanel: PIXI.Container
  controlsText: PIXI.Text
  debugPanel: PIXI.Container
  debugText: PIXI.Text
  playerBarsContainer: PIXI.Container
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

  // Debug panel (top-right corner)
  const debugPanel = new PIXI.Container()
  const debugBg = new PIXI.Graphics()
  debugBg.label = 'bg'
  const debugText = new PIXI.Text({
    text: '',
    style: { fontSize: 11, fill: 0xffffff, fontFamily: 'monospace', leading: 2 },
  })
  debugText.label = 'text'
  debugPanel.addChild(debugBg, debugText)
  root.addChild(debugPanel)

  // Player HP bars container (bottom of screen)
  const playerBarsContainer = new PIXI.Container()
  root.addChild(playerBarsContainer)

  return { root, timerText, weaponBadge, retreatBanner, controlsPanel, controlsText, debugPanel, debugText, playerBarsContainer }
}

export function updateHud(
  hud: HudGfx,
  turnState: TurnState,
  screenW: number,
  screenH: number,
  activeFrogState?: string,
  players?: PlayerInfo[],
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

  // Controls panel
  updateControls(hud, turnState, activeFrogState ?? '', screenW, screenH)

  // Player HP bars
  if (players && players.length > 0) {
    updatePlayerBars(hud, players, screenW, screenH)
  }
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

const DBG_PAD = 6
const DBG_BG  = 0x000000
const DBG_ALPHA = 0.55

export function updateDebugPanel(
  hud: HudGfx,
  lines: string[],
  syncOk: boolean | null,
  screenW: number,
): void {
  if (!lines.length) { hud.debugPanel.visible = false; return }
  hud.debugPanel.visible = true

  const syncLine = syncOk === null ? 'sync: …'
    : syncOk ? 'sync: ✓'
    : 'sync: ✗ DESYNC'
  const syncColor = syncOk === false ? 0xff4444 : 0x88ff88

  hud.debugText.text = [...lines, syncLine].join('\n')

  // Tint the last line (sync status) by rebuilding with a separate text would be complex;
  // colour the whole panel red on desync for visibility instead.
  hud.debugText.style.fill = syncOk === false ? 0xff9999 : 0xffffff

  const tw = hud.debugText.width  + DBG_PAD * 2
  const th = hud.debugText.height + DBG_PAD * 2

  const bg = hud.debugPanel.getChildByLabel('bg') as PIXI.Graphics
  bg.clear()
  bg.roundRect(0, 0, tw, th, 4).fill({ color: DBG_BG, alpha: syncOk === false ? 0.8 : DBG_ALPHA })
  if (syncOk === false) bg.roundRect(0, 0, tw, th, 4).stroke({ color: 0xff4444, width: 1, alpha: 0.8 })

  hud.debugText.x = DBG_PAD
  hud.debugText.y = DBG_PAD

  hud.debugPanel.x = screenW - tw - 6
  hud.debugPanel.y = 6

  void syncColor  // used above via style.fill logic
}

const BAR_W = 120
const BAR_H = 10
const BAR_GAP = 8
const BAR_PAD = 8
const BAR_BG = 0x000000
const BAR_BG_ALPHA = 0.5

function updatePlayerBars(
  hud: HudGfx,
  players: PlayerInfo[],
  screenW: number,
  _screenH: number,
): void {
  const container = hud.playerBarsContainer
  container.removeChildren().forEach(c => c.destroy())

  const totalW = players.length * (BAR_W + BAR_GAP * 2 + BAR_PAD * 2) - BAR_GAP * 2
  const startX = (screenW - totalW) / 2

  for (let i = 0; i < players.length; i++) {
    const p = players[i]
    const slotW = BAR_W + BAR_PAD * 2
    const slotX = startX + i * (slotW + BAR_GAP)

    // Background
    const bg = new PIXI.Graphics()
    bg.roundRect(slotX, 0, slotW, 32, 4).fill({ color: BAR_BG, alpha: BAR_BG_ALPHA })
    if (p.isActive) {
      bg.roundRect(slotX, 0, slotW, 32, 4).stroke({ color: 0xffffff, width: 1.5, alpha: 0.6 })
    }
    container.addChild(bg)

    // Name label
    const name = new PIXI.Text({
      text: p.name,
      style: { fontSize: 10, fill: p.color, fontWeight: p.isActive ? 'bold' : 'normal' },
    })
    name.x = slotX + BAR_PAD
    name.y = 2
    container.addChild(name)

    // HP bar track
    const track = new PIXI.Graphics()
    track.roundRect(slotX + BAR_PAD, 16, BAR_W, BAR_H, 3).fill({ color: 0x333333, alpha: 0.8 })
    container.addChild(track)

    // HP bar fill
    const frac = p.maxHp > 0 ? Math.max(0, p.hp / p.maxHp) : 0
    if (frac > 0) {
      const fillColor = frac > 0.5 ? 0x2ecc71 : frac > 0.25 ? 0xf39c12 : 0xe74c3c
      const bar = new PIXI.Graphics()
      bar.roundRect(slotX + BAR_PAD, 16, BAR_W * frac, BAR_H, 3).fill(fillColor)
      container.addChild(bar)
    }

    // HP text
    const hpText = new PIXI.Text({
      text: `${Math.ceil(p.hp)}`,
      style: { fontSize: 9, fill: 0xffffff },
    })
    hpText.anchor.set(0.5, 0.5)
    hpText.x = slotX + BAR_PAD + BAR_W / 2
    hpText.y = 16 + BAR_H / 2
    container.addChild(hpText)
  }

  container.y = _screenH - 50
}
