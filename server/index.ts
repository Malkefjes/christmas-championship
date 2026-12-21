import {archiveKeys,travelKeys,cast} from '../shared/familyShow.js';
import {installReview} from './review.js';
import {Recovery} from './recovery.js';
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
const LANG = process.env.GAME_LANG || 'nb';

interface ClientMeta {
  ws: WebSocket;
  role: 'tv' | 'player' | 'unknown';
  playerId?: string;
  isAuthedHost: boolean;
  isAlive: boolean;
  practice: boolean;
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

export async function makeQrDataUrl(url: string): Promise<string> {
  return QRCode.toDataURL(url, {
    width: 540,
    margin: 4,
    color: {
      dark: '#06110e',
      light: '#f7f4ec',
    },
  });
}

export async function startServer(port = PORT, hotelKey?:string): Promise<{
  server: http.Server;
  phoneServer?: http.Server;
  engine: GameEngine;
  joinUrl: string;
}> {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());

  const lanIp = getLocalLanIp();
  const envBase = hotelKey ? null : resolveEnvPublicBaseUrl();
  const isCloudInit = Boolean(envBase);
  const initialJoinUrl = hotelKey ? '' : envBase ? `${envBase}/play` : `http://${lanIp}:${port}/play`;
  const tvUrl = envBase ?? `http://localhost:${port}`;
  const initialQr = initialJoinUrl ? await makeQrDataUrl(initialJoinUrl) : '';

  const mediaManager = new MediaManager();
  const loadedContent = loadContent(mediaManager, LANG);

  const clients = new Set<ClientMeta>();
  let engine: GameEngine;
  const recovery = hotelKey ? new Recovery(path.resolve('.hotel-tools','show-'+port+'.bin')) : null;

  const broadcastState = (draftTeam?:string[]) => {
    recovery?.write(engine);
    // Only the two teammates need updates while a price is being typed.
    for (const c of clients) {
      if (c.practice || c.ws.readyState !== WebSocket.OPEN) continue;
      if (draftTeam && (!c.playerId || !draftTeam.includes(c.playerId))) continue;
      const state = engine.getSnapshot(c.playerId);
      if (c.role !== 'tv') state.qrDataUrl = '';
      send(c.ws,{type:'state',state});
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
    if (!hotelKey && !detectedCloudUrl) {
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

  // Opaque cached audio preview endpoint with HTTP Range support for smooth browser <audio> playback
  app.get('/audio/:id', async (req, res) => {
    const id = req.params.id;
    const result = await mediaManager.resolveAudio(id);
    if (!result) {
      res.status(404).end();
      return;
    }
    const total = result.buffer.length;
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=86400');

    const range = req.headers.range;
    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : total - 1;
      if (!Number.isNaN(start) && start < total) {
        const clampedEnd = Math.min(end, total - 1);
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${clampedEnd}/${total}`);
        res.setHeader('Content-Length', String(clampedEnd - start + 1));
        res.send(result.buffer.subarray(start, clampedEnd + 1));
        return;
      }
    }

    res.setHeader('Content-Length', String(total));
    res.send(result.buffer);
  });

  // Only the hotel TV listener has this route. The tunnel uses a separate app.
  if (hotelKey) {
    app.use(['/api/tv-family','/api/tv-review'],(req,res,next)=>{
      if(req.socket.remoteAddress!=='127.0.0.1' ||
         !['127.0.0.1:'+port,'localhost:'+port].includes(req.headers.host??'') ||
         req.get('X-TV-Local')!=='1' ||
         (req.get('Sec-Fetch-Site') && req.get('Sec-Fetch-Site')!=='same-origin'))
        return res.sendStatus(403);
      res.set({'Cache-Control':'no-store','Cross-Origin-Resource-Policy':'same-origin'});
      next();
    });
    installReview(app,loadedContent);
    app.get('/api/tv-family/entrances',(_req,res)=>{
      try {
        const file=path.resolve('private-family','Entrances.json');
        const names=JSON.parse(fs.readFileSync(file,'utf8'));
        res.json(Object.fromEntries(cast.map(({name})=>[name,typeof names[name]==='string' ? names[name].trim() : name])));
      } catch { res.json({}); }
    });
  }
  if (hotelKey) app.get('/api/tv-family',async (_req,res)=>{
    const photos:Record<string,string>={};
    const keys=['christmas','bestefar','homecoming',...archiveKeys,...travelKeys];
    await Promise.all(keys.map(async key=>{
      const file=path.resolve('private-family',key[0].toUpperCase()+key.slice(1)+'.jpg');
      try{
        if(!(await fs.promises.lstat(file)).isFile()) return;
        photos[key]='data:image/jpeg;base64,'+await fs.promises.readFile(file,'base64');
      }catch{ /* Optional photos can also be loaded from TV settings. */ }
    }));
    res.json(photos);
  });

  // Serve built Vite client in production
  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get(/^\/(?!api|media|audio|ws).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });
  // Hotel mode exposes only a second, phone-only listener to the tunnel.
  let phoneServer: http.Server | undefined;
  if (hotelKey) {
    const phones = express();
    const cookie = '__Host-game=' + hotelKey;
    const invited = (req:http.IncomingMessage) => req.headers.cookie?.split(/;\s*/).includes(cookie);
    phones.get('/play/'+hotelKey, (_req,res)=>{
      res.setHeader('Cache-Control','no-store');
      res.setHeader('Referrer-Policy','no-referrer');
      res.setHeader('Set-Cookie',cookie+'; Secure; HttpOnly; SameSite=Lax; Path=/');
      res.redirect('/play');
    });
    phones.use((req,res,next)=>{
      if(!invited(req)) return res.status(403).send('Skann QR-koden på TV-en.');
      if(req.path!=='/play' && req.path!=='/fjord.png' && !req.path.startsWith('/assets/') && !req.path.startsWith('/cast/'))
        return res.sendStatus(404);
      next();
    });
    phones.get('/play',(_req,res)=>res.sendFile(path.join(distDir,'index.html')));
    phones.use(express.static(distDir));
    phoneServer = http.createServer(phones);
    phoneServer.on('upgrade',(req,socket,head)=>{
      if(req.url!=='/ws' || !invited(req) || req.headers.origin!=='https://'+req.headers.host) {
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws,req));
    });
  }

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
  }, hotelKey ? 4000 : 25_000);

  server.once('close', () => clearInterval(heartbeat));

  const liveEngine = engine;
  wss.on('connection', (ws,req) => {
    // Each host rehearsal has a private game. Only the live TV can explicitly fill open seats.
    const remotePhone = !!phoneServer && req.socket.localPort !== (server.address() as import('node:net').AddressInfo).port;
    if (hotelKey && !remotePhone && req.headers.origin !== 'http://127.0.0.1:'+port && req.headers.origin !== 'http://localhost:'+port) {
      ws.close(1008);
      return;
    }
    const practice = !remotePhone && new URL(req.url??'/', 'http://localhost').searchParams.get('practice')==='1';
    const engine:GameEngine = practice ? new GameEngine(
      loadedContent,liveEngine.getSnapshot().joinUrl,liveEngine.getSnapshot().qrDataUrl,isCloudInit,HOST_PIN,
      ()=>send(ws,{type:'state',state:engine.getSnapshot()}),true
    ) : liveEngine;
    const meta: ClientMeta = { ws, role: 'unknown', isAuthedHost: false, isAlive: true, practice };
    clients.add(meta);

    ws.on('pong', () => {
      meta.isAlive = true;
    });

    // Immediately send current state snapshot
    send(ws, { type: 'state', state: {...engine.getSnapshot(),qrDataUrl:''} });

    ws.on('message', (raw) => {
      meta.isAlive = true;
      let msg: ClientMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientMessage;
      } catch {
        return;
      }

      if (remotePhone && !['join_player','reconnect_player','question_ready','answer_shown','submit_answer','submit_bets'].includes(msg?.type)) return;
      const canHostControl = () => !remotePhone && (meta.role === 'tv' || meta.isAuthedHost);

      // Ignore a second tap on an already assigned phone, unless its seat was removed.
      if((msg.type==='join_player'||msg.type==='reconnect_player') && meta.playerId &&
          engine.getSnapshot().players.some(p=>p.id===meta.playerId))return;
      switch (msg.type) {
        case 'register_tv':
          meta.role = 'tv';
          meta.isAuthedHost = true;
          send(ws, { type: 'state', state: engine.getSnapshot() });
          break;

        case 'join_player': {
          const requested = typeof msg.name==='string' ? msg.name.trim().toLowerCase() : '';
          const seat=cast.find(p=>p.name.toLowerCase()===requested);
          if(!seat){
            send(ws,{type:'error',message:'UNKNOWN_PLAYER'});
            break;
          }
          const roster=engine.getSnapshot();
          if (roster.players.some(p=>p.connected && !(p.simulated && roster.phase==='lobby') && p.name.toLowerCase()===requested)) {
            send(ws, {type:'error', message:'NAME_TAKEN'});
            break;
          }
          const { player } = engine.joinPlayer(seat.name, seat.name, seat.color);
          meta.role = 'player';
          meta.playerId = player.id;
          meta.isAuthedHost = player.isHost;
          send(ws,{type:'state',state:engine.getSnapshot(player.id)});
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
            // A reconnect supersedes a stale socket without adding a seat.
            for(const c of clients){
              if(c===meta || c.playerId!==player.id)continue;
              c.playerId=undefined;
              c.isAuthedHost=false;
              send(c.ws,{type:'error',message:'SESSION_EXPIRED'});
            }
            meta.role = 'player';
            meta.playerId = player.id;
            meta.isAuthedHost = player.isHost;
            send(ws,{type:'state',state:engine.getSnapshot(player.id)});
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

        case 'tv_fill':
          if (meta.role==='tv' && !practice && typeof msg.enabled==='boolean') engine.fillSeats(msg.enabled,msg.standIn===true,typeof msg.name==='string'?msg.name:undefined);
          break;
        case 'tv_preview':
          if (meta.role === 'tv') engine.preview(msg.round,msg.index,msg.intro===true);
          break;
        case 'host_next':
          if (canHostControl()) engine.hostNext();
          break;

        case 'host_skip_timer':
          if (canHostControl()) engine.hostSkipTimer();
          break;

        case 'host_pause':
          if (canHostControl()) engine.pauseForOutage();
          break;
        case 'host_toggle_pause':
          if (canHostControl()) engine.togglePause();
          break;

        case 'host_kick_player':
          if (!practice && canHostControl()) engine.kickPlayer(msg.playerId);
          break;

        case 'host_restart_game':
          if (canHostControl()) engine.restartToLobby();
          break;

        case 'question_ready':
        case 'answer_shown':
          if (meta.playerId) engine.phoneReady(meta.playerId, msg.stepId, msg.type);
          break;

        case 'submit_answer':
          if (msg.stepId !== undefined && msg.stepId !== engine.stepId) break;
          if (meta.playerId) {
            engine.submitAnswer(meta.playerId, msg.payload);
          }
          break;

        case 'tv_submit_answer':
          if (meta.role === 'tv') {
            engine.tvSubmitAnswer(msg.payload);
          }
          break;

        case 'tv_submit_bets':
          if (meta.role === 'tv') {
            engine.tvSubmitBets(msg.bets);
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
      if(practice) engine.restartToLobby();
      if (hotelKey && !practice && meta.role === 'tv' && ![...clients].some(c=>!c.practice && c.role==='tv')) {
        engine.pauseForOutage();
      }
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
    server.listen(port, hotelKey ? '127.0.0.1' : '0.0.0.0', () => resolve());
  });
  if (phoneServer) {
    recovery!.load(engine);
    const autosave = setInterval(()=>{ if (engine.clockRunning) recovery!.write(engine); },1000);
    server.once('close',()=>clearInterval(autosave));
    const phones = phoneServer;
    await new Promise<void>((resolve,reject)=>{
      phones.once('error',reject);
      phones.listen(0,'127.0.0.1',resolve);
    });
    server.once('close',()=>phones.close());
    return {server,phoneServer,engine,joinUrl:initialJoinUrl};
  }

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
