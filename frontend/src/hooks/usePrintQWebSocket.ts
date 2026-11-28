import { useEffect, useRef, useState } from "react";
import { createWebSocketTicket, buildWebSocketUrl } from "../api/webSocketApi";

export interface WebSocketEvent<T = any> {
  type: string;
  station_id?: string;
  user_id?: string;
  data: T;
}

interface UsePrintQWebSocketOptions {
  stationId?: string;
  onEvent?: (event: WebSocketEvent) => void;
  enabled?: boolean;
}

export function usePrintQWebSocket({
  stationId,
  onEvent,
  enabled = true,
}: UsePrintQWebSocketOptions) {
  const [isConnected, setIsConnected] = useState(false);
  const [lastEvent, setLastEvent] = useState<WebSocketEvent | null>(null);

  const socketRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<number | null>(null);
  const onEventRef = useRef(onEvent);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    let cancelled = false;
    let localSocket: WebSocket | null = null;
    let reconnectTimer: number | null = null;

    const connect = async () => {
      if (!enabled || cancelled) return;

      try {
        const ticket = await createWebSocketTicket();
        if (cancelled) return;

        const url = buildWebSocketUrl(ticket, stationId);
        const ws = new WebSocket(url);
        localSocket = ws;
        socketRef.current = ws;

        ws.onopen = () => {
          if (cancelled) {
            ws.close();
            return;
          }
          setIsConnected(true);
        };

        ws.onmessage = (event) => {
          if (cancelled) return;
          const chunks = String(event.data || "").split("\n").filter(Boolean);
          for (const chunk of chunks) {
            try {
              const parsed = JSON.parse(chunk) as WebSocketEvent;
              setLastEvent(parsed);
              if (onEventRef.current) {
                onEventRef.current(parsed);
              }
            } catch (err) {
              console.error("Failed to parse websocket event:", err);
            }
          }
        };

        ws.onclose = () => {
          setIsConnected(false);
          if (socketRef.current === ws) {
            socketRef.current = null;
          }
          if (enabled && !cancelled) {
            reconnectTimer = window.setTimeout(() => {
              void connect();
            }, 3000);
            reconnectTimeoutRef.current = reconnectTimer;
          }
        };

        ws.onerror = () => {
          if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
            ws.close();
          }
        };
      } catch (err) {
        if (!cancelled) {
          console.error("Failed to initialize websocket ticket:", err);
          if (enabled) {
            reconnectTimer = window.setTimeout(() => {
              void connect();
            }, 5000);
            reconnectTimeoutRef.current = reconnectTimer;
          }
        }
      }
    };

    if (enabled) {
      void connect();
    } else {
      setIsConnected(false);
    }

    return () => {
      cancelled = true;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
      }
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }
      if (localSocket && (localSocket.readyState === WebSocket.OPEN || localSocket.readyState === WebSocket.CONNECTING)) {
        localSocket.close();
      }
      if (socketRef.current && socketRef.current !== localSocket) {
        socketRef.current.close();
      }
      socketRef.current = null;
      setIsConnected(false);
    };
  }, [enabled, stationId]);

  return {
    isConnected,
    lastEvent,
  };
}

