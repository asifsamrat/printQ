import api from "./axios";
import type { CreatePrintJobRequest, PrintJob } from "../types/printJob";

export async function createPrintJob(
  data: CreatePrintJobRequest,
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

  formData.append("file", data.file);

  const response = await api.post<PrintJob>("/print-jobs", formData);

  return response.data;
}
