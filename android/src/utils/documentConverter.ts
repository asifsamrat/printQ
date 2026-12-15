import * as FileSystem from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import { strFromU8, unzipSync } from 'fflate';
import { SavedLocalFile, saveLocalFile } from './savedFiles';
import { decodeBase64, encodeBase64, readUriAsBase64 } from './base64';
import { textToDocx } from './docxBuilder';
import { docxPreviewHtml, docxPrintHtml, renderDocx } from './docxRender';
import { imagesToDocx, pdfPagesToDocx } from './pdfToDocx';
import type { PdfPageModel } from './pdfViewerHtml';

const DOCX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const PDF_MIME_TYPE = 'application/pdf';

async function readBytes(uri: string): Promise<Uint8Array> {
  return decodeBase64(await readUriAsBase64(uri));
}

function getDocxParagraphs(documentXml: string): string[] {
  return Array.from(documentXml.matchAll(/<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g), (match) =>
    match[1]
      .replace(/<w:tab\b[^>]*\/>/g, '\t')
      .replace(/<w:br\b[^>]*\/>/g, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&')
  );
}

/** Plain text of a DOCX, one line per paragraph (used by the text editor). */
export async function readDocxText(uri: string): Promise<string> {
  const archive = unzipSync(await readBytes(uri), {
    filter: (file) => file.name === 'word/document.xml',
  });
  const documentXml = archive['word/document.xml'];
  if (!documentXml) throw new Error('This Word file is not a valid DOCX document.');
  return getDocxParagraphs(strFromU8(documentXml)).join('\n').trim();
}

export async function writeDocxText(uri: string, text: string): Promise<void> {
  await FileSystem.writeAsStringAsync(uri, encodeBase64(textToDocx(text)), {
    encoding: FileSystem.EncodingType.Base64,
  });
}

/** Paginated, formatted preview of a DOCX for a WebView. */
export async function loadDocxPreviewHtml(uri: string): Promise<string> {
  return docxPreviewHtml(renderDocx(await readBytes(uri)));
}

async function saveDocx(bytes: Uint8Array, sourceName: string): Promise<SavedLocalFile> {
  const documentDirectory = FileSystem.documentDirectory;
  if (!documentDirectory) throw new Error('App document storage is unavailable.');
  const baseName = sourceName.replace(/\.pdf$/i, '').trim() || 'Document';
  const name = `${baseName}.docx`;
  const safeName = name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const uri = `${documentDirectory}${Date.now()}_${safeName}`;
  await FileSystem.writeAsStringAsync(uri, encodeBase64(bytes), {
    encoding: FileSystem.EncodingType.Base64,
  });
  return saveLocalFile({ uri, name, mimeType: DOCX_MIME_TYPE });
}

/**
 * PDF -> Word from the analysed pages (see pdfViewerHtml): text keeps fonts, sizes, bold/italic,
 * alignment, indents and spacing; image-only pages are embedded as pictures.
 */
export async function convertPdfToWord(
  file: { uri: string; name: string },
  pages: PdfPageModel[]
): Promise<SavedLocalFile> {
  return saveDocx(pdfPagesToDocx(pages), file.name);
}

/** Scanned PDF -> Word using the original page photos (sharper than re-rendering the PDF). */
export async function convertScanToWord(
  file: { uri: string; name: string },
  pageImageUris: string[]
): Promise<SavedLocalFile> {
  const images: Uint8Array[] = [];
  for (const uri of pageImageUris) images.push(await readBytes(uri));
  return saveDocx(imagesToDocx(images), file.name);
}

/** Word -> PDF with the document's formatting, page size and margins. */
export async function convertWordToPdf(file: {
  uri: string;
  name: string;
}): Promise<SavedLocalFile> {
  if (!file.name.toLowerCase().endsWith('.docx')) {
    throw new Error(
      'Word-to-PDF conversion supports DOCX files. Legacy .doc files are not supported.'
    );
  }
  const rendered = renderDocx(await readBytes(file.uri));
  const output = await Print.printToFileAsync({
    html: docxPrintHtml(rendered),
    width: Math.round(rendered.page.width),
    height: Math.round(rendered.page.height),
  });
  const name = `${file.name.replace(/\.docx$/i, '').trim() || 'Document'}.pdf`;
  return saveLocalFile({ uri: output.uri, name, mimeType: PDF_MIME_TYPE });
}
