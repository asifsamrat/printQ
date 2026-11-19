import type {
  PrintJobStatus,
  ColorMode,
  PaperSize,
} from "./printJob";

export interface PrintJobTrackingFile {
  id: string;
  original_filename: string;
  file_size: number;
  mime_type: string;
}

export interface PrintJobTracking {
  id: string;
  user_id?: string;
  station_id: string;
  station_name: string;
  station_is_open?: boolean;
  file_name?: string;
  file_names?: string[];
  files?: PrintJobTrackingFile[];
  serial_number: number | null;
  status: PrintJobStatus;
  copies: number;
  color_mode: ColorMode;
  paper_size: PaperSize;
  double_sided: boolean;
  total_pages?: number | null;

  queue_position: number | null;
  queue_count?: number | null;
  last_finished_serial?: number | null;
  total_station_serial?: number | null;

  waiting_number: number | null;
  waiting_position?: number | null;

  created_at: string;
  called_at?: string;
  started_at?: string;
  completed_at?: string;
}

