import DocumentScanner from '../../modules/document-scanner';
import { SavedLocalFile, saveLocalFile } from './savedFiles';

// Google's ML Kit Document Scanner (local module in modules/document-scanner): live edge
// detection on the camera feed, auto-capture, crop adjustment, filters, shadow / stain removal,
// several pages and gallery import, all done natively through Google Play services.

/** Most pages one scan may hold. */
const PAGE_LIMIT = 50;

export type NativeScanResult =
  | { status: 'saved'; file: SavedLocalFile }
  | { status: 'canceled' }
  /** No ML Kit on this phone or in this build (e.g. no Google Play services): use the built-in scanner. */
  | { status: 'unavailable'; reason?: string };

function scanFileName(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `Scan_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(
    d.getMinutes()
  )}${pad(d.getSeconds())}.pdf`;
}

/**
 * Opens the ML Kit scanner and saves the result to the app's files as a PDF, with the page
 * images kept for previews (the same shape the built-in scanner saves).
 */
export async function scanWithNativeScanner(): Promise<NativeScanResult> {
  if (!DocumentScanner) return { status: 'unavailable', reason: 'not-in-this-build' };

  let result;
  try {
    result = await DocumentScanner.scanAsync({ pageLimit: PAGE_LIMIT, galleryImportAllowed: true });
  } catch (err: any) {
    return { status: 'unavailable', reason: err?.message };
  }

  if (result.canceled) return { status: 'canceled' };
  const pages = result.pages ?? [];
  if (!result.pdfUri) {
    return pages.length > 0 ? { status: 'unavailable', reason: 'no-pdf' } : { status: 'canceled' };
  }

  const file = await saveLocalFile({
    uri: result.pdfUri,
    name: scanFileName(),
    mimeType: 'application/pdf',
    previewUri: pages[0],
    previewUris: pages.length > 0 ? pages : undefined,
  });
  return { status: 'saved', file };
}
