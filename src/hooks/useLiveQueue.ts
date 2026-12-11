import { useCallback, useEffect, useRef, useState } from 'react';
import type { QueueSnapshot, ServerInfo } from '../types';
import {
  enqueueOfflineAction,
  getPendingOfflineActions,
  loadCachedSnapshot,
  removeOfflineAction,
  saveCachedSnapshot,
} from '../lib/offlineQueue';

export type ConnectionState = 'connected' | 'reconnecting' | 'offline';

interface WsMessage {
  type: 'init' | 'queue:updated';
  event?: string;
  highlightToken?: string | null;
  payload: QueueSnapshot;
}

export function useLiveQueue() {
  const [snapshot, setSnapshot] = useState<QueueSnapshot | null>(() => loadCachedSnapshot());
  const [serverInfo, setServerInfo] = useState<ServerInfo | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>(
    typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'reconnecting'
  );
  const [pendingOfflineCount, setPendingOfflineCount] = useState(0);
  const [lastCallEvent, setLastCallEvent] = useState<{ token: string; ts: number } | null>(null);
  const [syncBanner, setSyncBanner] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const flushingRef = useRef(false);

  const refreshPendingCount = useCallback(async () => {
    const actions = await getPendingOfflineActions();
    setPendingOfflineCount(actions.length);
  }, []);

  const fetchSnapshot = useCallback(async () => {
    try {
      const res = await fetch('/api/queue');
      if (res.ok) {
        const data = (await res.json()) as QueueSnapshot;
        setSnapshot(data);
        saveCachedSnapshot(data);
      }
    } catch {
      // keep cached snapshot when offline
    }
  }, []);

  const fetchServerInfo = useCallback(async () => {
    try {
      const res = await fetch('/api/server-info');
      if (res.ok) {
        const info = (await res.json()) as ServerInfo;
        setServerInfo(info);
      }
    } catch {
      // ignore offline
    }
  }, []);

  const flushOfflineActions = useCallback(async () => {
    if (flushingRef.current || !navigator.onLine) return;
    flushingRef.current = true;
    try {
      const pending = await getPendingOfflineActions();
      if (pending.length === 0) return;

      let synced = 0;
      for (const item of pending) {
        try {
          const res = await fetch(item.endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(item.body),
          });
          if (res.ok || res.status === 400 || res.status === 404) {
            await removeOfflineAction(item.id);
            synced += 1;
          } else {
            break;
          }
        } catch {
          break;
        }
      }
      await refreshPendingCount();
      if (synced > 0) {
        setSyncBanner(`Synced ${synced} offline action${synced > 1 ? 's' : ''} to server.`);
        window.setTimeout(() => setSyncBanner(null), 4000);
        await fetchSnapshot();
      }
    } finally {
      flushingRef.current = false;
    }
  }, [fetchSnapshot, refreshPendingCount]);

  useEffect(() => {
    refreshPendingCount();
    fetchSnapshot();
    fetchServerInfo();
  }, [fetchServerInfo, fetchSnapshot, refreshPendingCount]);

  useEffect(() => {
    let disposed = false;

    const connectWs = () => {
      if (disposed) return;
      if (!navigator.onLine) {
        setConnectionState('offline');
        return;
      }

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) return;
        setConnectionState('connected');
        flushOfflineActions();
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data) as WsMessage;
          if (msg.payload) {
            setSnapshot(msg.payload);
            saveCachedSnapshot(msg.payload);
          }
          if (msg.type === 'queue:updated' && msg.event === 'token:called' && msg.highlightToken) {
            setLastCallEvent({ token: msg.highlightToken, ts: Date.now() });
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        setConnectionState(navigator.onLine ? 'reconnecting' : 'offline');
        if (reconnectTimerRef.current) {
          window.clearTimeout(reconnectTimerRef.current);
        }
        reconnectTimerRef.current = window.setTimeout(connectWs, 2500);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connectWs();

    const handleOnline = () => {
      setConnectionState('reconnecting');
      flushOfflineActions();
      connectWs();
    };

    const handleOffline = () => {
      setConnectionState('offline');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      disposed = true;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [flushOfflineActions]);

  const mutateWithOfflineSupport = useCallback(
    async <T = Record<string, unknown>>(
      endpoint: string,
      body: Record<string, unknown>,
      offlineLabel: string
    ): Promise<{ ok: boolean; offlineQueued: boolean; data?: T; error?: string }> => {
      if (!navigator.onLine) {
        await enqueueOfflineAction(endpoint, body, offlineLabel);
        await refreshPendingCount();
        return { ok: true, offlineQueued: true };
      }

      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const json = await res.json();
        if (!res.ok) {
          return { ok: false, offlineQueued: false, error: json.error || 'Request failed.' };
        }
        return { ok: true, offlineQueued: false, data: json as T };
      } catch {
        await enqueueOfflineAction(endpoint, body, offlineLabel);
        await refreshPendingCount();
        setConnectionState('offline');
        return { ok: true, offlineQueued: true };
      }
    },
    [refreshPendingCount]
  );

  return {
    snapshot,
    serverInfo,
    connectionState,
    pendingOfflineCount,
    lastCallEvent,
    syncBanner,
    mutateWithOfflineSupport,
    refreshSnapshot: fetchSnapshot,
  };
}
