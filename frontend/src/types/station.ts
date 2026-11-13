export interface PrintStation {
  id: string;
  name: string;
  description?: string;
  address: string;
  phone?: string;
  is_open: boolean;
  created_by?: string;
  owner_email?: string;
  owner_name?: string;
  created_at?: string;
  updated_at?: string;
}
