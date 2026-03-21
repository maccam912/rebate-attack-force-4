import type * as Party from 'partykit/server'

export default class Server implements Party.Server {
  private hostConnectionId: string | null = null
  private gameStarted = false
  private teamAssignments = new Map<string, string>() // peerId → teamId
  private disconnectedTeams = new Set<string>()
  private lastHeartbeat = new Map<string, number>() // peerId → timestamp ms
  private heartbeatInterval: ReturnType<typeof setInterval> | null = null

  constructor(readonly room: Party.Room) {}

  onConnect(conn: Party.Connection): void {
    const isHost = this.hostConnectionId === null
    if (isHost) this.hostConnectionId = conn.id

    this.lastHeartbeat.set(conn.id, Date.now())

    // Start heartbeat checker if not already running
    if (!this.heartbeatInterval) {
      this.heartbeatInterval = setInterval(() => this.checkHeartbeats(), 3000)
    }

    if (this.gameStarted) {
      // Reconnection attempt
      const disconnectedList = [...this.disconnectedTeams]
      if (disconnectedList.length === 0) {
        conn.send(JSON.stringify({ t: 'rejectedFull' }))
        conn.close()
        return
      }

      if (disconnectedList.length === 1) {
        // Auto-assign
        const teamId = disconnectedList[0]
        this.assignTeam(conn.id, teamId)
        conn.send(JSON.stringify({ t: 'welcome', hostId: this.hostConnectionId, yourId: conn.id }))
        this.room.broadcast(
          JSON.stringify({ t: 'playerReconnected', peerId: conn.id, teamId }),
        )
      } else {
        // Let player choose
        conn.send(JSON.stringify({ t: 'welcome', hostId: this.hostConnectionId, yourId: conn.id }))
        conn.send(JSON.stringify({ t: 'chooseTeam', teams: disconnectedList }))
      }
      return
    }

    // Normal lobby join
    conn.send(JSON.stringify({
      t: 'welcome',
      hostId: this.hostConnectionId,
      yourId: conn.id,
    }))

    this.room.broadcast(
      JSON.stringify({ t: 'peerJoined', peerId: conn.id }),
      [conn.id],
    )
  }

  onMessage(message: string, sender: Party.Connection): void {
    let msg: { t: string; [key: string]: any }
    try { msg = JSON.parse(message) } catch { return }

    // Heartbeat — just update timestamp, don't relay
    if (msg.t === 'heartbeat') {
      this.lastHeartbeat.set(sender.id, Date.now())
      return
    }

    // Team claim during reconnection
    if (msg.t === 'claimTeam') {
      const teamId = msg.teamId as string
      if (!this.disconnectedTeams.has(teamId)) {
        sender.send(JSON.stringify({ t: 'rejectedFull' }))
        return
      }
      this.assignTeam(sender.id, teamId)
      this.room.broadcast(
        JSON.stringify({ t: 'playerReconnected', peerId: sender.id, teamId }),
      )
      return
    }

    // Only host may send start/restart
    if (msg.t === 'start' || msg.t === 'restart') {
      if (sender.id !== this.hostConnectionId) return
    }

    // Targeted fullSync — route only to specified connection
    if (msg.t === 'fullSync' && msg.target) {
      const target = msg.target as string
      for (const conn of this.room.getConnections()) {
        if (conn.id === target) {
          conn.send(message)
          return
        }
      }
      return
    }

    if (msg.t === 'start') {
      this.gameStarted = true
      // Set up team assignments
      const playerOrder = msg.playerOrder as string[]
      for (let i = 0; i < playerOrder.length; i++) {
        this.teamAssignments.set(playerOrder[i], `team-${i}`)
      }
    }

    // Stamp sender ID onto ready messages
    if (msg.t === 'ready') {
      const enriched = JSON.stringify({ ...msg, peerId: sender.id })
      this.room.broadcast(enriched, [sender.id])
      sender.send(enriched)
      return
    }

    // Relay to all other connections
    this.room.broadcast(message, [sender.id])
  }

  onClose(conn: Party.Connection): void {
    this.lastHeartbeat.delete(conn.id)

    if (this.gameStarted) {
      const teamId = this.teamAssignments.get(conn.id)
      if (teamId) {
        this.disconnectedTeams.add(teamId)
        this.teamAssignments.delete(conn.id)
        this.room.broadcast(
          JSON.stringify({ t: 'playerDisconnected', peerId: conn.id, teamId }),
        )
      }
    } else {
      this.room.broadcast(
        JSON.stringify({ t: 'peerLeft', peerId: conn.id }),
        [conn.id],
      )
    }

    if (conn.id === this.hostConnectionId) {
      const next = [...this.room.getConnections()][0]
      this.hostConnectionId = next?.id ?? null
      if (next) {
        this.room.broadcast(JSON.stringify({ t: 'hostChanged', hostId: this.hostConnectionId }))
      }
    }

    // Clean up interval if no connections remain
    if ([...this.room.getConnections()].length === 0 && this.heartbeatInterval) {
      clearInterval(this.heartbeatInterval)
      this.heartbeatInterval = null
    }
  }

  private checkHeartbeats(): void {
    if (!this.gameStarted) return
    const now = Date.now()
    const timeout = 10_000 // 10 seconds

    for (const conn of this.room.getConnections()) {
      const last = this.lastHeartbeat.get(conn.id) ?? 0
      if (now - last > timeout) {
        const teamId = this.teamAssignments.get(conn.id)
        if (teamId && !this.disconnectedTeams.has(teamId)) {
          this.disconnectedTeams.add(teamId)
          this.teamAssignments.delete(conn.id)
          this.room.broadcast(
            JSON.stringify({ t: 'playerDisconnected', peerId: conn.id, teamId }),
          )
        }
      }
    }
  }

  private assignTeam(peerId: string, teamId: string): void {
    // Remove old assignment for this team
    for (const [pid, tid] of this.teamAssignments) {
      if (tid === teamId) this.teamAssignments.delete(pid)
    }
    this.teamAssignments.set(peerId, teamId)
    this.disconnectedTeams.delete(teamId)
  }
}
