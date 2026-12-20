export type UserRole = 'CUSTOMER' | 'OPERATOR';

export interface User {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  role: UserRole;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface AuthResponse {
  access_token: string;
  user: User;
}

export interface PrintStation {
  id: string;
  name: string;
  description?: string;
  address: string;
  phone?: string;
  is_open: boolean;
  bw_price_per_page?: number;
  color_price_per_page?: number;
  /** Station location; null until its operator sets it. */
  latitude?: number | null;
  longitude?: number | null;
  created_by: string;
  owner_email?: string;
  owner_name?: string;
  created_at: string;
  updated_at: string;
}

export type PrintJobStatus =
  | 'QUEUED'
  | 'CALLED'
  | 'PRINTING'
  | 'COMPLETED'
  | 'OWNER_ABSENT'
  | 'CANCELLED'
  | 'FAILED';

export type ColorMode = 'BLACK_WHITE' | 'COLOR';
export type PaperSize = 'A4' | 'A3' | 'A5' | 'LETTER' | 'LEGAL';

export interface PrintJobFile {
  id: string;
  print_job_id?: string;
  original_filename: string;
  mime_type: string;
  file_size: number;
}

export interface PrintJob {
  id: string;
  user_id?: string;
  station_id: string;
  serial_number?: number;
  status: PrintJobStatus;
  file_name?: string;
  file_names?: string[];
  files?: PrintJobFile[];
  copies: number;
  color_mode: ColorMode;
  paper_size: PaperSize;
  double_sided: boolean;
  total_pages?: number;
  message?: string;
  created_at: string;
  called_at?: string;
  started_at?: string;
  completed_at?: string;
  updated_at?: string;
}

export interface PrintJobTracking {
  id: string;
  station_id: string;
  station_name: string;
  station_email?: string;
  station_is_open: boolean;
  file_name?: string;
  file_names?: string[];
  files?: PrintJobFile[];
  serial_number?: number;
  waiting_number?: number;
  status: PrintJobStatus;
  queue_position?: number;
  queue_count?: number;
  last_finished_serial?: number;
  total_station_serial?: number;
  copies: number;
  color_mode: ColorMode;
  paper_size: PaperSize;
  double_sided: boolean;
  total_pages?: number;
  message?: string;
  created_at: string;
  called_at?: string;
  started_at?: string;
  completed_at?: string;
  updated_at?: string;
}

export interface NotificationItem {
  id: string;
  user_id: string;
  type: string;
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
}
