import type { PrintJobItemFile } from "./printJob";

export interface WaitingListEntry {
  id: string;
  print_job_id: string;
  waiting_number: number;
  status: string;
  created_at: string;
  called_at?: string;
  completed_at?: string;

  // Enriched fields from PrintJob, User, and Files
  serial_number?: number;
  copies?: number;
  color_mode?: string;
  paper_size?: string;
  double_sided?: boolean;
  job_status?: string;
  user_name?: string;
  user_email?: string;
  file_name?: string;
  file_names?: string[];
  files?: PrintJobItemFile[];
}

export interface OperatorStation {
  id: string;
  name: string;
  description?: string;
  address: string;
  phone?: string;
  is_open: boolean;
  bw_price_per_page?: number;
  color_price_per_page?: number;
  latitude?: number | null;
  longitude?: number | null;
}

