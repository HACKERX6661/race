import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import type { TimePreset, WeatherMode } from './src/game/types.ts';
import type { ClientMessage, ServerMessage } from './src/multiplayer/protocol.ts';
import { RoomManager, normalizeRoomCode } from './src/multiplayer/roomManager.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

interface HttpPeerSession {
  lastSeen: number;
  queue: ServerMessage[];
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Allow CORS & JSON parsing on /api/* so WebSocket-blocked proxies or external static hosts connect cleanly
  app.use('/api', (req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json({ limit: '64kb' }));

  const server = http.createServer(app);
  const manager = new RoomManager();
  const sockets = new Map<string, WebSocket>();
  const httpSessions = new Map<string, HttpPeerSession>();
  let nextClientNum = 1;

  const sendTo = (clientId: string, msg: ServerMessage) => {
    const ws = sockets.get(clientId);
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
      return;
    }
    const httpSess = httpSessions.get(clientId);
    if (httpSess) {
      httpSess.queue.push(msg);
      if (httpSess.queue.length > 80) {
        httpSess.queue.shift();
      }
    }
  };

  const broadcastRoom = (code: string, msg: ServerMessage, excludeClientId?: string) => {
    const memberIds = manager.getRoomMemberIds(code, excludeClientId);
    const serialized = JSON.stringify(msg);
    for (const id of memberIds) {
      const ws = sockets.get(id);
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(serialized);
        continue;
      }
      const httpSess = httpSessions.get(id);
      if (httpSess) {
        httpSess.queue.push(msg);
        if (httpSess.queue.length > 80) {
          httpSess.queue.shift();
        }
      }
    }
  };

  const handleClientMessage = (clientId: string, msg: ClientMessage) => {
    if (!msg || typeof msg.type !== 'string') return;

    switch (msg.type) {
      case 'room:create': {
        const tp: TimePreset =
          msg.timePreset === 'day' || msg.timePreset === 'sunset' || msg.timePreset === 'night'
            ? msg.timePreset
            : 'sunrise';
        const wm: WeatherMode =
          msg.weather === 'rain' || msg.weather === 'snow' ? msg.weather : 'clear';
        const created = manager.createRoom(clientId, msg.playerName, tp, wm, undefined, Boolean(msg.devRoom));
        sendTo(clientId, {
          type: 'room:joined',
          code: created.code,
          playerId: clientId,
          isHost: true,
          players: Array.from(created.room.players.values()),
          world: created.room.world,
          chat: created.room.chat,
        });
        break;
      }
      case 'room:join': {
        const joined = manager.joinRoom(clientId, msg.code, msg.playerName);
        if (!joined.ok) {
          sendTo(clientId, { type: 'room:error', message: joined.error });
          return;
        }
        sendTo(clientId, {
          type: 'room:joined',
          code: joined.room.code,
          playerId: clientId,
          isHost: joined.room.hostId === clientId,
          players: Array.from(joined.room.players.values()),
          world: joined.room.world,
          chat: joined.room.chat,
        });
        broadcastRoom(joined.room.code, { type: 'player:joined', player: joined.player }, clientId);
        break;
      }
      case 'room:leave': {
        const left = manager.leaveRoom(clientId);
        if (left && !left.roomDeleted) {
          broadcastRoom(left.code, {
            type: 'player:left',
            playerId: left.playerId,
            newHostId: left.newHostId,
          });
        }
        break;
      }
      case 'player:state': {
        const updated = manager.updatePlayerState(clientId, msg.state);
        if (updated) {
          broadcastRoom(updated.code, { type: 'player:state', player: updated.player }, clientId);
        }
        break;
      }
      case 'player:shoot': {
        const res = manager.processShoot(clientId, msg);
        if (res) {
          broadcastRoom(
            res.code,
            {
              type: 'player:shot',
              shooterId: res.shooterId,
              originX: res.originX,
              originY: res.originY,
              originZ: res.originZ,
              dirX: res.dirX,
              dirY: res.dirY,
              dirZ: res.dirZ,
              weapon: res.weapon,
              hitX: res.hitX,
              hitY: res.hitY,
              hitZ: res.hitZ,
            },
            clientId,
          );
          if (res.hitTarget) {
            broadcastRoom(res.code, {
              type: 'player:hit',
              targetId: res.hitTarget.targetId,
              shooterId: res.shooterId,
              shooterName: res.shooterName,
              damage: res.hitTarget.damage,
              weapon: res.weapon,
              fatal: res.hitTarget.fatal,
            });
          }
        }
        break;
      }
      case 'world:sync': {
        const synced = manager.syncWorld(clientId, msg);
        if (synced) {
          broadcastRoom(synced.code, {
            type: 'world:sync',
            world: synced.world,
            byPlayerId: clientId,
          });
        }
        break;
      }
      case 'dev:gift': {
        const giftRes = manager.processDevGift(clientId, msg.targetPlayerId, msg.gift);
        if (giftRes) {
          broadcastRoom(giftRes.code, {
            type: 'dev:gift',
            gift: giftRes.gift,
            fromPlayerId: giftRes.fromPlayerId,
            fromPlayerName: giftRes.fromPlayerName,
            targetPlayerId: giftRes.targetPlayerId,
          });
        }
        break;
      }
      case 'dev:kick': {
        const kickRes = manager.processDevKick(clientId, msg.targetPlayerId, msg.mode);
        if (kickRes) {
          sendTo(kickRes.targetPlayerId, {
            type: 'dev:kicked',
            targetPlayerId: kickRes.targetPlayerId,
            targetName: kickRes.targetName,
            mode: kickRes.mode,
            byPlayerName: kickRes.byPlayerName,
          });
          const left = manager.leaveRoom(kickRes.targetPlayerId);
          if (left && !left.roomDeleted) {
            broadcastRoom(left.code, {
              type: 'player:left',
              playerId: left.playerId,
              newHostId: left.newHostId,
            });
          }
        }
        break;
      }
      case 'room:chat': {
        const chatRes = manager.addChat(clientId, msg.text);
        if (chatRes) {
          broadcastRoom(chatRes.code, { type: 'room:chat', message: chatRes.message });
        }
        break;
      }
    }
  };

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: manager.getRoomCount(), transport: 'ws+http' });
  });

  // Öffentliche Serverliste: Räume, denen jeder ohne Code beitreten kann
  app.get('/api/mp/rooms', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, rooms: manager.listPublicRooms() });
  });

  // HTTP REST + Polling transport endpoints (seamless fallback when WebSocket upgrade is blocked by proxy)
  app.post('/api/mp/create', (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      playerName?: string;
      timePreset?: TimePreset;
      weather?: WeatherMode;
      devRoom?: boolean;
    };
    const clientId = `h-${nextClientNum++}-${Math.random().toString(36).slice(2, 6)}`;
    httpSessions.set(clientId, { lastSeen: Date.now(), queue: [] });

    const tp: TimePreset =
      body.timePreset === 'day' || body.timePreset === 'sunset' || body.timePreset === 'night'
        ? body.timePreset
        : 'sunrise';
    const wm: WeatherMode = body.weather === 'rain' || body.weather === 'snow' ? body.weather : 'clear';
    const created = manager.createRoom(clientId, body.playerName ?? 'Player', tp, wm, undefined, Boolean(body.devRoom));

    res.json({
      ok: true,
      code: created.code,
      playerId: clientId,
      isHost: true,
      players: Array.from(created.room.players.values()),
      world: created.room.world,
      chat: created.room.chat,
    });
  });

  app.post('/api/mp/join', (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      code?: string;
      playerName?: string;
    };
    const clientId = `h-${nextClientNum++}-${Math.random().toString(36).slice(2, 6)}`;
    const joined = manager.joinRoom(clientId, body.code ?? '', body.playerName ?? 'Player');
    if (!joined.ok) {
      res.json({ ok: false, error: joined.error });
      return;
    }

    httpSessions.set(clientId, { lastSeen: Date.now(), queue: [] });
    broadcastRoom(joined.room.code, { type: 'player:joined', player: joined.player }, clientId);

    res.json({
      ok: true,
      code: joined.room.code,
      playerId: clientId,
      isHost: joined.room.hostId === clientId,
      players: Array.from(joined.room.players.values()),
      world: joined.room.world,
      chat: joined.room.chat,
    });
  });

  app.get('/api/mp/poll', (req, res) => {
    const playerId = typeof req.query.playerId === 'string' ? req.query.playerId : '';
    const code = normalizeRoomCode(typeof req.query.code === 'string' ? req.query.code : '');
    const room = manager.getRoomForSocket(playerId);
    const sess = httpSessions.get(playerId);
    if (!room || !sess || (code && room.code !== code)) {
      // Wurde der Peer gerade vom Developer-Host gekickt/gebannt, zuerst die Benachrichtigung zustellen.
      const kickMsg = sess?.queue.find((m) => m.type === 'dev:kicked');
      if (sess && kickMsg) {
        httpSessions.delete(playerId);
        res.json({ ok: true, isHost: false, players: [], world: room?.world, events: [kickMsg] });
        return;
      }
      res.json({ ok: false, error: 'Raum wurde beendet oder Verbindung abgelaufen.' });
      return;
    }

    sess.lastSeen = Date.now();
    const events = sess.queue.splice(0, sess.queue.length);
    res.json({
      ok: true,
      isHost: room.hostId === playerId,
      players: Array.from(room.players.values()),
      world: room.world,
      events,
    });
  });

  app.post('/api/mp/action', (req, res) => {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      playerId?: string;
      payload?: ClientMessage;
    };
    const playerId = typeof body.playerId === 'string' ? body.playerId : '';
    const sess = httpSessions.get(playerId);
    if (sess) sess.lastSeen = Date.now();

    if (body.payload && typeof body.payload === 'object') {
      handleClientMessage(playerId, body.payload);
      if (body.payload.type === 'room:leave') {
        httpSessions.delete(playerId);
      }
    }
    res.json({ ok: true });
  });

  // Prune stale HTTP polling peers if browser tab closes without room:leave
  const httpCleanupInterval = setInterval(() => {
    const now = Date.now();
    for (const [clientId, sess] of httpSessions.entries()) {
      if (now - sess.lastSeen > 25000) {
        httpSessions.delete(clientId);
        const left = manager.leaveRoom(clientId);
        if (left && !left.roomDeleted) {
          broadcastRoom(left.code, {
            type: 'player:left',
            playerId: left.playerId,
            newHostId: left.newHostId,
          });
        }
      }
    }
  }, 10000);

  const wss = new WebSocketServer({ noServer: true });

  wss.on('error', (err) => {
    console.error('WebSocketServer error:', err);
  });

  server.on('upgrade', (req, socket, head) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (reqUrl.pathname !== '/ws') {
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    const socketId = `p-${nextClientNum++}-${Math.random().toString(36).slice(2, 6)}`;
    sockets.set(socketId, ws);
    let alive = true;

    ws.on('pong', () => {
      alive = true;
    });

    ws.on('error', () => {
      // Prevent unhandled socket error from crashing Node
    });

    ws.on('message', (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(String(raw)) as ClientMessage;
      } catch {
        sendTo(socketId, { type: 'room:error', message: 'Invalid WebSocket payload' });
        return;
      }

      try {
        handleClientMessage(socketId, msg);
      } catch (err) {
        console.error('WS handler error:', err);
        sendTo(socketId, { type: 'room:error', message: 'Interner Serverfehler bei der Aktion.' });
      }
    });

    const heartbeat = setInterval(() => {
      if (!alive) {
        ws.terminate();
        return;
      }
      alive = false;
      if (ws.readyState === WebSocket.OPEN) {
        ws.ping();
      }
    }, 20000);

    ws.on('close', () => {
      clearInterval(heartbeat);
      sockets.delete(socketId);
      const left = manager.leaveRoom(socketId);
      if (left && !left.roomDeleted) {
        broadcastRoom(left.code, {
          type: 'player:left',
          playerId: left.playerId,
          newHostId: left.newHostId,
        });
      }
    });
  });

  // Never fall through to SPA HTML on unknown /api/* routes
  app.use('/api', (_req, res) => {
    res.status(404).json({ ok: false, error: 'API endpoint not found' });
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.get('/vice-coast-1zu1.html', (_req, res) => {
      const standalonePath = path.join(distDir, 'vice-coast-1zu1.html');
      if (!fs.existsSync(standalonePath)) {
        res.status(404).send('Standalone bundle missing');
        return;
      }
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="vice-coast-1zu1.html"');
      res.sendFile(standalonePath);
    });
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (!fs.existsSync(indexPath)) {
        res.status(503).send('App build is missing. Run npm run build first.');
        return;
      }
      res.sendFile(indexPath);
    });
  }

  // Global Express JSON error handler
  app.use((err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('Express error:', err);
    if (req.path.startsWith('/api/')) {
      res.status(500).json({ ok: false, error: 'Serverfehler beim Verarbeiten der Anfrage.' });
      return;
    }
    res.status(500).send('Internal Server Error');
  });

  server.on('close', () => {
    clearInterval(httpCleanupInterval);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Vice Coast server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
