import api from "./axios";
import type {
  CreatePrintJobRequest,
  PrintJob,
} from "../types/printJob";
import type { PrintJobTracking } from "../types/printJobTracking";

export interface PrintJobHistoryResponse {
  jobs: PrintJobTracking[];
}

export async function createPrintJob(data: CreatePrintJobRequest): Promise<PrintJob> {
  const formData = new FormData();

  formData.append("station_id", data.station_id);
  formData.append("copies", String(data.copies));
  formData.append("color_mode", data.color_mode);
  formData.append("paper_size", data.paper_size);
  formData.append("double_sided", String(data.double_sided));
  formData.append("is_urgent", String(Boolean(data.is_urgent)));
  if ((data as any).guest_name) {
    formData.append("guest_name", String((data as any).guest_name));
  }

  if (data.total_pages !== undefined) {
    formData.append("total_pages", String(data.total_pages));
  }
  if ((data as any).message) {
    formData.append("message", String((data as any).message));
  }

  data.files.forEach((f) => {
    formData.append("files", f);
  });

  const response = await api.post<{ job: PrintJob } | PrintJob>(
    "/print-jobs",
    formData
  );

  if ("job" in response.data) {
    return response.data.job;
  }
  return response.data;
}

export async function getMyPrintJobs(
  limit = 20,
  offset = 0
): Promise<PrintJobHistoryResponse> {
  const response = await api.get<PrintJobHistoryResponse>(
    "/print-jobs/me",
    { params: { limit, offset } }
  );

  return response.data;
}

export async function claimPrintJobs(
  jobIds: string[]
): Promise<{ message: string; claimed: number }> {
  const response = await api.post<{ message: string; claimed: number }>(
    "/print-jobs/claim",
    { job_ids: jobIds }
  );
  return response.data;
}

export async function resendPrintJob(
  jobId: string
): Promise<{ message: string; job: PrintJob }> {
  const response = await api.post<{ message: string; job: PrintJob }>(
    `/print-jobs/${jobId}/resend`
  );
  return response.data;
}

export async function addFilesToPrintJob(
  jobId: string,
  files: File[]
): Promise<{ message: string; files: any[] }> {
  const formData = new FormData();
  files.forEach((file) => {
    formData.append("files", file);
  });

  const response = await api.post<{ message: string; files: any[] }>(
    `/print-jobs/${jobId}/files`,
    formData,
    {
      headers: {
        "Content-Type": "multipart/form-data",
      },
    }
  );
  return response.data;
}

export async function deletePrintJob(
  jobId: string
): Promise<{ message: string }> {
  const response = await api.delete<{ message: string }>(`/print-jobs/${jobId}`);
  return response.data;
}
