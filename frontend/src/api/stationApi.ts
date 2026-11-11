import api from "./axios";
import type { PrintStation } from "../types/station";

export async function getStations(): Promise<PrintStation[]> {
  const response = await api.get<PrintStation[]>("/stations");
  return response.data;
}

export async function getStationById(stationId: string): Promise<PrintStation> {
  const response = await api.get<PrintStation>(`/stations/${stationId}`);

  return response.data;
}
