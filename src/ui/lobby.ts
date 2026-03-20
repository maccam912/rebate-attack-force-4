import type { RoomState } from '../net/party'
import { sendReady, sendStart } from '../net/party'

export function showLobby(onGameStart: (seed: number, map: string, playerOrder: string[], roomState: RoomState) => void): void {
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
      <div id="player-list" style="margin:12px 0;min-height:60px"></div>
      <input id="player-name" placeholder="Your name" style="padding:8px;font-size:1rem">
      <button id="btn-ready" style="padding:8px 16px;font-size:1rem;cursor:pointer;margin-left:8px">Ready</button>
      <button id="btn-start" style="padding:8px 16px;font-size:1rem;cursor:pointer;margin-left:8px;display:none">Start Game</button>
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

  function showRoomUI(code: string): void {
    document.getElementById('lobby-create-join')!.style.display = 'none'
    document.getElementById('lobby-room')!.style.display = 'block'
    document.getElementById('room-code-display')!.textContent = `Room: ${code}`

    import('../net/party').then(({ connectToRoom }) => {
      roomState = connectToRoom(code, (seed, map, playerOrder) => {
        // Joiners reach here when they receive the 'start' broadcast
        div.remove()
        onGameStart(seed, map, playerOrder, roomState!)
      }, (_seed) => {
        // restart handled in game
      }, null, () => {
        // Update player count whenever peers join/leave
        const count = 1 + (roomState?.peerIds.length ?? 0)
        document.getElementById('player-list')!.textContent = `${count} player${count === 1 ? '' : 's'} connected`
      })

      document.getElementById('btn-start')!.onclick = () => {
        if (roomState) {
          const seed = crypto.getRandomValues(new Uint32Array(1))[0]
          // Build player order: host first, then peers in join order
          const playerOrder = [roomState.myId!, ...roomState.peerIds]
          sendStart(roomState, seed, 'dome', playerOrder)
          // Host doesn't receive its own broadcast — trigger start locally
          div.remove()
          onGameStart(seed, 'dome', playerOrder, roomState)
        }
      }
      document.getElementById('btn-ready')!.onclick = () => {
        const name = (document.getElementById('player-name') as HTMLInputElement).value.trim() || 'Frog'
        if (roomState) {
          sendReady(roomState, name)
          document.getElementById('btn-start')!.style.display = roomState.myId === roomState.hostId ? '' : 'none'
        }
      }
    })
  }
}
