import { useEffect, useRef, useState, useCallback } from "react";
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
  onEventRef.current = onEvent;

  const connect = useCallback(async () => {
    if (!enabled) return;

    try {
      const ticket = await createWebSocketTicket();
      const url = buildWebSocketUrl(ticket, stationId);

      const ws = new WebSocket(url);
      socketRef.current = ws;

      ws.onopen = () => {
        setIsConnected(true);
      };

      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(event.data) as WebSocketEvent;
          setLastEvent(parsed);
          if (onEventRef.current) {
            onEventRef.current(parsed);
          }
        } catch (err) {
          console.error("Failed to parse websocket event:", err);
        }
      };

      ws.onclose = () => {
        setIsConnected(false);
        socketRef.current = null;
        if (enabled) {
          reconnectTimeoutRef.current = window.setTimeout(() => {
            connect();
          }, 3000);
        }
      };

      ws.onerror = (err) => {
        console.error("WebSocket error:", err);
        ws.close();
      };
    } catch (err) {
      console.error("Failed to initialize websocket ticket:", err);
      if (enabled) {
        reconnectTimeoutRef.current = window.setTimeout(() => {
          connect();
        }, 5000);
      }
    }
  }, [enabled, stationId]);

  useEffect(() => {
    connect();

    return () => {
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
      }
      if (socketRef.current) {
        socketRef.current.close();
      }
    };
  }, [connect]);

  return {
    isConnected,
    lastEvent,
  };
}

