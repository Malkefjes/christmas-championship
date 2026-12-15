import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import QRCode from 'qrcode';
import { WebSocketServer, WebSocket } from 'ws';
import type { ClientMessage, ServerMessage } from '../shared/types.js';
import { getLocalLanIp } from './network.js';
import { MediaManager } from './media.js';
import { loadContent } from './contentLoader.js';
import { GameEngine } from './gameEngine.js';

const PORT = Number(process.env.PORT || 3000);
const HOST_PIN = process.env.HOST_PIN || '2512';
const LANG = process.env.GAME_LANG || 'en';

interface ClientMeta {
  ws: WebSocket;
  role: 'tv' | 'player' | 'unknown';
  playerId?: string;
  isAuthedHost: boolean;
  isAlive: boolean;
}

function resolveEnvPublicBaseUrl(): string | null {
  if (process.env.PUBLIC_URL) {
    return process.env.PUBLIC_URL.replace(/\/+$/, '');
  }
  if (process.env.RENDER_EXTERNAL_URL) {
    return process.env.RENDER_EXTERNAL_URL.replace(/\/+$/, '');
  }
  if (process.env.RAILWAY_PUBLIC_DOMAIN) {
    return `https://${process.env.RAILWAY_PUBLIC_DOMAIN.replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;
  }
  if (process.env.FLY_APP_NAME) {
    return `https://${process.env.FLY_APP_NAME}.fly.dev`;
  }
  return null;
}

async function makeQrDataUrl(url: string): Promise<string> {
  return QRCode.toDataURL(url, {
    width: 360,
    margin: 2,
    color: {
      dark: '#06110e',
      light: '#f7f4ec',
    },
  });
}

export async function startServer(port = PORT): Promise<{
  server: http.Server;
  engine: GameEngine;
  joinUrl: string;
}> {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());

  const lanIp = getLocalLanIp();
  const envBase = resolveEnvPublicBaseUrl();
  const isCloudInit = Boolean(envBase);
  const initialJoinUrl = envBase ? `${envBase}/play` : `http://${lanIp}:${port}/play`;
  const tvUrl = envBase ?? `http://localhost:${port}`;
  const initialQr = await makeQrDataUrl(initialJoinUrl);

  const mediaManager = new MediaManager();
  const loadedContent = loadContent(mediaManager, LANG);

  const clients = new Set<ClientMeta>();
  let engine: GameEngine;

  const broadcastState = () => {
    const payload: ServerMessage = {
      type: 'state',
      state: engine.getSnapshot(),
    };
    const encoded = JSON.stringify(payload);
    for (const c of clients) {
      if (c.ws.readyState === WebSocket.OPEN) {
        c.ws.send(encoded);
      }
    }
  };

  engine = new GameEngine(
    loadedContent,
    initialJoinUrl,
    initialQr,
    isCloudInit,
    HOST_PIN,
    broadcastState
  );

  let detectedCloudUrl: string | null = envBase ? `${envBase}/play` : null;

  // Auto-detect public HTTPS host from incoming proxy headers (works on any cloud host with zero env setup!)
  app.use((req, _res, next) => {
    if (!detectedCloudUrl) {
      const host = req.headers.host;
      if (
        host &&
        !host.startsWith('localhost') &&
        !host.startsWith('127.0.0.1') &&
        !host.startsWith('192.168.') &&
        !host.startsWith('10.')
      ) {
        const protoHeader = req.headers['x-forwarded-proto'];
        const proto =
          typeof protoHeader === 'string' && protoHeader.includes('https') ? 'https' : req.protocol || 'https';
        const candidateJoinUrl = `${proto}://${host}/play`;
        detectedCloudUrl = candidateJoinUrl;
        void makeQrDataUrl(candidateJoinUrl).then((qr) => {
          engine.setJoinEndpoint(candidateJoinUrl, qr, true);
        });
      }
    }
    next();
  });

  // Health check & keep-alive endpoint for Render / Railway / Fly
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, uptimeSec: Math.round(process.uptime()) });
  });

  app.get('/api/info', (_req, res) => {
    const snap = engine.getSnapshot();
    res.json({
      tvUrl,
      joinUrl: snap.joinUrl,
      isCloudHosted: snap.isCloudHosted,
      lanIp,
      port,
      players: snap.players.length,
    });
  });

  // Opaque cached media endpoint (prevents spoiler URLs and caches Wikipedia images locally!)
  app.get('/media/:id', async (req, res) => {
    const id = req.params.id;
    const result = await mediaManager.resolve(id);
    if (!result) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(result.buffer);
  });

  // Serve built Vite client in production
  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get(/^\/(?!api|media|ws).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  // Cloud proxy WebSocket heartbeat (keeps connections alive behind Render/Railway/Cloudflare proxies)
  const heartbeat = setInterval(() => {
    for (const c of clients) {
      if (!c.isAlive) {
        c.ws.terminate();
        continue;
      }
      c.isAlive = false;
      if (c.ws.readyState === WebSocket.OPEN) {
        c.ws.ping();
      }
    }
  }, 25_000);

  server.once('close', () => clearInterval(heartbeat));

  wss.on('connection', (ws) => {
    const meta: ClientMeta = { ws, role: 'unknown', isAuthedHost: false, isAlive: true };
    clients.add(meta);

    ws.on('pong', () => {
      meta.isAlive = true;
    });

    // Immediately send current state snapshot
    send(ws, { type: 'state', state: engine.getSnapshot() });

    ws.on('message', (raw) => {
      meta.isAlive = true;
      let msg: ClientMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientMessage;
      } catch {
        return;
      }

      const canHostControl = () => meta.role === 'tv' || meta.isAuthedHost;

      switch (msg.type) {
        case 'register_tv':
          meta.role = 'tv';
          meta.isAuthedHost = true;
          send(ws, { type: 'state', state: engine.getSnapshot() });
          break;

        case 'join_player': {
          const { player } = engine.joinPlayer(msg.name, msg.avatar, msg.color, msg.token);
          meta.role = 'player';
          meta.playerId = player.id;
          meta.isAuthedHost = player.isHost;
          send(ws, {
            type: 'player_identity',
            playerId: player.id,
            token: player.token,
            isHost: player.isHost,
          });
          break;
        }

        case 'reconnect_player': {
          const player = engine.reconnectByToken(msg.token);
          if (player) {
            meta.role = 'player';
            meta.playerId = player.id;
            meta.isAuthedHost = player.isHost;
            send(ws, {
              type: 'player_identity',
              playerId: player.id,
              token: player.token,
              isHost: player.isHost,
            });
          } else {
            send(ws, { type: 'error', message: 'SESSION_EXPIRED' });
          }
          break;
        }

        case 'authenticate_host': {
          const ok = engine.verifyHostPin(msg.pin);
          if (ok) {
            meta.isAuthedHost = true;
            if (meta.playerId) {
              engine.setPlayerHost(meta.playerId, true);
            }
          }
          send(ws, {
            type: 'host_auth_result',
            ok,
            error: ok ? undefined : 'Incorrect Host PIN',
          });
          break;
        }

        case 'host_update_config':
          if (canHostControl()) engine.updateConfig(msg.patch);
          break;

        case 'host_start_game':
          if (canHostControl()) engine.startGame();
          break;

        case 'host_next':
          if (canHostControl()) engine.hostNext();
          break;

        case 'host_skip_timer':
          if (canHostControl()) engine.hostSkipTimer();
          break;

        case 'host_kick_player':
          if (canHostControl()) engine.kickPlayer(msg.playerId);
          break;

        case 'host_restart_game':
          if (canHostControl()) engine.restartToLobby();
          break;

        case 'submit_answer':
          if (meta.playerId) {
            engine.submitAnswer(meta.playerId, msg.payload);
          }
          break;

        case 'submit_bets':
          if (meta.playerId) {
            engine.submitBets(meta.playerId, msg.bets);
          }
          break;
      }
    });

    ws.on('close', () => {
      clients.delete(meta);
      if (meta.playerId) {
        const stillConnected = Array.from(clients).some((c) => c.playerId === meta.playerId);
        if (!stillConnected) {
          engine.setPlayerDisconnected(meta.playerId);
        }
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE') {
        console.error(
          `\n❌ Port ${port} is already in use! Close any other Christmas Championship terminal window and try again.\n`
        );
      }
      reject(err);
    });
    server.listen(port, '0.0.0.0', () => resolve());
  });

  console.log('\n🎄 ================================================== 🎄');
  console.log('       THE CHRISTMAS CHAMPIONSHIP — LIVE SERVER       ');
  console.log('🎄 ================================================== 🎄');
  console.log(`  📺 TV Screen:             ${tvUrl}`);
  console.log(`  📱 Phone Join URL:        ${initialJoinUrl}`);
  console.log(`  👑 Couch Host Remote PIN: ${HOST_PIN}`);
  console.log('======================================================\n');

  return { server, engine, joinUrl: initialJoinUrl };
}

function send(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

const isMain =
  process.argv[1] &&
  (process.argv[1].endsWith('index.ts') || process.argv[1].endsWith('index.js'));

if (isMain) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
