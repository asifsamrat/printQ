import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL } from '../config/env';

const TOKEN_KEY = 'printq_auth_token';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function getStoredToken(): Promise<string | null> {
  return AsyncStorage.getItem(TOKEN_KEY);
}

export async function setStoredToken(token: string | null): Promise<void> {
  if (token) {
    await AsyncStorage.setItem(TOKEN_KEY, token);
  } else {
    await AsyncStorage.removeItem(TOKEN_KEY);
  }
}

interface RequestOptions extends RequestInit {
  isMultipart?: boolean;
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const token = await getStoredToken();
  const { isMultipart, ...fetchOptions } = options;
  const headers: Record<string, string> = {
    ...(fetchOptions.headers as Record<string, string>),
  };

  if (!isMultipart && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  if (isMultipart) {
    return new Promise<T>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const targetUrl = `${API_BASE_URL}${path}`;
      xhr.open((fetchOptions.method || 'POST').toUpperCase(), targetUrl);
      xhr.timeout = 120000;
      Object.entries(headers).forEach(([k, v]) => {
        if (k.toLowerCase() !== 'content-type' && v !== undefined) {
          xhr.setRequestHeader(k, v);
        }
      });
      xhr.onload = () => {
        const text = xhr.responseText || '';
        let data: any = null;
        try {
          data = text ? JSON.parse(text) : null;
        } catch {
          data = { error: text };
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(data as T);
        } else {
          const message = data?.error || data?.message || `Request failed (${xhr.status})`;
          reject(new ApiError(message, xhr.status));
        }
      };
      xhr.ontimeout = () => {
        reject(new ApiError(`Upload timed out connecting to ${API_BASE_URL}`, 0));
      };
      xhr.onerror = () => {
        reject(new ApiError(`Network error while uploading file to ${API_BASE_URL}`, 0));
      };
      xhr.send(fetchOptions.body as any);
    });
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...fetchOptions,
    headers,
  });

  const text = await response.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { error: text };
  }

  if (!response.ok) {
    const message = data?.error || data?.message || `Request failed (${response.status})`;
    throw new ApiError(message, response.status);
  }

  return data as T;
}
