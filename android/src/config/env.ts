import { NativeModules, Platform } from 'react-native';

function resolveDevHostUrl(): string | null {
  if (!__DEV__) return null;
  try {
    const sourceCode = NativeModules.SourceCode;
    const scriptUrl: string | undefined =
      sourceCode?.getConstants?.()?.scriptURL || sourceCode?.scriptURL;
    if (typeof scriptUrl === 'string') {
      const match = scriptUrl.match(/^https?:\/\/([^/:]+)(?::\d+)?/i);
      const host = match?.[1];
      if (host && host !== 'localhost' && host !== '127.0.0.1') {
        return `http://${host}:8080/api/v1`;
      }
    }
  } catch {
    // Ignore and fall back to configured URL
  }
  return null;
}

// Android emulator maps 10.0.2.2 to host localhost.
// In Expo dev on a physical device, automatically match Metro's current LAN IP for live queue & stations.
const DEFAULT_HOST =
  Platform.OS === 'android' ? 'http://10.0.2.2:8080/api/v1' : 'http://localhost:8080/api/v1';

export const API_BASE_URL =
  resolveDevHostUrl() ||
  process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '') ||
  DEFAULT_HOST;

export const GOOGLE_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID || '';
export const GOOGLE_ANDROID_CLIENT_ID = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID || '';
