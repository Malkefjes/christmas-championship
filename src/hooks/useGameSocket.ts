import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientMessage, ServerMessage, ServerStateSnapshot } from '../../shared/types';

const TOKEN_STORAGE_KEY = 'xmas_champ_player_token_v1';

export interface PlayerIdentity {
  playerId: string;
  token: string;
  isHost: boolean;
}

function getWsUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  // In Vite dev mode (port 5173), connect straight to the Express WS server on port 3000
  // to avoid Vite's Windows http-proxy ECONNABORTED drops.
  if (import.meta.env.DEV && window.location.port === '5173') {
    return `${protocol}//${window.location.hostname}:3000/ws`;
  }
  return `${protocol}//${window.location.host}/ws`;
}

export function useGameSocket(role: 'tv' | 'player') {
  const [state, setState] = useState<ServerStateSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [identity, setIdentity] = useState<PlayerIdentity | null>(null);
  const [nameTaken,setNameTaken]=useState(false);
  const [hostAuthError, setHostAuthError] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  useEffect(() => {
    let closed = false;
    let previous:WebSocket | null=null;
    let wakeTimeout:number|undefined;
    const finishWake=()=>{
      window.clearTimeout(wakeTimeout);
      previous?.close();
      previous=null;
    };

    let deadline: {server: number; local: number; step: number} | undefined;
    const connect = () => {
      if (closed) return;
      const practice = role==='tv' && ['/practice','/review'].includes(window.location.pathname);
      const ws = new WebSocket(getWsUrl()+(practice?'?practice=1':''));
      wsRef.current = ws;

      ws.onopen = () => {
        if (closed || wsRef.current!==ws) {
          ws.close();
          return;
        }
        // A socket can be open before the server has restored this player's seat.
        if (role === 'tv' || !sessionStorage.getItem(TOKEN_STORAGE_KEY)) setConnected(true);
        if (role === 'tv') {
          ws.send(JSON.stringify({ type: 'register_tv' } satisfies ClientMessage));
        } else {
          const savedToken = sessionStorage.getItem(TOKEN_STORAGE_KEY);
          if (savedToken) {
            ws.send(
              JSON.stringify({ type: 'reconnect_player', token: savedToken } satisfies ClientMessage)
            );
          }
        }
      };

      ws.onmessage = (event) => {
        if (closed || wsRef.current !== ws) return;
        let msg: ServerMessage;
        try {
          msg = JSON.parse(event.data as string) as ServerMessage;
        } catch {
          return;
        }

        if (msg.type === 'state') {
          const snapshot = msg.state;
          // Anchor each window once on the device, even if its clock differs from the host.
          if (role === 'player' && snapshot.timerEndsAt && snapshot.serverNow) {
            const server = snapshot.timerEndsAt;
            if (deadline?.server !== server || deadline.step !== snapshot.stepId) {
              deadline = {server, local: Date.now() + server - snapshot.serverNow, step: snapshot.stepId};
            }
            snapshot.timerEndsAt = deadline.local;
          }
          setState(snapshot);
        } else if (msg.type === 'player_identity') {
          finishWake();
          setConnected(true);
          setNameTaken(false);
          sessionStorage.setItem(TOKEN_STORAGE_KEY, msg.token);
          setIdentity({ playerId: msg.playerId, token: msg.token, isHost: msg.isHost });
        } else if (msg.type === 'host_auth_result') {
          if (msg.ok) {
            setHostAuthError(null);
            setIdentity((prev) => (prev ? { ...prev, isHost: true } : prev));
          } else {
            setHostAuthError(msg.error || 'Incorrect Host PIN');
          }
        } else if(msg.type==='error' && msg.message==='NAME_TAKEN'){
          setNameTaken(true);
        } else if (msg.type === 'error' && msg.message === 'SESSION_EXPIRED') {
          finishWake();
          setConnected(true);
          sessionStorage.removeItem(TOKEN_STORAGE_KEY);
          setIdentity(null);
        }
      };

      ws.onclose = () => {
        if (closed || wsRef.current !== ws) return;
        setConnected(false);
        wsRef.current = null;
        if (!closed) {
          reconnectTimerRef.current = setTimeout(connect, 1000);
        }
      };

      ws.onerror = () => {
        // Let onclose handle clean reconnect
      };
    };

    const offline = () => {
      if (role !== 'player') return;
      setConnected(false);
      wsRef.current?.close();
    };
    const online = () => {
      if (role !== 'player' || wsRef.current?.readyState === WebSocket.OPEN) return;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
      connect();
    };
    // A suspended tab may still report OPEN after the network path has died.
    // Reclaim the same seat before releasing a healthy old socket so the last
    // physical player returning from a short app switch doesn't pause the game.
    const wake=()=>{
      if(role!=='player' || document.visibilityState!=='visible' || !sessionStorage.getItem(TOKEN_STORAGE_KEY))return;
      if(reconnectTimerRef.current)clearTimeout(reconnectTimerRef.current);
      finishWake();
      previous=wsRef.current;
      setConnected(false);
      connect();
      wakeTimeout=window.setTimeout(()=>{
        finishWake();
        if(wsRef.current?.readyState===WebSocket.CONNECTING)wsRef.current.close();
      },6000);
    };
    const restored=(event:PageTransitionEvent)=>{if(event.persisted)wake()};
    document.addEventListener('visibilitychange',wake);
    window.addEventListener('pageshow',restored);
    window.addEventListener('offline',offline);
    window.addEventListener('online',online);
    connect();

    return () => {
      document.removeEventListener('visibilitychange',wake);
      window.removeEventListener('pageshow',restored);
      finishWake();
      window.removeEventListener('offline',offline);
      window.removeEventListener('online',online);
      closed = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        const old = wsRef.current;
        wsRef.current = null;
        if (old.readyState === WebSocket.OPEN || old.readyState === WebSocket.CONNECTING) {
          old.close();
        }
      }
    };
  }, [role]);

  const joinAsPlayer = useCallback(
    (name: string, avatar: string, color: string) => {
      setNameTaken(false);
      send({ type: 'join_player', name, avatar, color });
    },
    [send]
  );

  const clearSession = useCallback(() => {
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    setIdentity(null);
  }, []);

  return {
    state,
    connected,
    identity,
    hostAuthError,
    nameTaken,
    send,
    joinAsPlayer,
    clearSession,
  };
}

export function useCountdown(
  timerEndsAt: number | null,
  timerDurationMs: number,
  pausedRemainingMs: number | null = null
) {
  const [remainingMs, setRemainingMs] = useState(0);

  useEffect(() => {
    if (pausedRemainingMs !== null) {
      setRemainingMs(Math.max(0, pausedRemainingMs));
      return;
    }
    if (!timerEndsAt) {
      setRemainingMs(0);
      return;
    }
    const tick = () => {
      const rawRemaining = Math.max(0, timerEndsAt - Date.now());
      // Hold cleanly at 100% during the 1.8s lead-in beat before smoothly draining
      setRemainingMs(timerDurationMs > 0 ? Math.min(timerDurationMs, rawRemaining) : rawRemaining);
    };
    tick();
    const id = setInterval(tick, 100);
    return () => clearInterval(id);
  }, [timerEndsAt, pausedRemainingMs]);

  const secondsLeft = Math.ceil(remainingMs / 1000);
  const progress = timerDurationMs > 0 ? Math.max(0, Math.min(1, remainingMs / timerDurationMs)) : 0;

  return { remainingMs, secondsLeft, progress };
}
