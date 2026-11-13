import api from "./axios";
import type { PrintStation } from "../types/station";

export async function getStations(): Promise<PrintStation[]> {
  const response = await api.get<{ stations: PrintStation[] } | PrintStation[]>("/stations");
  if (Array.isArray(response.data)) {
    return response.data;
  }
  return response.data?.stations || [];
}

export async function getStationById(stationId: string): Promise<PrintStation> {
  const response = await api.get<{ station: PrintStation } | PrintStation>(`/stations/${stationId}`);
  if ("station" in response.data) {
    return response.data.station;
  }
  return response.data;
}

export async function createStation(data: {
  name: string;
  description?: string;
  address: string;
  phone?: string;
}): Promise<PrintStation> {
  const response = await api.post<{ station: PrintStation } | PrintStation>("/stations", data);
  if ("station" in response.data) {
    return response.data.station;
  }
  return response.data;
}

export async function updateStation(
  stationId: string,
  data: Partial<Pick<PrintStation, "name" | "description" | "address" | "phone" | "is_open">>
): Promise<PrintStation> {
  const response = await api.patch<{ station: PrintStation } | PrintStation>(`/stations/${stationId}`, data);
  if ("station" in response.data) {
    return response.data.station;
  }
  return response.data;
}
