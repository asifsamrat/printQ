import api from "./axios";
import { getWebSocketBaseUrl } from "../utils/apiConfig";

interface WebSocketTicketResponse {
  ticket: string;
  expires_in: number;
}

export async function createWebSocketTicket(): Promise<string> {
  const response = await api.post<WebSocketTicketResponse>("/ws/ticket");
  return response.data.ticket;
}

export function buildWebSocketUrl(ticket: string, stationId?: string): string {
  let url = `${getWebSocketBaseUrl()}?ticket=${encodeURIComponent(ticket)}`;

  if (stationId) {
    url += `&station_id=${encodeURIComponent(stationId)}`;
  }

  return url;
}

