import type * as Party from 'partykit/server'

export default class Server implements Party.Server {
  private hostConnectionId: string | null = null

  constructor(readonly room: Party.Room) {}

  onConnect(conn: Party.Connection): void {
    const isHost = this.hostConnectionId === null
    if (isHost) this.hostConnectionId = conn.id

    // Send welcome to the new connection
    conn.send(JSON.stringify({
      t: 'welcome',
      hostId: this.hostConnectionId,
      yourId: conn.id,
    }))

    // Broadcast join event to others
    this.room.broadcast(
      JSON.stringify({ t: 'peerJoined', peerId: conn.id }),
      [conn.id],
    )
  }

  onMessage(message: string, sender: Party.Connection): void {
    let msg: { t: string }
    try { msg = JSON.parse(message) } catch { return }

    // Only host may send start/restart
    if (msg.t === 'start' || msg.t === 'restart') {
      if (sender.id !== this.hostConnectionId) return
    }

    // Stamp sender ID onto ready messages so clients know who readied up
    if (msg.t === 'ready') {
      const enriched = JSON.stringify({ ...msg, peerId: sender.id })
      this.room.broadcast(enriched, [sender.id])
      // Also echo back to sender so they see themselves in the player list
      sender.send(enriched)
      return
    }

    // Relay to all other connections
    this.room.broadcast(message, [sender.id])
  }

  onClose(conn: Party.Connection): void {
    this.room.broadcast(JSON.stringify({ t: 'peerLeft', peerId: conn.id }), [conn.id])
    if (conn.id === this.hostConnectionId) {
      // Transfer host to next connection if any
      const next = [...this.room.getConnections()][0]
      this.hostConnectionId = next?.id ?? null
      if (next) {
        this.room.broadcast(JSON.stringify({ t: 'hostChanged', hostId: this.hostConnectionId }))
      }
    }
  }
}
