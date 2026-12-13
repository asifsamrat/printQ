import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';

const SAVED_FILES_KEY = 'printq_saved_files';
const LOCAL_FILES_DIR = `${FileSystem.documentDirectory}local_files/`;

export interface SavedLocalFile {
  id: string;
  uri: string;
  name: string;
  mimeType?: string;
  createdAt: string;
}

function sanitizeFileName(name: string): string {
  const cleaned = (name || 'document')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_{2,}/g, '_');
  return cleaned.slice(-80) || 'document';
}

/** Ensures a picked/cached file is copied into permanent offline documentDirectory storage. */
async function persistFileToDocumentStorage(uri: string, name: string): Promise<string> {
  if (!uri) return uri;
  const baseDocDir = FileSystem.documentDirectory || '';
  if (baseDocDir && uri.startsWith(baseDocDir)) {
    return uri;
  }

  try {
    await FileSystem.makeDirectoryAsync(LOCAL_FILES_DIR, { intermediates: true });
    const targetUri = `${LOCAL_FILES_DIR}${Date.now()}_${sanitizeFileName(name)}`;
    await FileSystem.copyAsync({ from: uri, to: targetUri });
    return targetUri;
  } catch {
    return uri;
  }
}

export async function getSavedFiles(): Promise<SavedLocalFile[]> {
  try {
    const raw = await AsyncStorage.getItem(SAVED_FILES_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export async function saveLocalFile(file: {
  uri: string;
  name: string;
  mimeType?: string;
}): Promise<SavedLocalFile> {
  const safeName = file.name?.trim() || 'Untitled';
  const permanentUri = await persistFileToDocumentStorage(file.uri, safeName);
  const existing = await getSavedFiles();
  const entry: SavedLocalFile = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    uri: permanentUri,
    name: safeName,
    mimeType: file.mimeType,
    createdAt: new Date().toISOString(),
  };
  await AsyncStorage.setItem(SAVED_FILES_KEY, JSON.stringify([entry, ...existing]));
  return entry;
}

export async function deleteSavedFile(id: string): Promise<SavedLocalFile[]> {
  const existing = await getSavedFiles();
  const target = existing.find((f) => f.id === id);
  const next = existing.filter((f) => f.id !== id);
  await AsyncStorage.setItem(SAVED_FILES_KEY, JSON.stringify(next));

  if (target?.uri && FileSystem.documentDirectory && target.uri.startsWith(FileSystem.documentDirectory)) {
    try {
      await FileSystem.deleteAsync(target.uri, { idempotent: true });
    } catch {
      // Ignore cleanup errors
    }
  }
  return next;
}
