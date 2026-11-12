export interface WaitingListEntry {
  id: string;
  print_job_id: string;
  waiting_number: number;
  status: string;
  created_at: string;
  called_at?: string;
  completed_at?: string;
}

export interface OperatorStation {
  id: string;
  name: string;
  address: string;
  phone?: string;
  is_open: boolean;
}

