import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as authApi from '../api/auth';
import * as jobsApi from '../api/printJobs';
import { ApiError, getStoredToken, setStoredToken } from '../api/client';
import { User } from '../types/api';

const GUEST_JOBS_KEY = 'printq_guest_job_ids';
const GUEST_NAME_KEY = 'printq_guest_name';
const LOCAL_USER_KEY = 'printq_local_user';

function generateGuestName(): string {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `Guest-${num}`;
}

interface AuthContextValue {
  user: User | null;
  guestName: string;
  isLoading: boolean;
  guestJobIds: string[];
  hasBackendSession: boolean;
  saveLocalProfile: (profile: { name: string; email?: string; phone?: string }) => Promise<void>;
  signIn: (identifier: string, password: string) => Promise<void>;
  signUp: (payload: { name: string; email?: string; phone?: string; password: string }) => Promise<void>;
  signInWithGoogle: (credential: string) => Promise<void>;
  signOut: () => Promise<void>;
  addGuestJobId: (jobId: string) => Promise<void>;
  removeGuestJobId: (jobId: string) => Promise<void>;
  removeGuestJobIds: (jobIds: string[]) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [guestName, setGuestName] = useState<string>('Guest');
  const [isLoading, setIsLoading] = useState(true);
  const [guestJobIds, setGuestJobIds] = useState<string[]>([]);
  // Mirrors guestJobIds so concurrent add/remove calls never work from a stale list.
  const guestJobIdsRef = useRef<string[]>([]);
  const [hasBackendSession, setHasBackendSession] = useState(false);

  const persistLocalUser = async (u: User | null) => {
    if (u) {
      await AsyncStorage.setItem(LOCAL_USER_KEY, JSON.stringify(u));
    } else {
      await AsyncStorage.removeItem(LOCAL_USER_KEY);
    }
  };

  const claimPendingGuestJobs = useCallback(async (ids: string[]) => {
    if (ids.length === 0) return;
    try {
      await jobsApi.claimGuestJobs(ids);
      guestJobIdsRef.current = [];
      setGuestJobIds([]);
      await AsyncStorage.removeItem(GUEST_JOBS_KEY);
    } catch {
      // Keep guest IDs locally if offline or claim fails
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        let storedName = await AsyncStorage.getItem(GUEST_NAME_KEY);
        if (!storedName) {
          storedName = generateGuestName();
          await AsyncStorage.setItem(GUEST_NAME_KEY, storedName);
        }
        setGuestName(storedName);

        const storedGuest = await AsyncStorage.getItem(GUEST_JOBS_KEY);
        let parsedGuest: string[] = [];
        try {
          const raw = storedGuest ? JSON.parse(storedGuest) : [];
          parsedGuest = Array.isArray(raw) ? raw : [];
        } catch {
          // Ignore corrupt guest-job cache
        }
        guestJobIdsRef.current = parsedGuest;
        setGuestJobIds(parsedGuest);

        const cachedUserRaw = await AsyncStorage.getItem(LOCAL_USER_KEY);
        if (cachedUserRaw) {
          try {
            setUser(JSON.parse(cachedUserRaw));
          } catch {
            // Ignore corrupt cache
          }
        }

        const token = await getStoredToken();
        if (token) {
          setHasBackendSession(true);
          try {
            const me = await authApi.getMe();
            setUser(me);
            await persistLocalUser(me);
            await claimPendingGuestJobs(parsedGuest);
          } catch (err: any) {
            // Only clear backend token on explicit auth rejection; keep offline profile intact
            if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
              await setStoredToken(null);
              setHasBackendSession(false);
            }
          }
        }
      } finally {
        setIsLoading(false);
      }
    })();
  }, [claimPendingGuestJobs]);

  const saveLocalProfile = async (profile: {
    name: string;
    email?: string;
    phone?: string;
  }) => {
    const cleanName = profile.name.trim() || guestName || 'Guest';
    const now = new Date().toISOString();
    const localUser: User = {
      id: user?.id || `local-${Date.now()}`,
      name: cleanName,
      email: profile.email?.trim() || undefined,
      phone: profile.phone?.trim() || undefined,
      role: 'CUSTOMER',
      is_active: true,
      created_at: user?.created_at || now,
      updated_at: now,
    };
    setGuestName(cleanName);
    await AsyncStorage.setItem(GUEST_NAME_KEY, cleanName);
    setUser(localUser);
    await persistLocalUser(localUser);
  };

  const signIn = async (identifier: string, password: string) => {
    const res = await authApi.login(identifier, password);
    await setStoredToken(res.access_token);
    setHasBackendSession(true);
    setUser(res.user);
    await persistLocalUser(res.user);
    await claimPendingGuestJobs(guestJobIdsRef.current);
  };

  const signUp = async (payload: { name: string; email?: string; phone?: string; password: string }) => {
    const res = await authApi.register(payload);
    await setStoredToken(res.access_token);
    setHasBackendSession(true);
    setUser(res.user);
    await persistLocalUser(res.user);
    await claimPendingGuestJobs(guestJobIdsRef.current);
  };

  const signInWithGoogle = async (credential: string) => {
    const res = await authApi.googleLogin(credential);
    await setStoredToken(res.access_token);
    setHasBackendSession(true);
    setUser(res.user);
    await persistLocalUser(res.user);
    await claimPendingGuestJobs(guestJobIdsRef.current);
  };

  const signOut = async () => {
    await setStoredToken(null);
    setHasBackendSession(false);
    setUser(null);
    await persistLocalUser(null);
  };

  // Stable callbacks: screens list these in hook dependency arrays.
  const updateGuestJobIds = useCallback(async (updater: (prev: string[]) => string[]) => {
    const next = updater(guestJobIdsRef.current);
    guestJobIdsRef.current = next;
    setGuestJobIds(next);
    await AsyncStorage.setItem(GUEST_JOBS_KEY, JSON.stringify(next));
  }, []);

  const addGuestJobId = useCallback(
    async (jobId: string) => {
      if (!jobId) return;
      await updateGuestJobIds((prev) => Array.from(new Set([jobId, ...prev])));
    },
    [updateGuestJobIds]
  );

  const removeGuestJobIds = useCallback(
    async (jobIds: string[]) => {
      if (jobIds.length === 0) return;
      const drop = new Set(jobIds);
      await updateGuestJobIds((prev) => prev.filter((id) => !drop.has(id)));
    },
    [updateGuestJobIds]
  );

  const removeGuestJobId = useCallback(
    (jobId: string) => removeGuestJobIds([jobId]),
    [removeGuestJobIds]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        guestName,
        isLoading,
        guestJobIds,
        hasBackendSession,
        saveLocalProfile,
        signIn,
        signUp,
        signInWithGoogle,
        signOut,
        addGuestJobId,
        removeGuestJobId,
        removeGuestJobIds,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
