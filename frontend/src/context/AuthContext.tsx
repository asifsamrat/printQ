import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { signInWithPopup } from "firebase/auth";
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
  switchRole: (role: "CUSTOMER" | "OPERATOR" | "ADMIN") => Promise<void>;
  updateProfile: (data: { name: string; role: "CUSTOMER" | "OPERATOR" }) => Promise<void>;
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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const savedUser = localStorage.getItem("user");

    if (savedUser) {
      try {
        setUser(JSON.parse(savedUser) as User);
      } catch {
        localStorage.removeItem("user");
        localStorage.removeItem("access_token");
      }
    }

    setLoading(false);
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

  const switchRole = async (targetRole: "CUSTOMER" | "OPERATOR" | "ADMIN") => {
    const response = await api.post<LoginResponse>("/users/switch-mode", {
      role: targetRole,
    });

    const token = response.data.access_token || response.data.token || "";
    const updatedUser = response.data.user;

    localStorage.setItem("access_token", token);
    localStorage.setItem("user", JSON.stringify(updatedUser));
    setUser(updatedUser);
  };

  const updateProfile = async (data: { name: string; role: "CUSTOMER" | "OPERATOR" }) => {
    const response = await api.patch<LoginResponse>("/users/profile", data);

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
  };

  return (
    <AuthContext.Provider
      value={{ user, loading, login, loginWithGoogle, signInWithGoogleFirebase, register, switchRole, updateProfile, updateSettings, logout }}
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
