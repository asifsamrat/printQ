export type PrintJobStatus =
  | "QUEUED"
  | "CALLED"
  | "PRINTING"
  | "COMPLETED"
  | "OWNER_ABSENT"
  | "CANCELLED"
  | "FAILED";

export type ColorMode = "BLACK_WHITE" | "COLOR";

export type PaperSize = "A4" | "A3" | "A5" | "LETTER" | "LEGAL";

export interface CreatePrintJobRequest {
  station_id: string;
  copies: number;
  color_mode: ColorMode;
  paper_size: PaperSize;
  double_sided: boolean;
  is_urgent?: boolean;
  total_pages?: number;
  files: File[];
}

export interface PrintJobItemFile {
  id: string;
  original_filename: string;
  file_size?: number;
  mime_type?: string;
}

export interface PrintJob {
  id: string;
  user_id: string;
  user_name?: string;
  user_email?: string;
  station_id: string;
  serial_number: number | null;
  status: PrintJobStatus;
  file_name?: string;
  file_names?: string[];
  files?: PrintJobItemFile[];
  copies: number;
  color_mode: ColorMode;
  paper_size: PaperSize;
  double_sided: boolean;
  is_urgent?: boolean;
  total_pages?: number | null;
  created_at: string;
  called_at?: string;
  started_at?: string;
  completed_at?: string;
}
