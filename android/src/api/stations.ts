import { apiRequest } from './client';
import { PrintStation } from '../types/api';

export async function getStations(): Promise<PrintStation[]> {
  const res = await apiRequest<PrintStation[] | { stations?: PrintStation[]; data?: PrintStation[] }>('/stations');
  if (Array.isArray(res)) return res;
  return res?.stations || res?.data || [];
}

export async function getStationById(id: string): Promise<PrintStation> {
  // The API wraps the record: { station: {...} }.
  const res = await apiRequest<{ station?: PrintStation } & Partial<PrintStation>>(
    `/stations/${id}`
  );
  return (res?.station ?? res) as PrintStation;
}
