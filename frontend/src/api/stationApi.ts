import api from "./axios";
import type { PrintStation } from "../types/station";

export async function getStations(): Promise<PrintStation[]> {
  const response = await api.get<{ stations: PrintStation[] } | PrintStation[]>("/stations");
  if (Array.isArray(response.data)) {
    return response.data;
  }
  return response.data?.stations || [];
}

export async function updateStation(
  stationId: string,
  data: Partial<
    Pick<PrintStation, "name" | "description" | "address" | "phone" | "is_open"> & {
      bw_price_per_page: number;
      color_price_per_page: number;
      latitude: number;
      longitude: number;
      clear_location: boolean;
    }
  >
): Promise<PrintStation> {
  const response = await api.patch<{ station: PrintStation } | PrintStation>(`/stations/${stationId}`, data);
  if ("station" in response.data) {
    return response.data.station;
  }
  return response.data;
}
