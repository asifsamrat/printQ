import * as FileSystem from 'expo-file-system/legacy';

function base64ToBytes(b64: string): Uint8Array {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const clean = b64.replace(/[^A-Za-z0-9+/=]/g, '');
  const len = clean.length;
  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;
  const out = new Uint8Array((len * 3) / 4 - padding);
  let p = 0;
  for (let i = 0; i < len; i += 4) {
    const e1 = chars.indexOf(clean[i]);
    const e2 = chars.indexOf(clean[i + 1]);
    const e3 = chars.indexOf(clean[i + 2]);
    const e4 = chars.indexOf(clean[i + 3]);
    const n = (e1 << 18) | (e2 << 12) | ((e3 & 63) << 6) | (e4 & 63);
    out[p++] = (n >> 16) & 255;
    if (e3 !== -1 && clean[i + 2] !== '=') out[p++] = (n >> 8) & 255;
    if (e4 !== -1 && clean[i + 3] !== '=') out[p++] = n & 255;
  }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let result = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i];
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const n = (a << 16) | (b << 8) | c;
    result += chars[(n >> 18) & 63];
    result += chars[(n >> 12) & 63];
    result += i + 1 < bytes.length ? chars[(n >> 6) & 63] : '=';
    result += i + 2 < bytes.length ? chars[n & 63] : '=';
  }
  return result;
}

function parseJpegDimensions(bytes: Uint8Array): { width: number; height: number } {
  let i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] !== 0xff) break;
    const marker = bytes[i + 1];
    const segLen = (bytes[i + 2] << 8) | bytes[i + 3];
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      const height = (bytes[i + 5] << 8) | bytes[i + 6];
      const width = (bytes[i + 7] << 8) | bytes[i + 8];
      if (width > 0 && height > 0) return { width, height };
    }
    if (segLen < 2) break;
    i += 2 + segLen;
  }
  return { width: 1200, height: 1600 };
}

function asciiBytes(str: string): Uint8Array {
  const arr = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    arr[i] = str.charCodeAt(i) & 0xff;
  }
  return arr;
}

function concatUint8(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

/**
 * Combines one or more JPEG image URIs into a single valid multi-page A4 PDF file.
 */
export async function buildPdfFromJpegUris(
  imageUris: string[],
  fileName: string
): Promise<string> {
  const pageCount = imageUris.length;
  const pageWidth = 595.28; // A4 width in pt
  const pageHeight = 841.89; // A4 height in pt

  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let cursor = 0;

  const push = (bytes: Uint8Array) => {
    chunks.push(bytes);
    cursor += bytes.length;
  };
  const pushStr = (s: string) => push(asciiBytes(s));

  pushStr('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');

  // Object 1: Catalog
  offsets.push(cursor);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // Object 2: Pages
  const pageObjIds: number[] = [];
  for (let i = 0; i < pageCount; i++) {
    pageObjIds.push(3 + i * 3);
  }
  offsets.push(cursor);
  pushStr(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageCount} >>\nendobj\n`
  );

  for (let i = 0; i < pageCount; i++) {
    const b64 = await FileSystem.readAsStringAsync(imageUris[i], {
      encoding: FileSystem.EncodingType.Base64,
    });
    const imgBytes = base64ToBytes(b64);
    const { width, height } = parseJpegDimensions(imgBytes);

    const scale = Math.min(pageWidth / width, pageHeight / height);
    const drawW = width * scale;
    const drawH = height * scale;
    const drawX = (pageWidth - drawW) / 2;
    const drawY = (pageHeight - drawH) / 2;

    const pageId = 3 + i * 3;
    const contentId = pageId + 1;
    const imageId = pageId + 2;

    // Page object
    offsets.push(cursor);
    pushStr(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth.toFixed(2)} ${pageHeight.toFixed(2)}] /Resources << /XObject << /Im${i} ${imageId} 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );

    // Content stream
    const stream = `q\n${drawW.toFixed(2)} 0 0 ${drawH.toFixed(2)} ${drawX.toFixed(2)} ${drawY.toFixed(2)} cm\n/Im${i} Do\nQ\n`;
    offsets.push(cursor);
    pushStr(
      `${contentId} 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}endstream\nendobj\n`
    );

    // Image XObject
    offsets.push(cursor);
    pushStr(
      `${imageId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${imgBytes.length} >>\nstream\n`
    );
    push(imgBytes);
    pushStr('\nendstream\nendobj\n');
  }

  const xrefOffset = cursor;
  const totalObjs = offsets.length + 1;
  pushStr(`xref\n0 ${totalObjs}\n0000000000 65535 f \n`);
  for (const off of offsets) {
    pushStr(`${String(off).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(
    `trailer\n<< /Size ${totalObjs} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  const pdfBytes = concatUint8(chunks);
  const outDir = `${FileSystem.documentDirectory}scans/`;
  await FileSystem.makeDirectoryAsync(outDir, { intermediates: true });
  const safeName = fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`;
  const outUri = `${outDir}${safeName}`;
  await FileSystem.writeAsStringAsync(outUri, bytesToBase64(pdfBytes), {
    encoding: FileSystem.EncodingType.Base64,
  });
  return outUri;
}
