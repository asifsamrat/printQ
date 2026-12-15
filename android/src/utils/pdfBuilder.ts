import * as Print from 'expo-print';
import { readUriAsBase64 } from './base64';
import type { PdfPageSize } from './scanSettings';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface PdfBuildOptions {
  /** 'a4' and 'letter' are fixed portrait sheets; 'fit' sizes the sheet to the first page's shape. */
  pageSize?: PdfPageSize;
  /** width / height of the first page image, used by 'fit'. */
  firstPageAspect?: number;
}

const PAGE_POINTS: Record<Exclude<PdfPageSize, 'fit'>, { width: number; height: number }> = {
  a4: { width: 595, height: 842 },
  letter: { width: 612, height: 792 },
};

function resolvePageSize(options?: PdfBuildOptions): { width: number; height: number } {
  const size = options?.pageSize ?? 'a4';
  if (size !== 'fit') return PAGE_POINTS[size];
  const aspect = options?.firstPageAspect;
  if (!aspect || !Number.isFinite(aspect) || aspect <= 0) return PAGE_POINTS.a4;
  // Keep the longer side at A4's long edge so the PDF opens at a familiar size.
  return aspect >= 1
    ? { width: 842, height: Math.round(842 / aspect) }
    : { width: Math.round(842 * aspect), height: 842 };
}

/**
 * Creates a real multi-page PDF using Android's native print renderer.
 */
export async function buildPdfFromJpegUris(
  imageUris: string[],
  fileName: string,
  options?: PdfBuildOptions
): Promise<string> {
  if (imageUris.length === 0) {
    throw new Error('No scanned pages were provided.');
  }
  const { width, height } = resolvePageSize(options);

  const pages = await Promise.all(
    imageUris.map(async (uri, index) => {
      const base64 = await readUriAsBase64(uri);
      if (!base64) throw new Error(`Could not read scanned page ${index + 1}.`);
      return `<div class="page"><img src="data:image/jpeg;base64,${escapeHtml(base64)}" /></div>`;
    })
  );

  const title = escapeHtml(fileName.replace(/\.pdf$/i, '') || 'Scanned document');
  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>${title}</title>
  <style>
    @page { size: ${width}pt ${height}pt; margin: 0; }
    html, body { margin: 0; padding: 0; background: #FFFFFF; }
    .page {
      width: ${width}pt;
      height: ${height}pt;
      overflow: hidden;
      page-break-after: always;
      break-after: page;
      background: #FFFFFF;
    }
    .page:last-child { page-break-after: auto; break-after: auto; }
    img {
      width: 100%;
      height: 100%;
      object-fit: contain;
      display: block;
    }
  </style>
</head>
<body>${pages.join('')}</body>
</html>`;

  const output = await Print.printToFileAsync({
    html,
    width,
    height,
    base64: false,
  });
  if (!output.uri) throw new Error('The PDF renderer did not create a file.');
  return output.uri;
}
