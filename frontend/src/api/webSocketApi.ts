import api from "./axios";

interface WebSocketTicketResponse {
  ticket: string;
  expires_in: number;
}

export async function createWebSocketTicket(): Promise<string> {
  const response = await api.post<WebSocketTicketResponse>("/ws/ticket");
  return response.data.ticket;
}

export function buildWebSocketUrl(ticket: string, stationId?: string): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const host = "localhost:8080";
  let url = `${protocol}//${host}/api/v1/ws?ticket=${encodeURIComponent(ticket)}`;

  if (stationId) {
    url += `&station_id=${encodeURIComponent(stationId)}`;
  }

  return url;
}

