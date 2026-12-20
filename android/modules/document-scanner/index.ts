import { requireOptionalNativeModule } from 'expo';

export interface ScanResult {
  canceled: boolean;
  /** file:// JPEG of each page, in order. */
  pages?: string[];
  /** file:// PDF of all pages. */
  pdfUri?: string | null;
  pageCount?: number;
}

interface PrintqDocumentScannerModule {
  scanAsync(options: { pageLimit?: number; galleryImportAllowed?: boolean }): Promise<ScanResult>;
}

/** Google's ML Kit document scanner, or null in a build without this native module. */
const DocumentScanner = requireOptionalNativeModule<PrintqDocumentScannerModule>('PrintqDocumentScanner');

export default DocumentScanner;
