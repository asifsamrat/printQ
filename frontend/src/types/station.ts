export interface PrintStation {
  id: string;
  name: string;
  description?: string;
  address: string;
  phone?: string;
  is_open: boolean;
  created_at?: string;
  updated_at?: string;
}
