import * as FileSystem from 'expo-file-system/legacy';
import { API_BASE_URL } from '../config/env';
import { PrintJobTracking } from '../types/api';
import { getSavedFiles } from './savedFiles';

export interface JobFileEntry {
  /** Server file id, when the job came back from the server. */
  id?: string;
  name: string;
  mimeType?: string;
}

export interface PreviewableFile {
  uri: string;
  name: string;
  mimeType?: string;
  previewUri?: string;
  previewUris?: string[];
}

/**
 * A file name as people should read it: "My%20Report.pdf" becomes "My Report.pdf"
 * (Android can percent-encode names). Names that do not decode cleanly are kept as they are.
 */
export function displayFileName(name: string | null | undefined): string {
  const trimmed = (name || '').trim();
  if (!/%[0-9a-f]{2}/i.test(trimmed)) return trimmed;
  try {
    return decodeURIComponent(trimmed).trim();
  } catch {
    return trimmed;
  }
}

/** The job's files in send order, with server ids when known. */
export function jobFileEntries(job: PrintJobTracking): JobFileEntry[] {
  if (job.files && job.files.length > 0) {
    return job.files.map((f) => ({
      id: f.id,
      name: displayFileName(f.original_filename),
      mimeType: f.mime_type,
    }));
  }
  const names =
    job.file_names && job.file_names.length > 0
      ? job.file_names
      : job.file_name
        ? [job.file_name]
        : [];
  return names.map((name) => ({ name: displayFileName(name) }));
}

/** First file's name and how many more files the job has, for one-line summaries. */
export function jobFilesSummary(job: PrintJobTracking): { name: string; more: number } {
  const entries = jobFileEntries(job);
  return {
    name: entries[0]?.name?.trim() || 'Document',
    more: Math.max(0, entries.length - 1),
  };
}

function extensionOf(name: string): string {
  const match = name.toLowerCase().match(/\.[a-z0-9]{1,5}$/);
  return match ? match[0] : '';
}

/**
 * A local copy of a sent file, ready for the document viewer: the file from the server
 * (downloaded once into the cache), else the copy saved on this phone when it was sent.
 */
export async function resolveJobFile(entry: JobFileEntry): Promise<PreviewableFile> {
  if (entry.id && FileSystem.cacheDirectory) {
    const dir = `${FileSystem.cacheDirectory}job-files/`;
    const target = `${dir}${entry.id}${extensionOf(entry.name)}`;
    try {
      const cached = await FileSystem.getInfoAsync(target);
      if (cached.exists && (cached.size ?? 0) > 0) {
        return { uri: target, name: entry.name, mimeType: entry.mimeType };
      }
      await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
      const result = await FileSystem.downloadAsync(
        `${API_BASE_URL}/print-jobs/files/${encodeURIComponent(entry.id)}`,
        target
      );
      if (result.status >= 200 && result.status < 300) {
        return { uri: result.uri, name: entry.name, mimeType: entry.mimeType };
      }
      await FileSystem.deleteAsync(target, { idempotent: true });
    } catch {
      // Offline or the station removed the file: try the copy on this phone.
    }
  }

  const saved = (await getSavedFiles()).find((f) => displayFileName(f.name) === entry.name);
  if (saved) {
    const info = await FileSystem.getInfoAsync(saved.uri).catch(() => null);
    if (info?.exists) {
      return {
        uri: saved.uri,
        name: entry.name,
        mimeType: saved.mimeType ?? entry.mimeType,
        previewUri: saved.previewUri,
        previewUris: saved.previewUris,
      };
    }
  }
  throw new Error('This file is no longer available on the server or on this phone.');
}
