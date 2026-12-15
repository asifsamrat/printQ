import { strToU8, zipSync } from 'fflate';

/**
 * Writes real Word documents (DOCX): styled runs, paragraph layout, tabs, page breaks and embedded
 * images, with proper styles.xml / relationships so Word, Google Docs and LibreOffice open them cleanly.
 */

export interface DocRun {
  text: string;
  size?: number; // pt
  bold?: boolean;
  italic?: boolean;
  font?: string;
}

export interface DocParagraph {
  kind: 'p';
  runs: DocRun[];
  align?: 'left' | 'center' | 'right' | 'justify';
  indent?: number; // pt, left indent
  firstLine?: number; // pt, relative to indent (negative = hanging)
  spaceBefore?: number; // pt
  spaceAfter?: number; // pt
  pageBreakBefore?: boolean;
}

export interface DocImage {
  kind: 'img';
  bytes: Uint8Array;
  ext: 'jpeg' | 'png';
  widthPt: number;
  heightPt: number;
  pageBreakBefore?: boolean;
}

export type DocBlock = DocParagraph | DocImage;

export interface DocPage {
  width: number; // pt
  height: number;
  margin: { top: number; right: number; bottom: number; left: number };
}

export const A4_PAGE: DocPage = {
  width: 595.3,
  height: 841.9,
  margin: { top: 72, right: 72, bottom: 72, left: 72 },
};

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function escapeXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const twips = (pt: number) => Math.round(pt * 20);
const emu = (pt: number) => Math.round(pt * 12700);

function runXml(r: DocRun): string {
  const props: string[] = [];
  if (r.font) {
    const f = escapeXml(r.font);
    props.push(`<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}"/>`);
  }
  if (r.bold) props.push('<w:b/><w:bCs/>');
  if (r.italic) props.push('<w:i/><w:iCs/>');
  if (r.size) {
    const hp = Math.max(2, Math.round(r.size * 2));
    props.push(`<w:sz w:val="${hp}"/><w:szCs w:val="${hp}"/>`);
  }
  const rPr = props.length ? `<w:rPr>${props.join('')}</w:rPr>` : '';
  // tabs and line breaks inside a run become real Word tab / break elements
  const parts = r.text.split(/(\t|\n)/);
  const content = parts
    .map((part) => {
      if (part === '\t') return '<w:tab/>';
      if (part === '\n') return '<w:br/>';
      return part ? `<w:t xml:space="preserve">${escapeXml(part)}</w:t>` : '';
    })
    .join('');
  return content ? `<w:r>${rPr}${content}</w:r>` : '';
}

function paragraphXml(p: DocParagraph): string {
  const pPr: string[] = [];
  if (p.pageBreakBefore) pPr.push('<w:pageBreakBefore/>');
  const before = p.spaceBefore ? ` w:before="${twips(p.spaceBefore)}"` : '';
  const after = ` w:after="${twips(p.spaceAfter ?? 0)}"`;
  pPr.push(`<w:spacing${before}${after}/>`);
  if (p.indent || p.firstLine) {
    const left = p.indent ? ` w:left="${twips(Math.max(0, p.indent))}"` : '';
    const first =
      p.firstLine && p.firstLine > 0
        ? ` w:firstLine="${twips(p.firstLine)}"`
        : p.firstLine && p.firstLine < 0
          ? ` w:hanging="${twips(-p.firstLine)}"`
          : '';
    pPr.push(`<w:ind${left}${first}/>`);
  }
  if (p.align && p.align !== 'left') pPr.push(`<w:jc w:val="${p.align === 'justify' ? 'both' : p.align}"/>`);
  return `<w:p><w:pPr>${pPr.join('')}</w:pPr>${p.runs.map(runXml).join('')}</w:p>`;
}

function imageXml(img: DocImage, rId: string, id: number): string {
  const cx = emu(img.widthPt);
  const cy = emu(img.heightPt);
  return (
    `<w:p><w:pPr>${img.pageBreakBefore ? '<w:pageBreakBefore/>' : ''}<w:spacing w:after="0"/><w:jc w:val="center"/></w:pPr>` +
    '<w:r><w:drawing>' +
    `<wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/>` +
    `<wp:docPr id="${id}" name="Picture ${id}"/>` +
    '<wp:cNvGraphicFramePr><a:graphicFrameLocks xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" noChangeAspect="1"/></wp:cNvGraphicFramePr>' +
    '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
    '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    '<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    `<pic:nvPicPr><pic:cNvPr id="${id}" name="image${id}.${img.ext}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>` +
    '</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
  );
}

export function buildDocx(blocks: DocBlock[], page: DocPage = A4_PAGE): Uint8Array {
  const rels: string[] = [
    `<Relationship Id="rIdStyles" Type="${R_NS}/styles" Target="styles.xml"/>`,
    `<Relationship Id="rIdSettings" Type="${R_NS}/settings" Target="settings.xml"/>`,
  ];
  const media: Record<string, Uint8Array> = {};
  let imgId = 0;
  const body = blocks
    .map((b) => {
      if (b.kind === 'p') return paragraphXml(b);
      imgId++;
      const rId = `rIdImg${imgId}`;
      const target = `media/image${imgId}.${b.ext}`;
      media[`word/${target}`] = b.bytes;
      rels.push(`<Relationship Id="${rId}" Type="${R_NS}/image" Target="${target}"/>`);
      return imageXml(b, rId, imgId);
    })
    .join('');

  const m = page.margin;
  const documentXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<w:document xmlns:w="${W_NS}" xmlns:r="${R_NS}" ` +
    'xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" ' +
    'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" ' +
    'xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    `<w:body>${body || '<w:p/>'}` +
    `<w:sectPr><w:pgSz w:w="${twips(page.width)}" w:h="${twips(page.height)}"/>` +
    `<w:pgMar w:top="${twips(m.top)}" w:right="${twips(m.right)}" w:bottom="${twips(m.bottom)}" w:left="${twips(m.left)}" w:header="708" w:footer="708" w:gutter="0"/>` +
    '</w:sectPr></w:body></w:document>';

  const stylesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<w:styles xmlns:w="${W_NS}">` +
    '<w:docDefaults><w:rPrDefault><w:rPr>' +
    '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/>' +
    '<w:sz w:val="22"/><w:szCs w:val="22"/><w:lang w:val="en-US"/>' +
    '</w:rPr></w:rPrDefault>' +
    '<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="259" w:lineRule="auto"/></w:pPr></w:pPrDefault>' +
    '</w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
    '</w:styles>';

  const settingsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<w:settings xmlns:w="${W_NS}"><w:defaultTabStop w:val="720"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`;

  return zipSync({
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Default Extension="jpeg" ContentType="image/jpeg"/>' +
        '<Default Extension="png" ContentType="image/png"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
        '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
        '<Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/>' +
        '</Types>'
    ),
    '_rels/.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        `<Relationship Id="rId1" Type="${R_NS}/officeDocument" Target="word/document.xml"/>` +
        '</Relationships>'
    ),
    'word/document.xml': strToU8(documentXml),
    'word/styles.xml': strToU8(stylesXml),
    'word/settings.xml': strToU8(settingsXml),
    'word/_rels/document.xml.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels.join('')}</Relationships>`
    ),
    ...media,
  });
}

/** Plain text (one paragraph per line) as a DOCX. */
export function textToDocx(text: string): Uint8Array {
  const blocks: DocBlock[] = text.split(/\r?\n/).map((line) => ({ kind: 'p', runs: [{ text: line }], spaceAfter: 6 }));
  return buildDocx(blocks);
}

/** Reads the pixel size of a JPEG or PNG from its header. */
export function imageSize(bytes: Uint8Array): { width: number; height: number; ext: 'jpeg' | 'png' } | null {
  if (bytes[0] === 0x89 && bytes[1] === 0x50) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return { width: dv.getUint32(16), height: dv.getUint32(20), ext: 'png' };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2;
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = bytes[i + 1];
      const len = (bytes[i + 2] << 8) | bytes[i + 3];
      // SOF0..SOF15 except DHT(C4), JPG(C8), DAC(CC)
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: (bytes[i + 5] << 8) | bytes[i + 6], width: (bytes[i + 7] << 8) | bytes[i + 8], ext: 'jpeg' };
      }
      i += 2 + len;
    }
  }
  return null;
}
