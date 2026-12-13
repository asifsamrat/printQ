import { apiRequest } from './client';
import { PrintStation } from '../types/api';

export async function getStations(): Promise<PrintStation[]> {
  const res = await apiRequest<PrintStation[] | { stations?: PrintStation[]; data?: PrintStation[] }>('/stations');
  if (Array.isArray(res)) return res;
  return res?.stations || res?.data || [];
}

export async function getStationById(id: string): Promise<PrintStation> {
  return apiRequest<PrintStation>(`/stations/${id}`);
}
