import AsyncStorage from '@react-native-async-storage/async-storage';

export type ScanFilter = 'original' | 'magic' | 'lighten' | 'bw' | 'gray';
export type ScanMode = 'single' | 'batch';
export type PdfPageSize = 'a4' | 'letter' | 'fit';
export type ScanQuality = 'standard' | 'high';

export interface ScanAdjustments {
  brightness: number; // -100..100
  contrast: number; // -100..100
  sharpness: number; // 0..100
}

export interface ScanSettings {
  defaultMode: ScanMode;
  defaultFilter: ScanFilter;
  pageSize: PdfPageSize;
  quality: ScanQuality;
  liveDetection: boolean;
  autoCapture: boolean;
}

export const DEFAULT_ADJUSTMENTS: ScanAdjustments = { brightness: 0, contrast: 0, sharpness: 0 };

export const DEFAULT_SCAN_SETTINGS: ScanSettings = {
  defaultMode: 'single',
  defaultFilter: 'magic',
  pageSize: 'a4',
  quality: 'standard',
  liveDetection: true,
  autoCapture: false,
};

/** Longest side of the captured photo and of the straightened page, plus JPEG quality. */
export const QUALITY_PRESETS: Record<ScanQuality, { captureDim: number; pageDim: number; jpeg: number }> = {
  standard: { captureDim: 2400, pageDim: 2000, jpeg: 0.88 },
  high: { captureDim: 3000, pageDim: 2400, jpeg: 0.93 },
};

const STORAGE_KEY = 'printq.scanSettings.v1';

export async function loadScanSettings(): Promise<ScanSettings> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SCAN_SETTINGS;
    return { ...DEFAULT_SCAN_SETTINGS, ...(JSON.parse(raw) as Partial<ScanSettings>) };
  } catch {
    return DEFAULT_SCAN_SETTINGS;
  }
}

export async function saveScanSettings(settings: ScanSettings): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Settings are a convenience; failing to persist them must not break scanning.
  }
}

export function hasAdjustments(adjust: ScanAdjustments | undefined): boolean {
  return Boolean(adjust && (adjust.brightness || adjust.contrast || adjust.sharpness));
}
