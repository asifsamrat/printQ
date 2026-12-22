import * as FileSystem from 'expo-file-system/legacy';
import { apiRequest } from './client';
import { ColorMode, PaperSize, PrintJob, PrintJobTracking } from '../types/api';

export interface PickedFile {
  uri: string;
  name: string;
  mimeType?: string;
}

function inferMimeType(name: string, fallback?: string): string {
  const cleanFallback = fallback?.trim();
  if (cleanFallback && cleanFallback.includes('/') && cleanFallback !== 'application/octet-stream') {
    return cleanFallback;
  }
  const lower = name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.doc')) return 'application/msword';
  if (lower.endsWith('.docx')) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'application/octet-stream';
}

/**
 * Ensures React Native OkHttp/XHR can open every attached file cleanly:
 * adds `file://` if bare path, materializes `content://` URIs into cache,
 * and verifies the local file still exists before building FormData.
 */
async function prepareMultipartFile(file: PickedFile): Promise<{ uri: string; name: string; type: string }> {
  const name = file.name || `document_${Date.now()}.pdf`;
  const type = inferMimeType(name, file.mimeType);
  let uri = (file.uri || '').trim();
  if (!uri) {
    throw new Error(`Invalid file URI for "${name}".`);
  }
  if (uri.startsWith('/')) {
    uri = `file://${uri}`;
  } else if (uri.startsWith('content://')) {
    const safeName = name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const cached = `${FileSystem.cacheDirectory}upload_${Date.now()}_${safeName}`;
    await FileSystem.copyAsync({ from: uri, to: cached });
    uri = cached;
  }

  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists) {
    throw new Error(`File "${name}" is no longer available on device storage.`);
  }

  return { uri, name, type };
}

export async function createPrintJob(params: {
  stationId: string;
  copies: number;
  colorMode: ColorMode;
  paperSize: PaperSize;
  doubleSided: boolean;
  isUrgent?: boolean;
  guestName?: string;
  message?: string;
  files: PickedFile[];
}): Promise<PrintJob> {
  const formData = new FormData();
  formData.append('station_id', params.stationId);
  formData.append('copies', String(params.copies));
  formData.append('color_mode', params.colorMode);
  formData.append('paper_size', params.paperSize);
  formData.append('double_sided', params.doubleSided ? 'true' : 'false');
  formData.append('is_urgent', params.isUrgent ? 'true' : 'false');
  if (params.guestName) {
    formData.append('guest_name', params.guestName);
  }
  if (params.message) {
    formData.append('message', params.message);
  }

  const preparedFiles = await Promise.all(params.files.map(prepareMultipartFile));
  preparedFiles.forEach((file) => {
    formData.append('files', file as any);
  });

  const res = await apiRequest<{ job?: PrintJob } & PrintJob>('/print-jobs', {
    method: 'POST',
    body: formData,
    isMultipart: true,
  });
  return res?.job ?? res;
}

export const MY_JOBS_PAGE_LIMIT = 100;

export async function getMyJobs(): Promise<PrintJobTracking[]> {
  // Fetch the maximum page so the list can be treated as the user's full recent history.
  const res = await apiRequest<{ jobs?: PrintJobTracking[] } | PrintJobTracking[]>(
    `/print-jobs/me?limit=${MY_JOBS_PAGE_LIMIT}`
  );
  if (Array.isArray(res)) return res;
  return Array.isArray(res?.jobs) ? res.jobs : [];
}

export async function getJobTracking(jobId: string): Promise<PrintJobTracking> {
  return apiRequest<PrintJobTracking>(`/print-jobs/${jobId}/tracking`);
}

export async function resendJob(jobId: string): Promise<PrintJob> {
  const res = await apiRequest<{ job?: PrintJob } & PrintJob>(`/print-jobs/${jobId}/resend`, {
    method: 'POST',
  });
  return res?.job ?? res;
}

export async function deleteJob(jobId: string): Promise<void> {
  await apiRequest(`/print-jobs/${jobId}`, {
    method: 'DELETE',
  });
}

export async function addFilesToJob(jobId: string, files: PickedFile[]): Promise<void> {
  const formData = new FormData();
  const preparedFiles = await Promise.all(files.map(prepareMultipartFile));
  preparedFiles.forEach((file) => {
    formData.append('files', file as any);
  });

  await apiRequest(`/print-jobs/${jobId}/files`, {
    method: 'POST',
    body: formData,
    isMultipart: true,
  });
}

export async function claimGuestJobs(jobIds: string[]): Promise<void> {
  if (jobIds.length === 0) return;
  await apiRequest('/print-jobs/claim', {
    method: 'POST',
    body: JSON.stringify({ job_ids: jobIds }),
  });
}
