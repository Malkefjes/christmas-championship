import { useCallback, useEffect, useRef, useState } from 'react';
import type { ClientMessage, ServerMessage, ServerStateSnapshot } from '../../shared/types';

const TOKEN_STORAGE_KEY = 'xmas_champ_player_token_v1';

export interface PlayerIdentity {
  playerId: string;
  token: string;
  isHost: boolean;
}

export function useGameSocket(role: 'tv' | 'player') {
  const [state, setState] = useState<ServerStateSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [identity, setIdentity] = useState<PlayerIdentity | null>(null);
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

    const connect = () => {
      if (closed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        setConnected(true);
        if (role === 'tv') {
          ws.send(JSON.stringify({ type: 'register_tv' } satisfies ClientMessage));
        } else {
          const savedToken = localStorage.getItem(TOKEN_STORAGE_KEY);
          if (savedToken) {
            ws.send(
              JSON.stringify({ type: 'reconnect_player', token: savedToken } satisfies ClientMessage)
            );
          }
        }
      };

      ws.onmessage = (event) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(event.data as string) as ServerMessage;
        } catch {
          return;
        }

        if (msg.type === 'state') {
          setState(msg.state);
        } else if (msg.type === 'player_identity') {
          localStorage.setItem(TOKEN_STORAGE_KEY, msg.token);
          setIdentity({ playerId: msg.playerId, token: msg.token, isHost: msg.isHost });
        } else if (msg.type === 'host_auth_result') {
          if (msg.ok) {
            setHostAuthError(null);
            setIdentity((prev) => (prev ? { ...prev, isHost: true } : prev));
          } else {
            setHostAuthError(msg.error || 'Incorrect Host PIN');
          }
        } else if (msg.type === 'error' && msg.message === 'SESSION_EXPIRED') {
          localStorage.removeItem(TOKEN_STORAGE_KEY);
          setIdentity(null);
        }
      };

      ws.onclose = () => {
        setConnected(false);
        wsRef.current = null;
        if (!closed) {
          reconnectTimerRef.current = setTimeout(connect, 1200);
        }
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    return () => {
      closed = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, [role]);

  const joinAsPlayer = useCallback(
    (name: string, avatar: string, color: string) => {
      const savedToken = localStorage.getItem(TOKEN_STORAGE_KEY) || undefined;
      send({ type: 'join_player', name, avatar, color, token: savedToken });
    },
    [send]
  );

  const clearSession = useCallback(() => {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setIdentity(null);
  }, []);

  return {
    state,
    connected,
    identity,
    hostAuthError,
    send,
    joinAsPlayer,
    clearSession,
  };
}

export function useCountdown(timerEndsAt: number | null, timerDurationMs: number) {
  const [remainingMs, setRemainingMs] = useState(0);

  useEffect(() => {
    if (!timerEndsAt) {
      setRemainingMs(0);
      return;
    }
    const tick = () => {
      setRemainingMs(Math.max(0, timerEndsAt - Date.now()));
    };
    tick();
    const id = setInterval(tick, 100);
    return () => clearInterval(id);
  }, [timerEndsAt]);

  const secondsLeft = Math.ceil(remainingMs / 1000);
  const progress = timerDurationMs > 0 ? Math.max(0, Math.min(1, remainingMs / timerDurationMs)) : 0;

  return { remainingMs, secondsLeft, progress };
}
