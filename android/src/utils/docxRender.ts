import { strFromU8, unzipSync } from 'fflate';
import { encodeBase64 } from './base64';

/**
 * DOCX -> HTML renderer that keeps the document's look: styles (with inheritance), theme fonts,
 * bold/italic/underline/strike, sizes, colours, highlights, alignment, spacing, indents, numbered and
 * bulleted lists, tables (column widths, borders, merged cells, shading), images, text boxes,
 * hyperlinks, page breaks, and the page size + margins of the document.
 *
 * The same HTML drives the on-screen preview (paginated into page sheets) and Word -> PDF printing.
 */

// ------------------------------------------------------------------ minimal XML parser

export interface XNode {
  n: string;
  a: Record<string, string>;
  c: XNode[];
  t?: string;
}

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

function decodeEntities(s: string): string {
  if (s.indexOf('&') < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e] ?? m;
  });
}

function parseAttrs(src: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!src) return out;
  const re = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) out[m[1]] = decodeEntities(m[2] ?? m[3] ?? '');
  return out;
}

/** Parses well-formed XML (as found in Office files) into a light tree. */
export function parseXml(xml: string): XNode {
  const root: XNode = { n: '#root', a: {}, c: [] };
  const stack: XNode[] = [root];
  const re =
    /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<(\/?)([^\s/>]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) {
      top.c.push({ n: '#text', a: {}, c: [], t: m[1] });
      continue;
    }
    if (m[6] !== undefined) {
      // whitespace between elements only matters inside text elements
      if (top.n.endsWith(':t') || m[6].trim()) top.c.push({ n: '#text', a: {}, c: [], t: decodeEntities(m[6]) });
      continue;
    }
    if (!m[3]) continue; // comment / processing instruction
    if (m[2] === '/') {
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].n === m[3]) {
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const node: XNode = { n: m[3], a: parseAttrs(m[4]), c: [] };
    top.c.push(node);
    if (!m[5]) stack.push(node);
  }
  return root;
}

const kid = (n: XNode | undefined, name: string) => n?.c.find((c) => c.n === name);
const kids = (n: XNode | undefined, name: string) => (n ? n.c.filter((c) => c.n === name) : []);
const val = (n: XNode | undefined) => n?.a['w:val'];
const textOf = (n: XNode): string => (n.t !== undefined ? n.t : n.c.map(textOf).join(''));

function findDeep(n: XNode, name: string): XNode | undefined {
  for (const c of n.c) {
    if (c.n === name) return c;
    const f = findDeep(c, name);
    if (f) return f;
  }
  return undefined;
}

function onOff(n: XNode | undefined): boolean | undefined {
  if (!n) return undefined;
  const v = n.a['w:val'];
  return !(v === '0' || v === 'false' || v === 'off' || v === 'none');
}

const num = (v: string | undefined) => (v === undefined || v === '' ? undefined : Number(v));
const twipsToPt = (v: string | undefined) => {
  const n = num(v);
  return n === undefined || !Number.isFinite(n) ? undefined : n / 20;
};

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ------------------------------------------------------------------ properties

interface RunProps {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  size?: number; // pt
  color?: string;
  highlight?: string;
  shading?: string;
  font?: string;
  vert?: 'super' | 'sub';
  caps?: boolean;
  smallCaps?: boolean;
  hidden?: boolean;
}

interface ParaProps {
  align?: string;
  before?: number;
  after?: number;
  line?: number;
  lineRule?: string;
  left?: number;
  right?: number;
  firstLine?: number;
  numId?: string;
  ilvl?: number;
  shading?: string;
  pageBreakBefore?: boolean;
  contextual?: boolean;
  borderBottom?: string;
  borderTop?: string;
}

function assign<T extends object>(target: T, src: Partial<T> | undefined): T {
  if (!src) return target;
  for (const k of Object.keys(src) as (keyof T)[]) {
    if (src[k] !== undefined) target[k] = src[k] as T[keyof T];
  }
  return target;
}

const HIGHLIGHTS: Record<string, string> = {
  yellow: '#FFFF00', green: '#00FF00', cyan: '#00FFFF', magenta: '#FF00FF', blue: '#0000FF', red: '#FF0000',
  darkBlue: '#000080', darkCyan: '#008080', darkGreen: '#008000', darkMagenta: '#800080', darkRed: '#800000',
  darkYellow: '#808000', darkGray: '#808080', lightGray: '#C0C0C0', black: '#000000', white: '#FFFFFF',
};

function colorVal(v: string | undefined): string | undefined {
  if (!v || v === 'auto' || !/^[0-9a-fA-F]{6}$/.test(v)) return undefined;
  return `#${v}`;
}

function borderCss(n: XNode | undefined): string | undefined {
  if (!n) return undefined;
  const v = n.a['w:val'];
  if (!v || v === 'none' || v === 'nil') return 'none';
  const w = Math.max(0.5, (num(n.a['w:sz']) ?? 4) / 8);
  const style = v === 'double' ? 'double' : v === 'dotted' ? 'dotted' : v.startsWith('dash') ? 'dashed' : 'solid';
  return `${w}pt ${style} ${colorVal(n.a['w:color']) ?? '#000'}`;
}

interface Theme {
  major?: string;
  minor?: string;
}

function parseRPr(n: XNode | undefined, theme: Theme): RunProps {
  const p: RunProps = {};
  if (!n) return p;
  p.bold = onOff(kid(n, 'w:b'));
  p.italic = onOff(kid(n, 'w:i'));
  const u = kid(n, 'w:u');
  if (u) p.underline = val(u) !== 'none';
  const strike = onOff(kid(n, 'w:strike')) ?? onOff(kid(n, 'w:dstrike'));
  if (strike !== undefined) p.strike = strike;
  const sz = num(val(kid(n, 'w:sz')));
  if (sz) p.size = sz / 2;
  p.color = colorVal(val(kid(n, 'w:color')));
  const hl = val(kid(n, 'w:highlight'));
  if (hl && hl !== 'none') p.highlight = HIGHLIGHTS[hl];
  const shd = kid(n, 'w:shd');
  if (shd) p.shading = colorVal(shd.a['w:fill']);
  const fonts = kid(n, 'w:rFonts');
  if (fonts) {
    const themeRef = fonts.a['w:asciiTheme'] || fonts.a['w:hAnsiTheme'];
    p.font =
      fonts.a['w:ascii'] ||
      fonts.a['w:hAnsi'] ||
      (themeRef ? (themeRef.startsWith('major') ? theme.major : theme.minor) : undefined) ||
      fonts.a['w:cs'];
  }
  const va = val(kid(n, 'w:vertAlign'));
  if (va === 'superscript') p.vert = 'super';
  else if (va === 'subscript') p.vert = 'sub';
  p.caps = onOff(kid(n, 'w:caps'));
  p.smallCaps = onOff(kid(n, 'w:smallCaps'));
  p.hidden = onOff(kid(n, 'w:vanish'));
  return p;
}

function parsePPr(n: XNode | undefined): ParaProps {
  const p: ParaProps = {};
  if (!n) return p;
  const jc = val(kid(n, 'w:jc'));
  if (jc) {
    p.align =
      jc === 'center' ? 'center' : jc === 'right' || jc === 'end' ? 'right' : jc === 'both' || jc === 'distribute' ? 'justify' : 'left';
  }
  const sp = kid(n, 'w:spacing');
  if (sp) {
    p.before = sp.a['w:beforeAutospacing'] === '1' ? 14 : twipsToPt(sp.a['w:before']);
    p.after = sp.a['w:afterAutospacing'] === '1' ? 14 : twipsToPt(sp.a['w:after']);
    p.line = num(sp.a['w:line']);
    p.lineRule = sp.a['w:lineRule'] || (p.line !== undefined ? 'auto' : undefined);
  }
  const ind = kid(n, 'w:ind');
  if (ind) {
    p.left = twipsToPt(ind.a['w:left'] ?? ind.a['w:start']);
    p.right = twipsToPt(ind.a['w:right'] ?? ind.a['w:end']);
    const hanging = twipsToPt(ind.a['w:hanging']);
    const first = twipsToPt(ind.a['w:firstLine']);
    p.firstLine = hanging !== undefined ? -hanging : first;
  }
  const numPr = kid(n, 'w:numPr');
  if (numPr) {
    p.numId = val(kid(numPr, 'w:numId'));
    p.ilvl = num(val(kid(numPr, 'w:ilvl'))) ?? 0;
  }
  const shd = kid(n, 'w:shd');
  if (shd) p.shading = colorVal(shd.a['w:fill']);
  p.pageBreakBefore = onOff(kid(n, 'w:pageBreakBefore'));
  p.contextual = onOff(kid(n, 'w:contextualSpacing'));
  const bdr = kid(n, 'w:pBdr');
  if (bdr) {
    p.borderBottom = borderCss(kid(bdr, 'w:bottom'));
    p.borderTop = borderCss(kid(bdr, 'w:top'));
  }
  return p;
}

// ------------------------------------------------------------------ document context

interface StyleDef {
  type: string;
  basedOn?: string;
  p: ParaProps;
  r: RunProps;
  tblPr?: XNode;
}

interface LevelDef {
  fmt: string;
  text: string;
  start: number;
  p: ParaProps;
  r: RunProps;
}

export interface PageSetup {
  width: number; // pt
  height: number;
  top: number;
  right: number;
  bottom: number;
  left: number;
}

interface Ctx {
  styles: Map<string, StyleDef>;
  resolved: Map<string, { p: ParaProps; r: RunProps }>;
  defaultPara?: string;
  defaults: { p: ParaProps; r: RunProps };
  theme: Theme;
  rels: Map<string, { target: string; external: boolean }>;
  files: Record<string, Uint8Array>;
  imageCache: Map<string, string | null>;
  nums: Map<string, { abs: string; starts: Map<number, number> }>;
  abstracts: Map<string, LevelDef[]>;
  counters: Map<string, (number | undefined)[]>;
  tableStyleP: ParaProps[];
}

function resolveStyle(ctx: Ctx, id: string | undefined, depth = 0): { p: ParaProps; r: RunProps } {
  if (!id || depth > 12) return { p: {}, r: {} };
  const cached = ctx.resolved.get(id);
  if (cached) return cached;
  const def = ctx.styles.get(id);
  if (!def) return { p: {}, r: {} };
  const base = resolveStyle(ctx, def.basedOn, depth + 1);
  const out = { p: assign({ ...base.p }, def.p), r: assign({ ...base.r }, def.r) };
  ctx.resolved.set(id, out);
  return out;
}

function mimeFor(path: string): string | null {
  const ext = path.split('.').pop()?.toLowerCase();
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'bmp') return 'image/bmp';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'svg') return 'image/svg+xml';
  return null; // emf/wmf/tiff cannot be shown by a browser
}

function imageData(ctx: Ctx, rId: string | undefined): string | null {
  if (!rId) return null;
  if (ctx.imageCache.has(rId)) return ctx.imageCache.get(rId)!;
  const rel = ctx.rels.get(rId);
  let out: string | null = null;
  if (rel && !rel.external) {
    const path = rel.target.startsWith('/') ? rel.target.slice(1) : `word/${rel.target.replace(/^\.\//, '')}`;
    const bytes = ctx.files[path];
    const mime = mimeFor(path);
    if (bytes && mime) out = `data:${mime};base64,${encodeBase64(bytes)}`;
  }
  ctx.imageCache.set(rId, out);
  return out;
}

// ------------------------------------------------------------------ numbering

function toRoman(n: number): string {
  const map: [number, string][] = [
    [1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'],
    [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i'],
  ];
  let out = '';
  for (const [v, s] of map) while (n >= v) { out += s; n -= v; }
  return out;
}

function toLetters(n: number): string {
  let s = '';
  while (n > 0) {
    n--;
    s = String.fromCharCode(97 + (n % 26)) + s;
    n = Math.floor(n / 26);
  }
  return s;
}

function formatNumber(n: number, fmt: string): string {
  switch (fmt) {
    case 'lowerLetter': return toLetters(n);
    case 'upperLetter': return toLetters(n).toUpperCase();
    case 'lowerRoman': return toRoman(n);
    case 'upperRoman': return toRoman(n).toUpperCase();
    case 'decimalZero': return n < 10 ? `0${n}` : String(n);
    default: return String(n);
  }
}

function bulletChar(text: string): string {
  const c = text.charCodeAt(0);
  if (!text || c === 0xf0b7 || c === 0xb7) return '•';
  if (text === 'o') return '◦';
  if (c === 0xf0a7 || text === '§') return '▪';
  if (c === 0xf0d8 || c === 0xf0e0) return '➢';
  if (c === 0xf0fc) return '✓';
  if (c >= 0xf000) return '•';
  return text;
}

function listMarker(ctx: Ctx, numId: string, ilvl: number): { text: string; level?: LevelDef } {
  const inst = ctx.nums.get(numId);
  const levels = inst ? ctx.abstracts.get(inst.abs) : undefined;
  const level = levels?.[ilvl];
  if (!inst || !levels || !level) return { text: '' };
  const counters = ctx.counters.get(numId) ?? [];
  const startOf = (l: number) => inst.starts.get(l) ?? levels[l]?.start ?? 1;
  counters[ilvl] = (counters[ilvl] ?? startOf(ilvl) - 1) + 1;
  for (let l = ilvl + 1; l < counters.length; l++) counters[l] = undefined;
  ctx.counters.set(numId, counters);
  if (level.fmt === 'none') return { text: '', level };
  if (level.fmt === 'bullet') return { text: bulletChar(level.text), level };
  const text = level.text.replace(/%(\d)/g, (_, d: string) => {
    const l = Number(d) - 1;
    return formatNumber(counters[l] ?? startOf(l), levels[l]?.fmt ?? 'decimal');
  });
  return { text, level };
}

// ------------------------------------------------------------------ rendering

const FONT_FALLBACK = (name?: string): string => {
  if (!name) return 'Calibri, Carlito, Arial, sans-serif';
  const n = name.toLowerCase();
  let generic = 'sans-serif';
  if (/times|cambria|georgia|garamond|serif|book|palatino|minion/.test(n) && !/sans/.test(n)) generic = 'serif';
  if (/courier|consolas|mono|menlo/.test(n)) generic = 'monospace';
  const alias = n.includes('calibri') ? ', Carlito' : n.includes('cambria') ? ', Caladea' : '';
  return `'${name.replace(/'/g, '')}'${alias}, ${generic}`;
};

function runCss(r: RunProps): string {
  const s: string[] = [];
  if (r.bold) s.push('font-weight:bold');
  if (r.italic) s.push('font-style:italic');
  const deco = [r.underline ? 'underline' : '', r.strike ? 'line-through' : ''].filter(Boolean).join(' ');
  if (deco) s.push(`text-decoration:${deco}`);
  if (r.size) s.push(`font-size:${r.vert ? r.size * 0.65 : r.size}pt`);
  else if (r.vert) s.push('font-size:0.65em');
  if (r.vert) s.push(`vertical-align:${r.vert}`);
  if (r.color) s.push(`color:${r.color}`);
  const bg = r.highlight || r.shading;
  if (bg) s.push(`background:${bg}`);
  if (r.font) s.push(`font-family:${FONT_FALLBACK(r.font)}`);
  if (r.caps) s.push('text-transform:uppercase');
  if (r.smallCaps) s.push('font-variant:small-caps');
  return s.join(';');
}

const PAGE_BREAK = '\u0000PB\u0000';

interface ParaOut {
  styleId?: string;
  contextual?: boolean;
  before: number;
  after: number;
  css: string;
  inner: string;
  breakBefore: boolean;
}

/** Inline content of runs; page breaks inside a paragraph come back as PAGE_BREAK tokens. */
function renderInline(nodes: XNode[], ctx: Ctx, baseRun: RunProps): string {
  let html = '';
  for (const node of nodes) {
    switch (node.n) {
      case 'w:r': {
        const rPr = kid(node, 'w:rPr');
        const charStyle = resolveStyle(ctx, val(kid(rPr, 'w:rStyle')));
        const r = assign(assign({ ...baseRun }, charStyle.r), parseRPr(rPr, ctx.theme));
        if (r.hidden) break;
        let inner = '';
        for (const c of node.c) {
          switch (c.n) {
            case 'w:t': inner += escapeHtml(textOf(c)); break;
            case 'w:tab': inner += '<span class="tab"></span>'; break;
            case 'w:br':
              if (c.a['w:type'] === 'page') inner += PAGE_BREAK;
              else inner += '<br/>';
              break;
            case 'w:cr': inner += '<br/>'; break;
            case 'w:noBreakHyphen': inner += '&#8209;'; break;
            case 'w:softHyphen': inner += '&shy;'; break;
            case 'w:sym': {
              const code = parseInt(c.a['w:char'] || '', 16);
              if (Number.isFinite(code)) inner += escapeHtml(bulletChar(String.fromCharCode(code)));
              break;
            }
            case 'w:drawing': inner += renderDrawing(c, ctx); break;
            case 'w:pict':
            case 'w:object': inner += renderVml(c, ctx); break;
            default: break;
          }
        }
        if (!inner) break;
        const css = runCss(r);
        html += css ? `<span style="${css}">${inner}</span>` : inner;
        break;
      }
      case 'w:hyperlink': {
        const rel = node.a['r:id'] ? ctx.rels.get(node.a['r:id']) : undefined;
        const inner = renderInline(node.c, ctx, baseRun);
        html += rel?.external ? `<a href="${escapeHtml(rel.target)}">${inner}</a>` : inner;
        break;
      }
      case 'w:ins':
      case 'w:smartTag':
      case 'w:fldSimple':
      case 'w:customXml':
      case 'w:dir':
      case 'w:bdo':
        html += renderInline(node.c, ctx, baseRun);
        break;
      case 'w:sdt':
        html += renderInline(kid(node, 'w:sdtContent')?.c ?? [], ctx, baseRun);
        break;
      case 'm:oMath':
      case 'm:oMathPara':
        html += `<i>${escapeHtml(textOf(node))}</i>`;
        break;
      default:
        break;
    }
  }
  return html;
}

function renderDrawing(node: XNode, ctx: Ctx): string {
  const extent = findDeep(node, 'wp:extent');
  const wPt = extent ? Number(extent.a.cx) / 12700 : undefined;
  const hPt = extent ? Number(extent.a.cy) / 12700 : undefined;
  const size = wPt && hPt ? `width:${wPt.toFixed(1)}pt;height:${hPt.toFixed(1)}pt;` : '';
  const anchor = kid(node, 'wp:anchor');
  let place = '';
  if (anchor) {
    const alignNode = findDeep(kid(anchor, 'wp:positionH') ?? anchor, 'wp:align');
    const align = alignNode ? textOf(alignNode) : '';
    const behind = anchor.a.behindDoc === '1';
    if (align === 'right') place = 'float:right;margin:0 0 6pt 9pt;';
    else if (align === 'left') place = 'float:left;margin:0 9pt 6pt 0;';
    else if (!behind) place = 'display:block;margin:6pt auto;';
  }
  const txbx = findDeep(node, 'w:txbxContent');
  if (txbx) {
    return `<div class="textbox" style="${size.replace(/height:[^;]+;/, '')}${place}">${renderBlocks(txbx.c, ctx).replace(new RegExp(PAGE_BREAK, 'g'), '')}</div>`;
  }
  const blip = findDeep(node, 'a:blip');
  const src = imageData(ctx, blip?.a['r:embed']);
  if (!src) return size ? `<span class="img-missing" style="display:inline-block;${size}${place}"></span>` : '';
  return `<img src="${src}" style="${size}${place}max-width:100%;object-fit:contain" />`;
}

function renderVml(node: XNode, ctx: Ctx): string {
  const imgData = findDeep(node, 'v:imagedata');
  const src = imageData(ctx, imgData?.a['r:id']);
  if (!src) return '';
  const shape = findDeep(node, 'v:shape');
  const style = shape?.a.style ?? '';
  const w = /width:([\d.]+)pt/.exec(style)?.[1];
  const h = /height:([\d.]+)pt/.exec(style)?.[1];
  return `<img src="${src}" style="${w ? `width:${w}pt;` : ''}${h ? `height:${h}pt;` : ''}max-width:100%" />`;
}

function renderParagraph(p: XNode, ctx: Ctx): ParaOut[] {
  const pPrNode = kid(p, 'w:pPr');
  const direct = parsePPr(pPrNode);
  const styleId = val(kid(pPrNode, 'w:pStyle')) ?? ctx.defaultPara;
  const style = resolveStyle(ctx, styleId);
  const props: ParaProps = assign({ ...ctx.defaults.p }, ctx.tableStyleP[ctx.tableStyleP.length - 1]);
  assign(props, style.p);
  // numbering can come from the style or the paragraph itself
  const numId = direct.numId ?? style.p.numId;
  const ilvl = direct.ilvl ?? style.p.ilvl ?? 0;
  let marker = '';
  let markerRun: RunProps | undefined;
  if (numId && numId !== '0') {
    const m = listMarker(ctx, numId, ilvl);
    if (m.level) {
      assign(props, m.level.p);
      markerRun = m.level.r;
    }
    marker = m.text;
  }
  assign(props, direct);

  const baseRun = assign(assign({ ...ctx.defaults.r }, style.r), {});
  let inner = renderInline(p.c, ctx, baseRun);
  if (marker) {
    const mRun = assign({ ...baseRun }, markerRun);
    const hang = props.firstLine !== undefined && props.firstLine < 0 ? -props.firstLine : 18;
    inner = `<span class="num" style="min-width:${hang}pt;${runCss(mRun)}">${escapeHtml(marker)}</span>${inner}`;
  }

  const css: string[] = [];
  if (props.align && props.align !== 'left') css.push(`text-align:${props.align}`);
  if (props.left) css.push(`margin-left:${props.left}pt`);
  if (props.right) css.push(`margin-right:${props.right}pt`);
  if (props.firstLine) css.push(`text-indent:${props.firstLine}pt`);
  if (props.line !== undefined) {
    if (props.lineRule === 'exact') css.push(`line-height:${props.line / 20}pt`);
    else if (props.lineRule === 'atLeast') css.push(`line-height:max(${props.line / 20}pt, 1.15em)`);
    else css.push(`line-height:${((props.line / 240) * 1.15).toFixed(3)}`);
  }
  if (props.shading) css.push(`background:${props.shading}`);
  if (props.borderBottom && props.borderBottom !== 'none') css.push(`border-bottom:${props.borderBottom};padding-bottom:1pt`);
  if (props.borderTop && props.borderTop !== 'none') css.push(`border-top:${props.borderTop};padding-top:1pt`);
  // paragraph default font size shows on empty lines too
  const pr = baseRun;
  if (pr.size) css.push(`font-size:${pr.size}pt`);
  if (pr.font) css.push(`font-family:${FONT_FALLBACK(pr.font)}`);

  const segments = inner.split(PAGE_BREAK);
  return segments.map((seg, i) => ({
    styleId,
    contextual: props.contextual,
    before: i === 0 ? props.before ?? 0 : 0,
    after: i === segments.length - 1 ? props.after ?? 0 : 0,
    css: css.join(';'),
    inner: seg,
    breakBefore: i > 0 || Boolean(props.pageBreakBefore),
  }));
}

function renderTable(tbl: XNode, ctx: Ctx): string {
  const tblPrDirect = kid(tbl, 'w:tblPr');
  const styleId = val(kid(tblPrDirect, 'w:tblStyle'));
  // table style chain: collect tblPr + paragraph props
  const chain: StyleDef[] = [];
  let sid = styleId;
  for (let d = 0; sid && d < 10; d++) {
    const def = ctx.styles.get(sid);
    if (!def) break;
    chain.unshift(def);
    sid = def.basedOn;
  }
  const pick = (name: string): XNode | undefined => {
    let found = kid(tblPrDirect, name);
    if (found) return found;
    for (let i = chain.length - 1; i >= 0; i--) {
      found = kid(chain[i].tblPr, name);
      if (found) return found;
    }
    return undefined;
  };
  const tableP: ParaProps = {};
  for (const def of chain) assign(tableP, def.p);

  const borders = pick('w:tblBorders');
  const b = (side: string) => borderCss(kid(borders, `w:${side}`)) ?? 'none';
  const outer = { top: b('top'), bottom: b('bottom'), left: kid(borders, 'w:left') ? b('left') : b('start'), right: kid(borders, 'w:right') ? b('right') : b('end') };
  const insideH = b('insideH');
  const insideV = b('insideV');
  const cellMar = pick('w:tblCellMar');
  const padL = twipsToPt(kid(cellMar, 'w:left')?.a['w:w'] ?? kid(cellMar, 'w:start')?.a['w:w']) ?? 5.4;
  const padR = twipsToPt(kid(cellMar, 'w:right')?.a['w:w'] ?? kid(cellMar, 'w:end')?.a['w:w']) ?? 5.4;
  const jc = val(pick('w:jc'));

  const cols = kids(kid(tbl, 'w:tblGrid'), 'w:gridCol').map((g) => twipsToPt(g.a['w:w']) ?? 0);
  const totalW = cols.reduce((s, v) => s + v, 0);

  // grid placement for merged cells
  const rows = kids(tbl, 'w:tr');
  type Cell = { node: XNode; col: number; span: number; vmerge?: string; rowspan: number };
  const grid: Cell[][] = rows.map((tr) => {
    let col = num(val(kid(kid(tr, 'w:trPr'), 'w:gridBefore'))) ?? 0;
    const cells: Cell[] = [];
    const tcs = tr.c.flatMap((c) => (c.n === 'w:tc' ? [c] : c.n === 'w:sdt' ? kids(kid(c, 'w:sdtContent'), 'w:tc') : []));
    for (const tc of tcs) {
      const tcPr = kid(tc, 'w:tcPr');
      const span = num(val(kid(tcPr, 'w:gridSpan'))) ?? 1;
      const vm = kid(tcPr, 'w:vMerge');
      cells.push({ node: tc, col, span, vmerge: vm ? val(vm) ?? 'continue' : undefined, rowspan: 1 });
      col += span;
    }
    return cells;
  });
  for (let r = 0; r < grid.length; r++) {
    for (const cell of grid[r]) {
      if (cell.vmerge !== 'restart') continue;
      for (let r2 = r + 1; r2 < grid.length; r2++) {
        const below = grid[r2].find((c) => c.col === cell.col);
        if (below && below.vmerge === 'continue') cell.rowspan++;
        else break;
      }
    }
  }

  ctx.tableStyleP.push(tableP);
  let html = `<table style="border-collapse:collapse;${totalW ? `width:${totalW}pt;table-layout:fixed;` : 'width:100%;'}${jc === 'center' ? 'margin-left:auto;margin-right:auto;' : ''}">`;
  if (cols.length) html += `<colgroup>${cols.map((w) => `<col style="width:${w}pt"/>`).join('')}</colgroup>`;
  const lastRow = rows.length - 1;
  rows.forEach((tr, r) => {
    const trH = kid(kid(tr, 'w:trPr'), 'w:trHeight');
    const hPt = twipsToPt(trH?.a['w:val']);
    html += `<tr${hPt ? ` style="height:${hPt}pt"` : ''}>`;
    for (const cell of grid[r]) {
      if (cell.vmerge === 'continue') continue;
      const tcPr = kid(cell.node, 'w:tcPr');
      const tcB = kid(tcPr, 'w:tcBorders');
      const side = (name: string, dflt: string) => borderCss(kid(tcB, `w:${name}`)) ?? dflt;
      const isLastRow = r + cell.rowspan - 1 >= lastRow;
      const isLastCol = cell.col + cell.span >= (cols.length || cell.col + cell.span);
      const css = [
        `border-top:${side('top', r === 0 ? outer.top : insideH)}`,
        `border-bottom:${side('bottom', isLastRow ? outer.bottom : insideH)}`,
        `border-left:${side('left', cell.col === 0 ? outer.left : insideV)}`,
        `border-right:${side('right', isLastCol ? outer.right : insideV)}`,
        `padding:0 ${padR}pt 0 ${padL}pt`,
        `vertical-align:${val(kid(tcPr, 'w:vAlign')) === 'center' ? 'middle' : val(kid(tcPr, 'w:vAlign')) === 'bottom' ? 'bottom' : 'top'}`,
      ];
      const fill = colorVal(kid(tcPr, 'w:shd')?.a['w:fill']);
      if (fill) css.push(`background:${fill}`);
      const span = cell.span > 1 ? ` colspan="${cell.span}"` : '';
      const rowspan = cell.rowspan > 1 ? ` rowspan="${cell.rowspan}"` : '';
      const content = renderBlocks(cell.node.c, ctx).split(PAGE_BREAK).join('');
      html += `<td${span}${rowspan} style="${css.join(';')}">${content || '&nbsp;'}</td>`;
    }
    html += '</tr>';
  });
  html += '</table>';
  ctx.tableStyleP.pop();
  return html;
}

/** Renders block content (paragraphs + tables); explicit page breaks are kept as PAGE_BREAK tokens. */
function renderBlocks(nodes: XNode[], ctx: Ctx): string {
  type Block = { kind: 'p'; p: ParaOut } | { kind: 'html'; html: string };
  const blocks: Block[] = [];
  const walk = (list: XNode[]) => {
    for (const n of list) {
      if (n.n === 'w:p') renderParagraph(n, ctx).forEach((p) => blocks.push({ kind: 'p', p }));
      else if (n.n === 'w:tbl') blocks.push({ kind: 'html', html: renderTable(n, ctx) });
      else if (n.n === 'w:sdt') walk(kid(n, 'w:sdtContent')?.c ?? []);
      else if (n.n === 'w:customXml' || n.n === 'w:ins') walk(n.c);
    }
  };
  walk(nodes);

  let html = '';
  blocks.forEach((b, i) => {
    if (b.kind === 'html') {
      html += b.html;
      return;
    }
    const p = b.p;
    let before = p.before;
    let after = p.after;
    // contextual spacing: no space between paragraphs of the same style (lists, etc.)
    const prev = blocks[i - 1];
    const next = blocks[i + 1];
    if (p.contextual && prev?.kind === 'p' && prev.p.styleId === p.styleId) before = 0;
    if (p.contextual && next?.kind === 'p' && next.p.styleId === p.styleId) after = 0;
    if (p.breakBefore && i > 0) html += PAGE_BREAK;
    const css = `${p.css}${p.css ? ';' : ''}margin-top:${before}pt;margin-bottom:${after}pt`;
    html += `<p style="${css}">${p.inner || '<br/>'}</p>`;
  });
  return html;
}

// ------------------------------------------------------------------ entry point

function buildContext(files: Record<string, Uint8Array>): Ctx {
  const read = (path: string) => (files[path] ? parseXml(strFromU8(files[path])) : undefined);
  const theme: Theme = {};
  const themeXml = read('word/theme/theme1.xml');
  if (themeXml) {
    theme.major = findDeep(findDeep(themeXml, 'a:majorFont') ?? themeXml, 'a:latin')?.a.typeface;
    theme.minor = findDeep(findDeep(themeXml, 'a:minorFont') ?? themeXml, 'a:latin')?.a.typeface;
  }

  const ctx: Ctx = {
    styles: new Map(),
    resolved: new Map(),
    defaults: { p: {}, r: { size: 10, font: theme.minor } },
    theme,
    rels: new Map(),
    files,
    imageCache: new Map(),
    nums: new Map(),
    abstracts: new Map(),
    counters: new Map(),
    tableStyleP: [],
  };

  const stylesRoot = kid(read('word/styles.xml'), 'w:styles');
  if (stylesRoot) {
    const dd = kid(stylesRoot, 'w:docDefaults');
    assign(ctx.defaults.r, parseRPr(kid(kid(dd, 'w:rPrDefault'), 'w:rPr'), theme));
    assign(ctx.defaults.p, parsePPr(kid(kid(dd, 'w:pPrDefault'), 'w:pPr')));
    for (const s of kids(stylesRoot, 'w:style')) {
      const id = s.a['w:styleId'];
      if (!id) continue;
      const type = s.a['w:type'] || 'paragraph';
      ctx.styles.set(id, {
        type,
        basedOn: val(kid(s, 'w:basedOn')),
        p: parsePPr(kid(s, 'w:pPr')),
        r: parseRPr(kid(s, 'w:rPr'), theme),
        tblPr: kid(s, 'w:tblPr'),
      });
      if (type === 'paragraph' && (s.a['w:default'] === '1' || s.a['w:default'] === 'true')) ctx.defaultPara = id;
    }
  }

  const relsRoot = kid(read('word/_rels/document.xml.rels'), 'Relationships');
  for (const r of kids(relsRoot, 'Relationship')) {
    ctx.rels.set(r.a.Id, { target: r.a.Target, external: r.a.TargetMode === 'External' });
  }

  const numbering = kid(read('word/numbering.xml'), 'w:numbering');
  if (numbering) {
    for (const an of kids(numbering, 'w:abstractNum')) {
      const levels: LevelDef[] = [];
      for (const lvl of kids(an, 'w:lvl')) {
        const i = num(lvl.a['w:ilvl']) ?? 0;
        levels[i] = {
          fmt: val(kid(lvl, 'w:numFmt')) ?? 'decimal',
          text: val(kid(lvl, 'w:lvlText')) ?? '',
          start: num(val(kid(lvl, 'w:start'))) ?? 1,
          p: parsePPr(kid(lvl, 'w:pPr')),
          r: parseRPr(kid(lvl, 'w:rPr'), theme),
        };
      }
      ctx.abstracts.set(an.a['w:abstractNumId'], levels);
    }
    for (const n of kids(numbering, 'w:num')) {
      const starts = new Map<number, number>();
      for (const o of kids(n, 'w:lvlOverride')) {
        const s = num(val(kid(o, 'w:startOverride')));
        if (s !== undefined) starts.set(num(o.a['w:ilvl']) ?? 0, s);
      }
      ctx.nums.set(n.a['w:numId'], { abs: val(kid(n, 'w:abstractNumId')) ?? '', starts });
    }
  }
  return ctx;
}

export interface DocxRenderResult {
  /** Body HTML; explicit page breaks are <div class="pb"></div>. */
  body: string;
  page: PageSetup;
  baseFont: string;
  baseSize: number;
}

export function renderDocx(bytes: Uint8Array): DocxRenderResult {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error('This file is not a valid DOCX document.');
  }
  const docXml = files['word/document.xml'];
  if (!docXml) throw new Error('This Word file is not a valid DOCX document.');
  const ctx = buildContext(files);
  const body = kid(kid(parseXml(strFromU8(docXml)), 'w:document'), 'w:body');
  if (!body) throw new Error('This DOCX document has no body.');

  const sect = kid(body, 'w:sectPr');
  const pgSz = kid(sect, 'w:pgSz');
  const pgMar = kid(sect, 'w:pgMar');
  const page: PageSetup = {
    width: twipsToPt(pgSz?.a['w:w']) ?? 595.3,
    height: twipsToPt(pgSz?.a['w:h']) ?? 841.9,
    top: Math.abs(twipsToPt(pgMar?.a['w:top']) ?? 72),
    right: twipsToPt(pgMar?.a['w:right']) ?? 72,
    bottom: Math.abs(twipsToPt(pgMar?.a['w:bottom']) ?? 72),
    left: twipsToPt(pgMar?.a['w:left']) ?? 72,
  };

  const html = renderBlocks(body.c, ctx).split(PAGE_BREAK).join('<div class="pb"></div>');
  const defaultStyle = resolveStyle(ctx, ctx.defaultPara);
  const base = assign({ ...ctx.defaults.r }, defaultStyle.r);
  return { body: html, page, baseFont: FONT_FALLBACK(base.font), baseSize: base.size ?? 11 };
}

const BASE_CSS = (r: DocxRenderResult) => `
  .doc { font-family: ${r.baseFont}; font-size: ${r.baseSize}pt; color: #000; line-height: 1.15;
         overflow-wrap: break-word; }
  .doc p { margin: 0; }
  .doc .tab { display: inline-block; min-width: 36pt; }
  .doc .num { display: inline-block; text-indent: 0; }
  .doc table { margin: 0 0 4pt; }
  .doc td p { margin: 0; }
  .doc img { vertical-align: bottom; }
  .doc a { color: #0563C1; }
  .doc .textbox { border: 0.5pt solid #999; padding: 4pt; box-sizing: border-box; }
  .doc .img-missing { background: #E5E7EB; }
`;

/** Standalone HTML for printing to PDF (Chromium paginates it using the @page rule). */
export function docxPrintHtml(r: DocxRenderResult): string {
  const p = r.page;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/>
<style>
  @page { size: ${p.width}pt ${p.height}pt; margin: ${p.top}pt ${p.right}pt ${p.bottom}pt ${p.left}pt; }
  html, body { margin: 0; padding: 0; background: #fff; }
  ${BASE_CSS(r)}
  .doc .pb { break-after: page; page-break-after: always; height: 0; }
  .doc tr, .doc img { break-inside: avoid; page-break-inside: avoid; }
</style></head><body><div class="doc">${r.body}</div></body></html>`;
}

/**
 * On-screen preview: content is laid out into page-sized sheets (by height, plus the document's own
 * page breaks), scaled to the screen width, with a floating "Page x / n" badge.
 */
export function docxPreviewHtml(r: DocxRenderResult): string {
  const p = r.page;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=4.0"/>
<style>
  html, body { margin: 0; padding: 0; background: #F1F5F9; overflow-x: hidden; }
  ${BASE_CSS(r)}
  #flow { position: absolute; visibility: hidden; left: 0; top: 0; }
  #sheets { padding: 12px 0; transform-origin: top left; }
  .sheet { width: ${p.width}pt; height: ${p.height}pt; padding: ${p.top}pt ${p.right}pt ${p.bottom}pt ${p.left}pt;
           box-sizing: border-box; background: #fff; margin: 0 auto 12px; overflow: hidden;
           box-shadow: 0 1px 4px rgba(0,0,0,0.12); border-radius: 2px; }
  .sheet .content { height: 100%; display: flow-root; }
  .doc .pb { display: none; }
  #page-badge { position: fixed; top: 12px; right: 14px; background: rgba(15,23,42,0.8); color: #fff;
                font: 600 12px sans-serif; padding: 6px 12px; border-radius: 999px; z-index: 10; }
</style></head>
<body>
<div id="page-badge">Page 1</div>
<div style="position:absolute;left:0;top:0;width:0;height:0;overflow:hidden"><div id="flow" class="doc" style="width:${p.width - p.left - p.right}pt">${r.body}</div></div>
<div id="sheets"></div>
<script>
(function () {
  var flow = document.getElementById('flow');
  var sheetsEl = document.getElementById('sheets');
  var badge = document.getElementById('page-badge');
  var sheets = [];
  function newSheet() {
    var s = document.createElement('div'); s.className = 'sheet';
    var c = document.createElement('div'); c.className = 'content doc';
    s.appendChild(c); sheetsEl.appendChild(s); sheets.push(s);
    return c;
  }
  function paginate() {
    var cur = newSheet();
    var limit = cur.clientHeight;
    var nodes = Array.prototype.slice.call(flow.childNodes);
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (n.nodeType === 1 && n.classList.contains('pb')) {
        if (cur.childNodes.length) cur = newSheet();
        continue;
      }
      cur.appendChild(n);
      if (cur.scrollHeight > limit + 1 && cur.childNodes.length > 1) {
        cur.removeChild(n);
        cur = newSheet();
        cur.appendChild(n);
      }
    }
    // a single block taller than a page grows its sheet instead of being cut off
    sheets.forEach(function (s) {
      var c = s.firstChild;
      if (c.scrollHeight > c.clientHeight + 1) { s.style.height = 'auto'; c.style.height = 'auto'; }
    });
    flow.parentNode.parentNode.removeChild(flow.parentNode);
    fit();
    update();
  }
  function fit() {
    var sheetW = sheets[0] ? sheets[0].offsetWidth : 1;
    var viewW = document.documentElement.clientWidth || window.innerWidth;
    var scale = Math.min(1, (viewW - 16) / sheetW);
    sheetsEl.style.zoom = scale;
  }
  function update() {
    var mid = window.scrollY + window.innerHeight / 2;
    var zoom = parseFloat(sheetsEl.style.zoom) || 1;
    var idx = 0;
    for (var i = 0; i < sheets.length; i++) {
      if (sheets[i].offsetTop * zoom <= mid) idx = i;
    }
    badge.textContent = 'Page ' + (idx + 1) + ' / ' + sheets.length;
  }
  window.addEventListener('scroll', update);
  window.addEventListener('resize', fit);
  var imgs = flow.getElementsByTagName('img'), pending = imgs.length;
  if (!pending) paginate();
  else {
    var done = function () { if (--pending === 0) paginate(); };
    for (var k = 0; k < imgs.length; k++) {
      if (imgs[k].complete) done(); else { imgs[k].onload = done; imgs[k].onerror = done; }
    }
  }
})();
</script>
</body></html>`;
}
