export type UserRole = "CUSTOMER" | "OPERATOR" | "ADMIN";

export interface User {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  role: UserRole;
}

export interface LoginRequest {
  identifier: string;
  password: string;
}

export interface RegisterRequest {
  name: string;
  email?: string;
  phone?: string;
  password: string;
}

// Expected login API response.
// Adjust these fields if your Go backend uses different JSON names.
export interface LoginResponse {
  access_token?: string;
  token?: string;
  user: User;
}
