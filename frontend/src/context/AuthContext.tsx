import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { signInWithPopup, signOut } from "firebase/auth";
import { auth, googleProvider } from "../config/firebase";

import api from "../api/axios";
import { claimPrintJobs } from "../api/printJobApi";
import type {
  LoginRequest,
  LoginResponse,
  RegisterRequest,
  User,
} from "../types/auth";

interface AuthContextType {
  user: User | null;
  loading: boolean;
  login: (data: LoginRequest) => Promise<void>;
  loginWithGoogle: (credential: string) => Promise<void>;
  signInWithGoogleFirebase: () => Promise<void>;
  register: (data: RegisterRequest) => Promise<void>;
  switchRole: (role: "CUSTOMER" | "OPERATOR") => Promise<void>;
  updateSettings: (data: { name: string; current_password?: string; new_password?: string }) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Helper to claim stored guest jobs upon login
async function checkAndClaimGuestJobs() {
  try {
    const raw = localStorage.getItem("guest_job_ids");
    if (!raw) return;
    const jobIds = JSON.parse(raw) as string[];
    if (Array.isArray(jobIds) && jobIds.length > 0) {
      await claimPrintJobs(jobIds);
      localStorage.removeItem("guest_job_ids");
    }
  } catch (err) {
    console.error("Failed to auto-claim guest jobs:", err);
  }
}

// Check if a stored JWT token is structurally valid and not expired
function isJwtTokenValid(token: string | null): boolean {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;

  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded)) as { exp?: number };
    if (typeof payload.exp === "number") {
      return payload.exp * 1000 > Date.now();
    }
    return true;
  } catch {
    return false;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const savedUser = localStorage.getItem("user");
    const token = localStorage.getItem("access_token");

    if (savedUser && isJwtTokenValid(token)) {
      try {
        setUser(JSON.parse(savedUser) as User);
      } catch {
        localStorage.removeItem("user");
        localStorage.removeItem("access_token");
      }
    } else if (savedUser || token) {
      localStorage.removeItem("user");
      localStorage.removeItem("access_token");
    }

    setLoading(false);

    const handleUnauthorized = () => {
      setUser(null);
    };

    window.addEventListener("auth:unauthorized", handleUnauthorized);
    return () => {
      window.removeEventListener("auth:unauthorized", handleUnauthorized);
    };
  }, []);

  const login = async (data: LoginRequest) => {
    const response = await api.post<LoginResponse>("/auth/login", data);

    const token = response.data.access_token || response.data.token || "";
    const user = response.data.user;

    localStorage.setItem("access_token", token);
    localStorage.setItem("user", JSON.stringify(user));

    setUser(user);
    await checkAndClaimGuestJobs();
  };

  const loginWithGoogle = async (credential: string) => {
    const response = await api.post<LoginResponse>("/auth/google", {
      credential,
    });

    const token = response.data.access_token || response.data.token || "";
    const user = response.data.user;

    localStorage.setItem("access_token", token);
    localStorage.setItem("user", JSON.stringify(user));

    setUser(user);
    await checkAndClaimGuestJobs();
  };

  const signInWithGoogleFirebase = async () => {
    const result = await signInWithPopup(auth, googleProvider);
    const idToken = await result.user.getIdToken();
    await loginWithGoogle(idToken);
  };

  const register = async (data: RegisterRequest) => {
    await api.post("/auth/register", data);
  };

  const switchRole = async (targetRole: "CUSTOMER" | "OPERATOR") => {
    const response = await api.post<LoginResponse>("/users/switch-mode", {
      role: targetRole,
    });

    const token = response.data.access_token || response.data.token || "";
    const updatedUser = response.data.user;

    localStorage.setItem("access_token", token);
    localStorage.setItem("user", JSON.stringify(updatedUser));
    setUser(updatedUser);
  };

  const updateSettings = async (data: { name: string; current_password?: string; new_password?: string }) => {
    const response = await api.patch<LoginResponse>("/users/settings", data);

    const token = response.data.access_token || response.data.token || "";
    const updatedUser = response.data.user;

    localStorage.setItem("access_token", token);
    localStorage.setItem("user", JSON.stringify(updatedUser));
    setUser(updatedUser);
  };

  const logout = () => {
    localStorage.removeItem("access_token");
    localStorage.removeItem("user");
    setUser(null);
    void signOut(auth).catch(() => {});
  };

  return (
    <AuthContext.Provider
      value={{ user, loading, login, loginWithGoogle, signInWithGoogleFirebase, register, switchRole, updateSettings, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used inside AuthProvider");
  }

  return context;
}
