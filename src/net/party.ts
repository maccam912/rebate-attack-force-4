import PartySocket from 'partysocket'
import type { Msg, InputFrame, FrogSyncData, CrateSyncData } from '../core/types'
import type { LockstepBuffer } from './lockstep'
import { addInputFrame, markPlayerDisconnected } from './lockstep'

export type RoomState = {
  socket: PartySocket
  hostId: string | null
  myId: string | null
  peerIds: string[]
  playerOrder: string[]
  players: Map<string, { name: string; ready: boolean }>
  onStart: (seed: number, map: string, playerOrder: string[]) => void
  onRestart: (seed: number) => void
  onPeerChange?: () => void
}

export function connectToRoom(
  roomCode: string,
  onStart: RoomState['onStart'],
  onRestart: RoomState['onRestart'],
  buf: LockstepBuffer | null,
  onPeerChange?: () => void,
): RoomState {
  const socket = new PartySocket({ host: location.host, room: roomCode })
  const state: RoomState = {
    socket, hostId: null, myId: null, peerIds: [], playerOrder: [], players: new Map(), onStart, onRestart, onPeerChange,
  }

  socket.addEventListener('message', (ev) => {
    const msg: Msg = JSON.parse(ev.data)
    switch (msg.t) {
      case 'welcome':
        state.hostId = msg.hostId
        state.myId = msg.yourId
        // If joining an existing room, the host is already there
        if (msg.hostId !== msg.yourId && !state.peerIds.includes(msg.hostId)) {
          state.peerIds.push(msg.hostId)
        }
        state.onPeerChange?.()
        break
      case 'ready':
        state.players.set(msg.peerId, { name: msg.name, ready: true })
        state.onPeerChange?.()
        break
      case 'peerJoined':
        if (!state.peerIds.includes(msg.peerId)) state.peerIds.push(msg.peerId)
        state.onPeerChange?.()
        break
      case 'peerLeft':
        state.peerIds = state.peerIds.filter(id => id !== msg.peerId)
        state.players.delete(msg.peerId)
        state.onPeerChange?.()
        break
      case 'hostChanged':
        state.hostId = msg.hostId
        break
      case 'start':
        state.playerOrder = msg.playerOrder
        state.onStart(msg.seed, msg.map, msg.playerOrder)
        break
      case 'restart':
        state.onRestart(msg.seed)
        break
      case 'input':
        if (buf) addInputFrame(buf, msg.playerId, msg.tick, msg.frame)
        break
    }
  })

  socket.addEventListener('close', () => {
    if (buf && state.myId) markPlayerDisconnected(buf, state.myId)
  })

  return state
}

export function sendInput(state: RoomState, playerId: string, tick: number, frame: InputFrame): void {
  state.socket.send(JSON.stringify({ t: 'input', tick, playerId, frame }))
}

export function sendStateSync(state: RoomState, tick: number, frogs: FrogSyncData[], crates: CrateSyncData[]): void {
  if (state.myId !== state.hostId) return
  state.socket.send(JSON.stringify({ t: 'stateSync', tick, frogs, crates }))
}

export function sendReady(state: RoomState, name: string): void {
  state.socket.send(JSON.stringify({ t: 'ready', name }))
}

export function sendStart(state: RoomState, seed: number, map: string, playerOrder: string[]): void {
  if (state.myId !== state.hostId) return
  state.socket.send(JSON.stringify({ t: 'start', seed, map, playerOrder }))
}

export function sendRestart(state: RoomState, seed: number): void {
  if (state.myId !== state.hostId) return
  state.socket.send(JSON.stringify({ t: 'restart', seed }))
}
