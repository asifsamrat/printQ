import type {
  PrintJobStatus,
  ColorMode,
  PaperSize,
} from "./printJob";

export interface PrintJobTracking {
  id: string;
  user_id?: string;
  station_id: string;
  station_name: string;
  file_name?: string;
  serial_number: number | null;
  status: PrintJobStatus;
  copies: number;
  color_mode: ColorMode;
  paper_size: PaperSize;
  double_sided: boolean;
  total_pages?: number | null;

  queue_position: number | null;
  last_finished_serial?: number | null;

  waiting_number: number | null;
  waiting_position?: number | null;

  created_at: string;
  called_at?: string;
  started_at?: string;
  completed_at?: string;
}

