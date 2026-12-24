// Online multiplayer — 100% static-hosting friendly.
// Primary transport: PeerJS (WebRTC P2P, public broker, room code -> peer id).
// Fallback transport: BroadcastChannel so multiple tabs in the same browser can
// always join a room even when the public relay is unreachable.
// Topology: host relays messages between its PeerJS connections and the local channel.

const PEER_PREFIX = 'sundrift3d-room-';
const LOCAL_PREFIX = 'hd3d-local-room-';
const STATE_INTERVAL_MS = 75;
const PEER_TIMEOUT_MS = 8000;

function randomId() {
  return `p-${Math.random().toString(36).slice(2, 9)}`;
}

function normalizeCode(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
}

function randomCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let out = '';
  for (let i = 0; i < 4; i++) out += letters[Math.floor(Math.random() * letters.length)];
  return out;
}

export class Multiplayer {
  constructor() {
    this.selfId = randomId();
    this.profileName = 'Driver';
    this.profile = { style: 'coupe', paint: '#1d4ed8' };
    this.roomCode = null;
    this.isHost = false;
    this._helloed = new Set();
    this.channel = null;
    this.peer = null; // PeerJS Peer instance
    this.hostConn = null; // client -> host connection
    this.conns = new Map(); // host: peerId -> DataConnection
    this.remotes = new Map(); // id -> { id, name, profile, state, lastSeen, via }
    this.localActive = false;
    this.lastSend = 0;
    this.connected = false;
    this.transport = 'offline'; // 'p2p' | 'local' | 'both' | 'offline'
    this.onStatus = null;
    this.onPlayers = null;
    this.onStates = null;
    this._joining = false;
    this._helloed = new Set(); // peer ids we have already greeted (prevents hello ping-pong)
    this._unloadHandler = () => this.leaveRoom(true);
    window.addEventListener('beforeunload', this._unloadHandler);
  }

  _status(text, kind = 'info') {
    if (this.onStatus) this.onStatus(text, kind);
  }

  setProfile(profile, name) {
    this.profileName = name || this.profileName;
    this.profile = { ...this.profile, ...profile };
  }

  _playerList() {
    const list = [{ id: this.selfId, name: this.profileName, style: this.profile.style, paint: this.profile.paint, mapId: this.profile.mapId || 'savanna', local: true, host: this.isHost }];
    for (const r of this.remotes.values()) {
      list.push({ id: r.id, name: r.name || 'Racer', style: r.profile?.style || 'coupe', paint: r.profile?.paint || '#e5e7eb', mapId: r.profile?.mapId || 'savanna', local: false, host: !!r.host });
    }
    return list;
  }

  _refreshPlayers() {
    if (this.onPlayers) this.onPlayers(this._playerList());
  }

  _emitStates() {
    if (!this.onStates) return;
    const now = performance.now();
    const out = [];
    for (const r of this.remotes.values()) {
      if (r.state && now - r.lastSeen < 5000) out.push({ id: r.id, ...r.state, name: r.name || r.state.name });
    }
    this.onStates(out);
  }

  // ---------------------------------------------------------------
  // Messaging core
  // ---------------------------------------------------------------

  _handleData(msg, via, fromConn = null) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.from === this.selfId) return;

    if (msg.type === 'hello') {
      const existing = this.remotes.get(msg.from);
      this.remotes.set(msg.from, {
        id: msg.from,
        name: msg.name || 'Racer',
        profile: msg.profile || {},
        state: existing?.state || null,
        lastSeen: existing?.lastSeen || performance.now(),
        via: via === 'host' ? 'host' : via,
        host: !!msg.host, // the host announces itself, so clients can follow its route pick
        peerId: fromConn ? fromConn.peer : (existing?.peerId || null),
      });
      // Reply so the newcomer learns about us — but only once per peer, and never reply to a reply
      // (otherwise two tabs would greet each other back and forth forever).
      if (!msg.reply && !this._helloed.has(msg.from)) {
        this._helloed.add(msg.from);
        const reply = { type: 'hello', from: this.selfId, name: this.profileName, profile: this.profile, host: this.isHost, reply: true };
        if (via === 'local') this._postLocal(reply);
        else if (via === 'host') {
          // relayed by the host: answer through our host connection so the host passes it on
          if (this.hostConn && this.hostConn.open) { try { this.hostConn.send(reply); } catch { /* */ } }
        } else if (via === 'peer') {
          // arrived from a client: echo our greeting to the other clients + local tabs
          if (fromConn) this._relayToPeers(reply, fromConn);
          if (this.isHost) this._postLocal(reply);
        }
      }
      this._refreshPlayers();
      return;
    }

    if (msg.type === 'state') {
      const existing = this.remotes.get(msg.from) || { id: msg.from, name: msg.state?.name || 'Racer', profile: {}, via };
      existing.state = msg.state || null;
      existing.lastSeen = performance.now();
      if (msg.name) existing.name = msg.name;
      existing.via = existing.via || via;
      if (typeof msg.host === 'boolean') existing.host = msg.host;
      if (fromConn) existing.peerId = fromConn.peer;
      this.remotes.set(msg.from, existing);
      // Host relays remote client states to everyone else
      if (this.isHost) {
        if (via === 'peer' && fromConn) this._relayToPeers(msg, fromConn);
        if (via === 'peer') this._postLocal(msg);
      }
      this._emitStates();
      return;
    }

    if (msg.type === 'leave') {
      if (this.remotes.delete(msg.from)) {
        this._refreshPlayers();
        this._emitStates();
        if (this.isHost && via === 'peer' && fromConn) this._relayToPeers(msg, fromConn);
        if (this.isHost && via === 'local') this._relayToPeers(msg, null);
      }
    }
  }

  _postLocal(msg) {
    if (!this.channel) return;
    try {
      this.channel.postMessage({ ...msg, from: msg.from || this.selfId });
    } catch {
      // channel closed
    }
  }

  _relayToPeers(msg, exceptConn) {
    const payload = { ...msg };
    for (const [, conn] of this.conns) {
      if (conn === exceptConn || !conn.open) continue;
      try { conn.send(payload); } catch { /* ignore */ }
    }
    // If the message originated from the host itself, also reach local tabs
    if (!exceptConn && msg.type !== 'hello') this._postLocal(payload);
  }

  _bindChannel(code) {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      this.channel = new BroadcastChannel(LOCAL_PREFIX + code);
      this.channel.onmessage = (ev) => {
        this.localActive = true;
        this._handleData(ev.data, 'local');
      };
    } catch {
      this.channel = null;
    }
  }

  _wireConn(conn) {
    conn.on('open', () => {
      if (this.isHost) {
        this.conns.set(conn.peer, conn);
        // Send our hello directly on the connection
        try { conn.send({ type: 'hello', from: this.selfId, name: this.profileName, profile: this.profile, host: this.isHost }); } catch { /* */ }
      }
      this._updateTransport();
    });
    conn.on('data', (data) => this._handleData(data, 'peer', this.isHost ? conn : null));
    conn.on('close', () => this._dropConn(conn));
    conn.on('error', () => this._dropConn(conn));
  }

  _dropConn(conn) {
    if (this.isHost) {
      this.conns.delete(conn.peer);
      // Remote clients that were only reachable through this conn vanish
      for (const [id, r] of this.remotes) {
        if (r.via === 'host' || r.peerId === conn.peer) this.remotes.delete(id);
      }
      this._refreshPlayers();
    } else if (this.hostConn === conn) {
      this.hostConn = null;
      this.remotes.clear();
      this._refreshPlayers();
      this._emitStates();
    }
    this._updateTransport();
  }

  _updateTransport() {
    const local = this.localActive;
    let p2p = false;
    if (this.isHost) p2p = !!(this.peer && this.peer.open) || this.conns.size > 0;
    else p2p = !!(this.hostConn && this.hostConn.open);
    // localActive may be set by our own hello? BroadcastChannel doesn't echo to self, so it only means real peers.
    this.transport = local && p2p ? 'both' : local ? 'local' : p2p ? 'p2p' : 'offline';
    this.connected = this.transport !== 'offline' || !!this.roomCode;
    if (this.roomCode) {
      const labels = {
        both: `Room ${this.roomCode} live — P2P + local tabs`,
        local: `Room ${this.roomCode} live — local tabs only (relay unavailable)`,
        p2p: `Room ${this.roomCode} live — PeerJS P2P`,
        offline: `Room ${this.roomCode} waiting for players…`,
      };
      this._status(labels[this.transport], this.transport === 'offline' ? 'warn' : 'ok');
    }
  }

  // ---------------------------------------------------------------
  // Public room API
  // ---------------------------------------------------------------

  async _loadPeer() {
    if (!navigator.onLine) throw new Error('offline');
    const mod = await import('peerjs');
    const Peer = mod.Peer || mod.default || mod;
    if (!Peer) throw new Error('peerjs unavailable');
    return Peer;
  }

  /** Create a room as host. Returns { ok, code, transport }. */
  async createRoom(profile, name) {
    this.leaveRoom(true);
    this.setProfile(profile || {}, name);
    const code = randomCode();
    this.roomCode = code;
    this.isHost = true;
    this._bindChannel(code);
    this._postLocal({ type: 'hello', name: this.profileName, profile: this.profile, host: true });
    this._status(`Creating room ${code}…`, 'info');
    this._refreshPlayers();

    // Attempt the PeerJS host in parallel (non-blocking for local play)
    (async () => {
      try {
        const Peer = await this._loadPeer();
        await new Promise((resolve, reject) => {
          const peer = new Peer(PEER_PREFIX + code, { debug: 1 });
          let settled = false;
          const timer = setTimeout(() => {
            if (!settled) { settled = true; reject(new Error('timeout')); }
          }, PEER_TIMEOUT_MS);
          peer.on('open', () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (this.roomCode !== code) { try { peer.destroy(); } catch { /* */ } reject(new Error('stale')); return; }
            this.peer = peer;
            peer.on('connection', (conn) => {
              if (this.roomCode !== code) return;
              this._wireConn(conn);
            });
            peer.on('disconnected', () => {
              if (!peer.destroyed) { try { peer.reconnect(); } catch { /* */ } }
            });
            peer.on('error', (err) => {
              if (this.roomCode === code) this._status(`P2P room error: ${err.type || err.message || 'unknown'} — local tabs still work`, 'warn');
            });
            resolve();
          });
          peer.on('error', (err) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            try { peer.destroy(); } catch { /* */ }
            reject(err);
          });
        });
      } catch {
        if (this.roomCode === code) {
          this._status(`Room ${code} is local-tab only (P2P relay not reachable — works with multiple tabs on this browser)`, 'warn');
        }
      }
      this._updateTransport();
    })();

    return { ok: true, code, transport: 'local+p2p' };
  }

  /** Join a room by 4-letter code. Resolves { ok, message, transport }. */
  async joinRoom(rawCode, profile, name) {
    const code = normalizeCode(rawCode);
    if (code.length !== 4) return { ok: false, message: 'Enter a 4-letter room code.' };
    this.leaveRoom(true);
    this.setProfile(profile || {}, name);
    this.roomCode = code;
    this.isHost = false;
    this._joining = true;
    this._bindChannel(code);
    this._status(`Joining room ${code}…`, 'info');
    this._refreshPlayers();

    let localHeard = false;
    const localProbe = () => {
      if (this.localActive) localHeard = true;
    };
    const prevHandle = this._handleData;
    // Post hello over the local channel; local tabs reply with their hello
    this._postLocal({ type: 'hello', name: this.profileName, profile: this.profile, host: false });

    const result = await new Promise((resolve) => {
      let done = false;
      const finish = (res) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        clearInterval(probe);
        this._joining = false;
        resolve(res);
      };
      const probe = setInterval(() => {
        localProbe();
        if (localHeard) {
          finish({ ok: true, message: `Joined room ${code} via local tabs`, transport: 'local' });
        }
      }, 120);
      const timer = setTimeout(() => {
        if (this.localActive) finish({ ok: true, message: `Joined room ${code} via local tabs`, transport: 'local' });
        else finish({ ok: false, message: `No host answered for room ${code}. Check the code, or ask the host to keep the Online tab open.` });
      }, PEER_TIMEOUT_MS);

      this._connectAsClient(code).then((conn) => {
        if (conn) finish({ ok: true, message: `Joined room ${code} via PeerJS P2P`, transport: 'p2p' });
      }).catch((err) => {
        if (err && err.type === 'peer-unavailable') {
          if (this.localActive) return; // local finish will handle
          finish({ ok: false, message: `No host found for room ${code}. Make sure the host is still on the Online screen.` });
        }
        // other errors: let the timeout/local probe decide
      });
    });

    if (!result.ok) {
      this.leaveRoom(true);
      return result;
    }
    this._postLocal({ type: 'hello', name: this.profileName, profile: this.profile, host: false });
    // Give the handshake a beat, then report status
    await new Promise((r) => setTimeout(r, 250));
    this._updateTransport();
    if (this.transport === 'offline') this._status(result.message, 'ok');
    return result;
  }

  _connectAsClient(code) {
    return new Promise((resolve, reject) => {
      const targetId = PEER_PREFIX + code;
      let peerRef = null;
      this._loadPeer().then((Peer) => {
        if (this.roomCode !== code || this.isHost) throw new Error('stale');
        const peer = new Peer(undefined, { debug: 1 });
        peerRef = peer;
        this.peer = peer;
        let opened = false;
        const kill = () => {
          try { peer.destroy(); } catch { /* */ }
          if (this.peer === peer) this.peer = null;
        };
        peer.on('open', () => {
          if (this.roomCode !== code || this.isHost) { kill(); reject(new Error('stale')); return; }
          const conn = peer.connect(targetId, { reliable: true });
          this.hostConn = conn;
          const openTimer = setTimeout(() => {
            if (!opened) { reject(new Error('connect-timeout')); }
          }, 6500);
          conn.on('open', () => {
            opened = true;
            clearTimeout(openTimer);
            try { conn.send({ type: 'hello', from: this.selfId, name: this.profileName, profile: this.profile, host: false }); } catch { /* */ }
            this._wireConn(conn);
            this._updateTransport();
            resolve(conn);
          });
          conn.on('error', (e) => { if (!opened) reject(e); });
          conn.on('close', () => {
            if (!opened) reject(new Error('conn-closed'));
            else this._dropConn(conn);
          });
        });
        peer.on('error', (err) => {
          if (!opened) {
            kill();
            reject(err);
          } else if (this.roomCode === code) {
            this._status(`P2P connection issue (${err.type || 'error'}) — ${this.localActive ? 'local tabs still connected' : 'reconnecting…'}`, 'warn');
          }
        });
      }).catch((err) => reject(err));
      // Note: host-side PeerJS may also call back into our peer; not used for clients.
    });
  }

  leaveRoom(silent = false) {
    const code = this.roomCode;
    if (code) {
      try { this._postLocal({ type: 'leave' }); } catch { /* */ }
    }
    if (this.hostConn) {
      try { this.hostConn.send({ type: 'leave', from: this.selfId }); this.hostConn.close(); } catch { /* */ }
      this.hostConn = null;
    }
    for (const [, conn] of this.conns) {
      try { conn.send({ type: 'leave', from: this.selfId }); conn.close(); } catch { /* */ }
    }
    this.conns.clear();
    if (this.peer) {
      try { this.peer.destroy(); } catch { /* */ }
      this.peer = null;
    }
    if (this.channel) {
      try { this.channel.close(); } catch { /* */ }
      this.channel = null;
    }
    this.remotes.clear();
    this.roomCode = null;
    this.isHost = false;
    this.localActive = false;
    this.transport = 'offline';
    this.connected = false;
    this._joining = false;
    if (!silent) {
      this._status('Not connected', 'off');
      this._refreshPlayers();
      this._emitStates();
    }
  }

  /** Called each frame by main; throttled internally. */
  sendState(state) {
    if (!this.roomCode || !state) return;
    const now = performance.now();
    if (now - this.lastSend < STATE_INTERVAL_MS) return;
    this.lastSend = now;
    const msg = { type: 'state', from: this.selfId, name: this.profileName, host: this.isHost, state };
    this._postLocal(msg);
    if (this.isHost) {
      for (const [, conn] of this.conns) {
        if (conn.open) { try { conn.send(msg); } catch { /* */ } }
      }
    } else if (this.hostConn && this.hostConn.open) {
      try { this.hostConn.send(msg); } catch { /* */ }
    }
  }

  getRemoteStates() {
    const now = performance.now();
    const out = [];
    for (const r of this.remotes.values()) {
      if (r.state && now - r.lastSeen < 5000) out.push({ id: r.id, ...r.state, name: r.name || r.state.name });
    }
    return out;
  }

  getPlayers() {
    return this._playerList();
  }

  dispose() {
    this.leaveRoom(true);
    window.removeEventListener('beforeunload', this._unloadHandler);
  }
}

export { normalizeCode };
