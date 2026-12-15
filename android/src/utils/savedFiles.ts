import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';

const SAVED_FILES_KEY = 'printq_saved_files';
const LOCAL_FILES_DIR = `${FileSystem.documentDirectory}local_files/`;

export interface SavedLocalFile {
  id: string;
  uri: string;
  name: string;
  mimeType?: string;
  previewUri?: string;
  previewUris?: string[];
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
  previewUri?: string;
  previewUris?: string[];
}): Promise<SavedLocalFile> {
  const safeName = file.name?.trim() || 'Untitled';
  const permanentUri = await persistFileToDocumentStorage(file.uri, safeName);
  const permanentPreviewUri = file.previewUri
    ? await persistFileToDocumentStorage(file.previewUri, `${safeName}_preview.jpg`)
    : undefined;
  const permanentPreviewUris = file.previewUris
    ? await Promise.all(
        file.previewUris.map((uri, index) =>
          persistFileToDocumentStorage(uri, `${safeName}_page_${index + 1}.jpg`)
        )
      )
    : undefined;
  const existing = await getSavedFiles();
  const entry: SavedLocalFile = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    uri: permanentUri,
    name: safeName,
    mimeType: file.mimeType,
    previewUri: permanentPreviewUri,
    previewUris: permanentPreviewUris,
    createdAt: new Date().toISOString(),
  };
  await AsyncStorage.setItem(SAVED_FILES_KEY, JSON.stringify([entry, ...existing]));
  return entry;
}

/** Renames the saved-file record pointing at `uri` (display name only; the stored file keeps its path). */
export async function renameSavedFileByUri(
  uri: string,
  newName: string
): Promise<SavedLocalFile[]> {
  const name = newName.trim();
  const existing = await getSavedFiles();
  if (!name) return existing;
  const next = existing.map((f) => (f.uri === uri ? { ...f, name } : f));
  await AsyncStorage.setItem(SAVED_FILES_KEY, JSON.stringify(next));
  return next;
}

export async function deleteSavedFile(id: string): Promise<SavedLocalFile[]> {
  return deleteSavedFiles([id]);
}

export async function deleteSavedFiles(ids: string[]): Promise<SavedLocalFile[]> {
  if (ids.length === 0) return getSavedFiles();
  const idSet = new Set(ids);
  const existing = await getSavedFiles();
  const targets = existing.filter((f) => idSet.has(f.id));
  const next = existing.filter((f) => !idSet.has(f.id));
  await AsyncStorage.setItem(SAVED_FILES_KEY, JSON.stringify(next));

  await Promise.all(
    targets.map(async (target) => {
      const storedUris = [target.uri, target.previewUri, ...(target.previewUris || [])].filter(
        (uri): uri is string => Boolean(uri)
      );
      await Promise.all(
        storedUris.map(async (uri) => {
          if (
            FileSystem.documentDirectory &&
            uri.startsWith(FileSystem.documentDirectory)
          ) {
            try {
              await FileSystem.deleteAsync(uri, { idempotent: true });
            } catch {
              // Ignore file cleanup errors after removing the saved-file record.
            }
          }
        })
      );
    })
  );
  return next;
}
