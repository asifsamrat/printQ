import { decodeBase64 } from './base64';
import { A4_PAGE, DocBlock, DocPage, buildDocx, imageSize } from './docxBuilder';
import type { PdfPageModel } from './pdfViewerHtml';

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** Maps the most common PDF font names onto fonts Word has. */
function wordFont(pdfFont: string): string | undefined {
  const n = pdfFont.toLowerCase();
  if (!n) return undefined;
  if (n.includes('times')) return 'Times New Roman';
  if (n.includes('arial') || n.includes('helvetica') || n.includes('liberationsans')) return 'Arial';
  if (n.includes('calibri') || n.includes('carlito')) return 'Calibri';
  if (n.includes('cambria') || n.includes('caladea')) return 'Cambria';
  if (n.includes('courier') || n.includes('liberationmono')) return 'Courier New';
  if (n.includes('georgia')) return 'Georgia';
  if (n.includes('verdana')) return 'Verdana';
  if (n.includes('tahoma')) return 'Tahoma';
  if (n.includes('garamond')) return 'Garamond';
  if (n.includes('aptos')) return 'Aptos';
  if (n.includes('segoe')) return 'Segoe UI';
  if (n.includes('roboto')) return 'Roboto';
  if (n.includes('liberationserif') || n.includes('dejavuserif')) return 'Times New Roman';
  // "ABCDEF+FontName-BoldItalic" -> "FontName"
  const base = pdfFont.replace(/^[A-Z]{6}\+/, '').split(/[-,]/)[0].replace(/(PS)?MT$/, '');
  return base && /^[A-Za-z ]+$/.test(base) ? base : undefined;
}

/**
 * Builds a DOCX from analysed PDF pages: text pages become editable paragraphs with the original
 * fonts, sizes, bold/italic, alignment, indents and spacing; image-only pages (scans) are embedded
 * as full-page pictures. Every PDF page starts a new Word page.
 */
export function pdfPagesToDocx(pages: PdfPageModel[]): Uint8Array {
  if (!pages.length) throw new Error('This PDF has no pages.');
  const textPages = pages.filter((p) => p.paragraphs.length && p.minX !== undefined);
  const first = pages[0];

  // margins from where the text actually sits on the page
  let margin = { top: 54, right: 54, bottom: 54, left: 54 };
  if (textPages.length) {
    const lefts = textPages.map((p) => p.minX!).sort((a, b) => a - b);
    const rights = textPages.map((p) => p.width - p.maxX!).sort((a, b) => a - b);
    const left = clamp(Math.round(lefts[Math.floor(lefts.length / 2)]), 18, 144);
    // keep a little slack on the right so lines wrap where they did in the PDF
    const right = clamp(Math.round(rights[Math.floor(rights.length / 2)]) - 6, 18, 144);
    margin = { top: 54, right, bottom: 54, left };
  } else {
    margin = { top: 28, right: 28, bottom: 28, left: 28 };
  }
  const page: DocPage = {
    width: first.width || A4_PAGE.width,
    height: first.height || A4_PAGE.height,
    margin,
  };
  const contentW = page.width - margin.left - margin.right;
  const contentH = page.height - margin.top - margin.bottom - 4;

  const blocks: DocBlock[] = [];
  pages.forEach((pg, index) => {
    const breakBefore = index > 0;
    if (pg.image) {
      const bytes = decodeBase64(pg.image.base64);
      const size = imageSize(bytes);
      const pxW = size?.width || pg.image.width;
      const pxH = size?.height || pg.image.height;
      let w = contentW;
      let h = (w * pxH) / pxW;
      if (h > contentH) {
        h = contentH;
        w = (h * pxW) / pxH;
      }
      blocks.push({ kind: 'img', bytes, ext: size?.ext ?? 'jpeg', widthPt: w, heightPt: h, pageBreakBefore: breakBefore });
      return;
    }
    if (!pg.paragraphs.length) {
      blocks.push({ kind: 'p', runs: [], pageBreakBefore: breakBefore });
      return;
    }
    pg.paragraphs.forEach((para, pi) => {
      const indent = Math.max(0, Math.round(para.left - margin.left));
      const firstLine = Math.round(para.firstLeft - para.left);
      const centeredOrRight = para.align === 'center' || para.align === 'right';
      blocks.push({
        kind: 'p',
        runs: para.runs.map((r) => ({
          text: r.text,
          size: r.size,
          bold: r.bold,
          italic: r.italic,
          font: wordFont(r.font),
        })),
        align: para.align,
        indent: centeredOrRight ? 0 : indent,
        firstLine: centeredOrRight || Math.abs(firstLine) < 2 ? 0 : firstLine,
        spaceBefore: pi === 0 ? 0 : para.spaceBefore,
        pageBreakBefore: breakBefore && pi === 0,
      });
    });
  });
  return buildDocx(blocks, page);
}

/** Builds a DOCX with one full-page picture per page (used for scanned documents). */
export function imagesToDocx(images: Uint8Array[]): Uint8Array {
  const margin = { top: 28, right: 28, bottom: 28, left: 28 };
  const page: DocPage = { width: A4_PAGE.width, height: A4_PAGE.height, margin };
  const contentW = page.width - margin.left - margin.right;
  const contentH = page.height - margin.top - margin.bottom - 4;
  const blocks: DocBlock[] = images.map((bytes, i) => {
    const size = imageSize(bytes);
    if (!size) throw new Error('A page image could not be read.');
    let w = contentW;
    let h = (w * size.height) / size.width;
    if (h > contentH) {
      h = contentH;
      w = (h * size.width) / size.height;
    }
    return { kind: 'img', bytes, ext: size.ext, widthPt: w, heightPt: h, pageBreakBefore: i > 0 };
  });
  return buildDocx(blocks, page);
}
