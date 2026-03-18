import PartySocket from 'partysocket'
import type { Msg, InputFrame } from '../core/types'
import type { LockstepBuffer } from './lockstep'
import { addInputFrame, markPlayerDisconnected } from './lockstep'

export type RoomState = {
  socket: PartySocket
  hostId: string | null
  myId: string | null
  playerOrder: string[]
  players: Map<string, { name: string; ready: boolean }>
  onStart: (seed: number, map: string, playerOrder: string[]) => void
  onRestart: (seed: number) => void
}

export function connectToRoom(
  roomCode: string,
  onStart: RoomState['onStart'],
  onRestart: RoomState['onRestart'],
  buf: LockstepBuffer | null,
): RoomState {
  const socket = new PartySocket({ host: location.host, room: roomCode })
  const state: RoomState = {
    socket, hostId: null, myId: null, playerOrder: [], players: new Map(), onStart, onRestart,
  }

  socket.addEventListener('message', (ev) => {
    const msg: Msg = JSON.parse(ev.data)
    switch (msg.t) {
      case 'welcome':
        state.hostId = msg.hostId
        state.myId = msg.yourId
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
