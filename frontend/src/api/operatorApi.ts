import api from "./axios";
import type { PrintJob } from "../types/printJob";
import type { OperatorStation, WaitingListEntry } from "../types/operator";

export async function getAssignedStations(): Promise<OperatorStation[]> {
  const response = await api.get<{ stations: OperatorStation[] }>("/operator/stations");
  return response.data.stations;
}

export async function getStationQueue(stationId: string): Promise<PrintJob[]> {
  const response = await api.get<{ jobs: PrintJob[] }>(`/stations/${stationId}/queue`);
  return response.data.jobs;
}

export async function getStationWaitingList(stationId: string): Promise<WaitingListEntry[]> {
  const response = await api.get<{ waiting_list: WaitingListEntry[] }>(`/stations/${stationId}/waiting`);
  return response.data.waiting_list;
}

export async function callNextCustomer(stationId: string): Promise<PrintJob> {
  const response = await api.post<{ message: string; job: PrintJob }>(
    `/stations/${stationId}/queue/next`
  );
  return response.data.job;
}

export async function callNextWaitingCustomer(
  stationId: string
): Promise<{ job: PrintJob; waiting_list: WaitingListEntry }> {
  const response = await api.post<{ message: string; job: PrintJob; waiting_list: WaitingListEntry }>(
    `/stations/${stationId}/waiting/next`
  );
  return response.data;
}

export async function startPrintingJob(jobId: string): Promise<PrintJob> {
  const response = await api.post<{ message: string; job: PrintJob }>(`/print-jobs/${jobId}/start`);
  return response.data.job;
}

export async function completePrintingJob(jobId: string): Promise<PrintJob> {
  const response = await api.post<{ message: string; job: PrintJob }>(`/print-jobs/${jobId}/complete`);
  return response.data.job;
}

export async function markCustomerAbsent(jobId: string): Promise<WaitingListEntry> {
  const response = await api.post<{ message: string; waiting_list: WaitingListEntry }>(
    `/print-jobs/${jobId}/absent`
  );
  return response.data.waiting_list;
}

export async function removeWaitingEntry(waitingId: string): Promise<void> {
  await api.delete(`/waiting/${encodeURIComponent(waitingId)}`);
}

export interface StationSummaryResponse {
  total_printed: number;
  total_rejected: number;
  today_printed: number;
  week_printed: number;
  month_printed: number;
  queue_count: number;
  waiting_count: number;
}

export async function getStationSummary(stationId: string): Promise<StationSummaryResponse> {
  const response = await api.get<StationSummaryResponse>(`/stations/${stationId}/summary`);
  return response.data;
}


