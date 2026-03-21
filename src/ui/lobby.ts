import type { RoomState } from '../net/party'
import { sendReady, sendStart } from '../net/party'

export function showLobby(onGameStart: (seed: number, map: string, playerOrder: string[], frogsPerTeam: number, roomState: RoomState, fullSync?: any) => void): void {
  const div = document.createElement('div')
  div.id = 'lobby'
  div.style.cssText = 'position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#1a1a2e;color:white;font-family:monospace;gap:16px'

  div.innerHTML = `
    <h1 style="font-size:2rem;margin:0">Rebate Attack Force 4</h1>
    <div id="lobby-create-join" style="display:flex;gap:12px">
      <button id="btn-create" style="padding:12px 24px;font-size:1rem;cursor:pointer">Create Game</button>
      <input id="input-code" placeholder="Room code" style="padding:12px;font-size:1rem;width:120px;text-transform:uppercase">
      <button id="btn-join" style="padding:12px 24px;font-size:1rem;cursor:pointer">Join</button>
    </div>
    <div id="lobby-room" style="display:none;text-align:center">
      <div id="room-code-display" style="font-size:1.5rem;letter-spacing:4px;margin:8px 0"></div>
      <div id="player-list" style="margin:12px 0;min-height:60px;text-align:left;display:inline-block"></div>
      <div id="host-settings" style="margin:8px 0;display:none">
        <label style="font-size:0.9rem">Frogs per team:
          <select id="frogs-per-team" style="padding:4px;font-size:0.9rem;margin-left:4px">
            <option value="1">1</option>
            <option value="2">2</option>
            <option value="3" selected>3</option>
            <option value="4">4</option>
            <option value="5">5</option>
            <option value="6">6</option>
            <option value="7">7</option>
            <option value="8">8</option>
          </select>
        </label>
      </div>
      <div style="margin:8px 0">
        <input id="player-name" placeholder="Your name" style="padding:8px;font-size:1rem">
        <button id="btn-ready" style="padding:8px 16px;font-size:1rem;cursor:pointer;margin-left:8px">Ready</button>
      </div>
      <button id="btn-start" style="padding:8px 16px;font-size:1rem;cursor:pointer;display:none;opacity:0.4" disabled>Start Game</button>
      <div id="start-hint" style="font-size:0.8rem;color:#888;margin-top:4px;display:none">All players must be ready</div>
    </div>
  `
  document.body.appendChild(div)

  let roomState: RoomState | null = null

  document.getElementById('btn-create')!.onclick = () => {
    const code = Math.random().toString(36).slice(2, 8).toUpperCase()
    showRoomUI(code)
  }

  document.getElementById('btn-join')!.onclick = () => {
    const code = (document.getElementById('input-code') as HTMLInputElement).value.trim().toUpperCase()
    if (code.length >= 4) showRoomUI(code)
  }

  function updatePlayerList(): void {
    if (!roomState) return
    const listEl = document.getElementById('player-list')!
    const allIds = [roomState.myId!, ...roomState.peerIds.filter(id => id !== roomState!.myId)]

    let html = ''
    for (const id of allIds) {
      const info = roomState.players.get(id)
      const name = info?.name ?? '???'
      const ready = info?.ready ?? false
      const isHost = id === roomState.hostId
      const isMe = id === roomState.myId
      const tag = [isHost ? 'host' : '', isMe ? 'you' : ''].filter(Boolean).join(', ')
      const tagStr = tag ? ` <span style="color:#888">(${tag})</span>` : ''
      const indicator = ready ? '<span style="color:#4f4">&#10003;</span>' : '<span style="color:#666">&#9679;</span>'
      html += `<div style="padding:2px 0">${indicator} ${name}${tagStr}</div>`
    }
    listEl.innerHTML = html

    const isHost = roomState.myId === roomState.hostId
    const totalPlayers = allIds.length
    const allReady = totalPlayers >= 2 && allIds.every(id => roomState!.players.get(id)?.ready)

    const btnStart = document.getElementById('btn-start') as HTMLButtonElement
    const startHint = document.getElementById('start-hint')!
    const hostSettings = document.getElementById('host-settings')!

    hostSettings.style.display = isHost ? '' : 'none'

    if (isHost) {
      btnStart.style.display = ''
      startHint.style.display = ''
      if (allReady) {
        btnStart.disabled = false
        btnStart.style.opacity = '1'
        startHint.textContent = `${totalPlayers} players ready`
        startHint.style.color = '#4f4'
      } else {
        btnStart.disabled = true
        btnStart.style.opacity = '0.4'
        const readyCount = allIds.filter(id => roomState!.players.get(id)?.ready).length
        startHint.textContent = `${readyCount}/${totalPlayers} ready${totalPlayers < 2 ? ' (need at least 2 players)' : ''}`
        startHint.style.color = '#888'
      }
    } else {
      btnStart.style.display = 'none'
      startHint.style.display = 'none'
    }
  }

  function showRoomUI(code: string): void {
    document.getElementById('lobby-create-join')!.style.display = 'none'
    document.getElementById('lobby-room')!.style.display = 'block'
    document.getElementById('room-code-display')!.textContent = `Room: ${code}`

    import('../net/party').then(({ connectToRoom }) => {
      roomState = connectToRoom(code, (seed, map, playerOrder, frogsPerTeam) => {
        div.remove()
        onGameStart(seed, map, playerOrder, frogsPerTeam, roomState!)
      }, (_seed) => {
        // restart handled in game
      }, null, () => {
        updatePlayerList()
      })

      // Handle fullSync for reconnecting players — starts the game with synced state
      roomState.onFullSync = (msg) => {
        // Reconnecting player: start game then apply snapshot
        // Pass the full sync message so startGame can apply positions/state
        const frogsPerTeam = msg.teams?.[0]?.frogIds?.length ?? 3
        // Build playerOrder from team data (using actual connection IDs)
        const playerOrder = msg.teams.map((t: any) => t.connectionId ?? t.playerId)
        div.remove()
        onGameStart(msg.seed ?? 0, 'dome', playerOrder, frogsPerTeam, roomState!, msg)
      }

      document.getElementById('btn-start')!.onclick = () => {
        if (roomState) {
          const seed = crypto.getRandomValues(new Uint32Array(1))[0]
          const allIds = [roomState.myId!, ...roomState.peerIds.filter(id => id !== roomState!.myId)]
          const frogsPerTeam = parseInt((document.getElementById('frogs-per-team') as HTMLSelectElement).value) || 3
          sendStart(roomState, seed, 'dome', allIds, frogsPerTeam)
          div.remove()
          onGameStart(seed, 'dome', allIds, frogsPerTeam, roomState)
        }
      }

      document.getElementById('btn-ready')!.onclick = () => {
        const name = (document.getElementById('player-name') as HTMLInputElement).value.trim() || 'Frog'
        if (roomState) {
          sendReady(roomState, name)
          const btn = document.getElementById('btn-ready') as HTMLButtonElement
          btn.disabled = true
          btn.textContent = 'Ready!'
          btn.style.opacity = '0.5'
        }
      }

      // Wire chooseTeam handler for reconnection
      roomState.onChooseTeam = (teams: string[]) => {
        showTeamChooser(teams)
      }

      // Wire rejected handler
      roomState.onRejected = () => {
        div.innerHTML = `
          <h1 style="font-size:2rem;margin:0;color:#e74c3c">Connection Rejected</h1>
          <p style="color:#888">No disconnected teams available to claim.</p>
          <button onclick="location.reload()" style="padding:8px 16px;cursor:pointer">Back to Lobby</button>
        `
      }
    })
  }

  function showTeamChooser(teams: string[]): void {
    const chooser = document.createElement('div')
    chooser.style.cssText = 'position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#1a1a2e;color:white;font-family:monospace;gap:16px;z-index:100'
    chooser.innerHTML = `
      <h2>Choose a Team to Rejoin</h2>
      <div id="team-buttons" style="display:flex;gap:12px;flex-wrap:wrap;justify-content:center"></div>
    `
    document.body.appendChild(chooser)

    const btnContainer = chooser.querySelector('#team-buttons')!
    for (const teamId of teams) {
      const btn = document.createElement('button')
      btn.textContent = teamId.replace('team-', 'Team ')
      btn.style.cssText = 'padding:12px 24px;font-size:1rem;cursor:pointer'
      btn.onclick = () => {
        if (roomState) {
          import('../net/party').then(({ sendClaimTeam }) => {
            sendClaimTeam(roomState!, teamId)
          })
        }
        chooser.remove()
        div.remove()
      }
      btnContainer.appendChild(btn)
    }
  }
}
