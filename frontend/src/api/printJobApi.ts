import api from "./axios";
import type {
  CreatePrintJobRequest,
  PrintJob,
} from "../types/printJob";
import type { PrintJobTracking } from "../types/printJobTracking";

export async function createPrintJob(
  data: CreatePrintJobRequest
): Promise<PrintJob> {
  const formData = new FormData();

  formData.append("station_id", data.station_id);
  formData.append("copies", String(data.copies));
  formData.append("color_mode", data.color_mode);
  formData.append("paper_size", data.paper_size);
  formData.append("double_sided", String(data.double_sided));

  if (data.total_pages !== undefined) {
    formData.append("total_pages", String(data.total_pages));
  }

  if (data.files && data.files.length > 0) {
    // Append primary 'file' field so existing/legacy backend handlers always receive it
    formData.append("file", data.files[0]);
    data.files.forEach((f) => {
      formData.append("files", f);
    });
  } else if (data.file) {
    formData.append("file", data.file);
    formData.append("files", data.file);
  }

  const response = await api.post<{ job: PrintJob } | PrintJob>(
    "/print-jobs",
    formData
  );

  if ("job" in response.data) {
    return response.data.job;
  }
  return response.data;
}

export async function getPrintJob(
  jobId: string
): Promise<PrintJobTracking> {
  const response = await api.get<PrintJobTracking>(
    `/print-jobs/${jobId}/tracking`
  );

  return response.data;
}

export interface PrintJobHistoryResponse {
  jobs: PrintJobTracking[];
}

export async function getMyPrintJobs(
  limit = 20,
  offset = 0
): Promise<PrintJobHistoryResponse> {
  const response = await api.get<PrintJobHistoryResponse>(
    "/print-jobs/me",
    {
      params: { limit, offset },
    }
  );

  return response.data;
}

export async function claimPrintJobs(jobIds: string[]): Promise<{ message: string; claimed: number }> {
  const response = await api.post<{ message: string; claimed: number }>(
    "/print-jobs/claim",
    { job_ids: jobIds }
  );
  return response.data;
}

export async function resendPrintJob(jobId: string): Promise<{ message: string; job: PrintJob }> {
  const response = await api.post<{ message: string; job: PrintJob }>(
    `/print-jobs/${jobId}/resend`
  );
  return response.data;
}

export async function deletePrintJob(jobId: string): Promise<{ message: string }> {
  const response = await api.delete<{ message: string }>(`/print-jobs/${jobId}`);
  return response.data;
}
