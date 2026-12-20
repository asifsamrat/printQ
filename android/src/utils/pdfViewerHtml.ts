/**
 * PDF viewer / analyser page for a WebView, built on pdf.js 3.11 (legacy build: runs on older
 * Android System WebViews that pdf.js 4.x does not support). It is loaded from a CDN with fallbacks.
 *
 * Viewer mode: pages are laid out at their real aspect ratio and rendered sharply (device pixel
 * ratio aware) only while near the screen, so long PDFs stay light on memory; a floating badge shows
 * "Page x / n".
 *
 * Messages posted to React Native:
 *   { type: 'pdf-ready', pages }                     document opened
 *   { type: 'pdf-load-error', message }              pdf.js or the file could not be loaded
 *   { type: 'pdf-docx-page', run, index, total, page } one analysed page (see PdfPageModel)
 *   { type: 'pdf-docx-done', run }                   analysis finished
 *   { type: 'pdf-error', run, message }              analysis failed
 *
 * window.extractForDocx(run) analyses every page for PDF -> Word conversion: text pages come back as
 * positioned, styled lines grouped into paragraphs; pages that are images (scans) come back as a JPEG.
 *
 * Pinch and double-tap zoom come from zoomScript; after a zoom the visible pages are redrawn at
 * the new size so text stays sharp.
 */

import { ZOOM_CSS, ZOOM_SCRIPT, ZOOM_VIEWPORT } from './zoomScript';

export interface PdfRunModel {
  text: string;
  size: number;
  bold: boolean;
  italic: boolean;
  font: string;
}

export interface PdfParagraphModel {
  runs: PdfRunModel[];
  align: 'left' | 'center' | 'right' | 'justify';
  left: number; // pt from the page's left edge (all lines but the first)
  firstLeft: number; // pt from the page's left edge (first line)
  spaceBefore: number; // pt
}

export interface PdfPageModel {
  width: number; // pt
  height: number;
  minX?: number;
  maxX?: number;
  paragraphs: PdfParagraphModel[];
  image?: { base64: string; width: number; height: number };
}

const PDFJS_SOURCES = [
  [
    'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/legacy/build/pdf.min.js',
    'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/legacy/build/pdf.worker.min.js',
  ],
  [
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
  ],
  [
    'https://unpkg.com/pdfjs-dist@3.11.174/legacy/build/pdf.min.js',
    'https://unpkg.com/pdfjs-dist@3.11.174/legacy/build/pdf.worker.min.js',
  ],
];

export function buildPdfViewerHtml(base64Data: string, options: { extractRun?: string } = {}): string {
  const extractRun = options.extractRun ? JSON.stringify(options.extractRun) : 'null';
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  ${ZOOM_VIEWPORT}
  <style>
    html, body { margin: 0; padding: 0; background: #F1F5F9; }
    ${ZOOM_CSS}
    #pages { padding: 12px; }
    .page { position: relative; width: 100%; background: #fff; margin-bottom: 12px; border-radius: 4px;
            box-shadow: 0 1px 4px rgba(0,0,0,0.1); overflow: hidden; }
    .page canvas { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }
    #page-badge { position: fixed; top: 12px; right: 14px; background: rgba(15,23,42,0.8); color: #fff;
                  font: 600 12px sans-serif; padding: 6px 12px; border-radius: 999px; z-index: 10; display: none; }
    #status { font: 14px sans-serif; color: #64748B; text-align: center; padding: 48px 24px; }
  </style>
</head>
<body>
  <div id="page-badge"></div>
  <div id="status">Loading PDF...</div>
  <div id="zoom"><div id="pages"></div></div>
  <script>${ZOOM_SCRIPT}</script>
  <script>
  (function () {
    var EXTRACT_RUN = ${extractRun};
    var SOURCES = ${JSON.stringify(PDFJS_SOURCES)};
    function post(o) { if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(o)); }
    function loadScript(src) {
      return new Promise(function (res, rej) {
        var s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej;
        document.head.appendChild(s);
      });
    }
    async function loadPdfJs() {
      for (var i = 0; i < SOURCES.length; i++) {
        try {
          await loadScript(SOURCES[i][0]);
          if (window.pdfjsLib) { window.pdfjsLib.GlobalWorkerOptions.workerSrc = SOURCES[i][1]; return window.pdfjsLib; }
        } catch (e) { /* try the next CDN */ }
      }
      throw new Error('Could not load the PDF viewer. Check your internet connection and try again.');
    }
    function decode(b64) {
      var raw = atob(b64), bytes = new Uint8Array(raw.length);
      for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      return bytes;
    }

    var statusEl = document.getElementById('status');
    var badge = document.getElementById('page-badge');
    var pdfjsLib = null;
    var pdfReady = (async function () {
      pdfjsLib = await loadPdfJs();
      return pdfjsLib.getDocument({ data: decode('${base64Data}'), isEvalSupported: false }).promise;
    })();

    // ------------------------------------------------------------ viewer
    var pageEls = [];
    async function showPages(pdf) {
      viewerPdf = pdf;
      var container = document.getElementById('pages');
      for (var p = 1; p <= pdf.numPages; p++) {
        var page = await pdf.getPage(p);
        var vp = page.getViewport({ scale: 1 });
        var el = document.createElement('div');
        el.className = 'page';
        el.style.paddingBottom = (vp.height / vp.width * 100) + '%';
        el.dataset.index = String(p);
        container.appendChild(el);
        pageEls.push(el);
      }
      statusEl.style.display = 'none';
      badge.style.display = 'block';
      updateBadge();
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) renderPage(pdf, en.target); else releasePage(en.target);
        });
      }, { rootMargin: '150% 0px' });
      pageEls.forEach(function (el) { io.observe(el); });
    }
    var viewerPdf = null;
    // Draws the page at its on-screen size (zoom included); a redraw replaces the old canvas
    // only once the sharper one is ready, so zooming never flashes blank pages.
    async function renderPage(pdf, el, redraw) {
      if (redraw ? el._state !== 'done' : el._state) return;
      var token = (el._token || 0) + 1;
      el._token = token;
      if (!redraw) el._state = 'rendering';
      try {
        var page = await pdf.getPage(Number(el.dataset.index));
        var vp1 = page.getViewport({ scale: 1 });
        var dpr = Math.min(window.devicePixelRatio || 1, 3);
        var scale = (el.getBoundingClientRect().width * dpr) / vp1.width;
        var maxPixels = 8e6;
        if (vp1.width * vp1.height * scale * scale > maxPixels) scale = Math.sqrt(maxPixels / (vp1.width * vp1.height));
        var vp = page.getViewport({ scale: scale });
        var canvas = document.createElement('canvas');
        canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
        await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
        if (el._token !== token || (redraw ? el._state !== 'done' : el._state !== 'rendering')) {
          canvas.width = 0; canvas.height = 0;
          return;
        }
        var old = el.querySelector('canvas');
        el.appendChild(canvas);
        if (old) { old.width = 0; old.height = 0; el.removeChild(old); }
        el._state = 'done';
      } catch (e) { if (!redraw) el._state = null; }
    }
    window.onZoomEnd = function () {
      if (!viewerPdf) return;
      var h = window.innerHeight;
      pageEls.forEach(function (el) {
        var r = el.getBoundingClientRect();
        if (r.bottom > -h && r.top < 2 * h) renderPage(viewerPdf, el, true);
      });
    };
    function releasePage(el) {
      if (!el._state) return;
      el._token = (el._token || 0) + 1;
      var c = el.querySelector('canvas');
      if (c) { c.width = 0; c.height = 0; el.removeChild(c); }
      el._state = null;
    }
    function updateBadge() {
      if (!pageEls.length) return;
      var mid = window.innerHeight / 2, idx = 0;
      for (var i = 0; i < pageEls.length; i++) if (pageEls[i].getBoundingClientRect().top <= mid) idx = i;
      badge.textContent = 'Page ' + (idx + 1) + ' / ' + pageEls.length;
    }
    window.addEventListener('scroll', updateBadge);

    // ------------------------------------------------------------ PDF -> Word analysis
    function median(a) { if (!a.length) return 0; var s = a.slice().sort(function (x, y) { return x - y; }); return s[s.length >> 1]; }

    async function renderPageJpeg(page) {
      var vp1 = page.getViewport({ scale: 1 });
      var scale = Math.min(2.5, 1700 / vp1.width);
      var vp = page.getViewport({ scale: scale });
      var canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width); canvas.height = Math.floor(vp.height);
      var ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      var b64 = canvas.toDataURL('image/jpeg', 0.88).split(',')[1];
      var out = { base64: b64, width: canvas.width, height: canvas.height };
      canvas.width = 0; canvas.height = 0;
      return out;
    }

    function analyseText(page, tc, vp) {
      var fonts = {};
      function font(name) {
        if (fonts[name]) return fonts[name];
        var real = '', bold = false, italic = false;
        try {
          if (page.commonObjs.has(name)) {
            var f = page.commonObjs.get(name);
            real = f.name || ''; bold = !!(f.bold || f.black); italic = !!f.italic;
          }
        } catch (e) {}
        var fam = (tc.styles[name] && tc.styles[name].fontFamily) || '';
        var label = real || fam;
        if (/bold|black|heavy|semibold|demi/i.test(label)) bold = true;
        if (/italic|oblique/i.test(label)) italic = true;
        return (fonts[name] = { name: real.replace(/^[A-Z]{6}\\+/, ''), bold: bold, italic: italic });
      }
      function add(line, text, f, size) {
        var sz = Math.round(size * 2) / 2;
        var r = line.runs[line.runs.length - 1];
        if (r && r.bold === f.bold && r.italic === f.italic && r.size === sz && r.font === f.name) r.text += text;
        else line.runs.push({ text: text, bold: f.bold, italic: f.italic, size: sz, font: f.name });
      }
      var lines = [], cur = null;
      tc.items.forEach(function (it) {
        if (typeof it.str !== 'string' || !it.str) return;
        var m = pdfjsLib.Util.transform(vp.transform, it.transform);
        var x = m[4], y = m[5], size = Math.hypot(m[2], m[3]) || it.height || 10, w = it.width;
        var f = font(it.fontName);
        if (!cur || Math.abs(y - cur.y) > size * 0.45 || x < cur.x1 - size * 2) {
          cur = { y: y, x0: x, x1: x + w, size: size, runs: [] };
          lines.push(cur);
        } else {
          var gap = x - cur.x1;
          var last = cur.runs[cur.runs.length - 1];
          var lastText = last ? last.text : '';
          if (gap > size * 2.5) add(cur, '\\t', f, size);
          else if (gap > size * 0.18 && !/\\s$/.test(lastText) && !/^\\s/.test(it.str)) add(cur, ' ', f, size);
        }
        add(cur, it.str, f, size);
        cur.x1 = Math.max(cur.x1, x + w);
        if (size > cur.size) cur.size = size;
      });
      lines = lines.filter(function (l) { return l.runs.some(function (r) { return r.text.trim(); }); });
      if (!lines.length) return { paragraphs: [] };

      var minX = Infinity, maxX = -Infinity;
      lines.forEach(function (l) { if (l.x0 < minX) minX = l.x0; if (l.x1 > maxX) maxX = l.x1; });
      var bodyW = Math.max(1, maxX - minX);
      var rel = [];
      for (var i = 1; i < lines.length; i++) {
        var d = lines[i].y - lines[i - 1].y;
        if (d > 0) rel.push(d / Math.max(lines[i].size, lines[i - 1].size));
      }
      var lineGap = median(rel) || 1.2;
      var textOf = function (l) { return l.runs.map(function (r) { return r.text; }).join(''); };

      var paras = [], para = null;
      lines.forEach(function (L, i) {
        var prev = lines[i - 1];
        var start = !prev;
        if (prev) {
          var dy = L.y - prev.y;
          if (dy <= 0 || dy / Math.max(L.size, prev.size) > lineGap * 1.35 + 0.1) start = true;
          if (Math.abs(L.size - prev.size) > 1.2) start = true;
          if (prev.x1 < maxX - bodyW * 0.15) start = true; // previous line ended short
          var prevText = textOf(prev).replace(/\\s+$/, '');
          var sentenceEnd = /[.:!?;]$/.test(prevText);
          if (sentenceEnd && prev.x1 < maxX - bodyW * 0.04) start = true; // sentence ended before the margin
          var prevLast = prev.runs[prev.runs.length - 1], curFirst = L.runs[0];
          if (sentenceEnd && curFirst && curFirst.bold && prevLast && !prevLast.bold) start = true; // "Label:" lines
          if (L.x0 - prev.x0 > L.size * 1.5) start = true; // first-line indent
          if (/^\\s*([\\u2022\\u25AA\\u25E6\\u25CF\\u25A0\\-\\u2013*]|\\d{1,3}[.)]|[a-zA-Z][.)])\\s/.test(textOf(L))) start = true;
        }
        if (start) {
          para = { lines: [L], gapBefore: prev ? Math.max(0, (L.y - prev.y) - L.size * lineGap) : 0 };
          paras.push(para);
        } else {
          para.lines.push(L);
        }
      });

      return {
        minX: minX,
        maxX: maxX,
        paragraphs: paras.map(function (P) {
          var runs = [];
          P.lines.forEach(function (L, li) {
            if (li > 0 && runs.length) {
              var last = runs[runs.length - 1];
              if (!/[\\s-]$/.test(last.text)) last.text += ' ';
            }
            L.runs.forEach(function (r) {
              var last2 = runs[runs.length - 1];
              if (last2 && last2.bold === r.bold && last2.italic === r.italic && last2.size === r.size && last2.font === r.font) last2.text += r.text;
              else runs.push({ text: r.text, bold: r.bold, italic: r.italic, size: r.size, font: r.font });
            });
          });
          var tol = Math.max(8, bodyW * 0.03);
          var centered = P.lines.every(function (L) {
            return Math.abs((L.x0 - minX) - (maxX - L.x1)) < tol && (L.x0 - minX) > bodyW * 0.06;
          });
          var right = P.lines.every(function (L) { return L.x1 > maxX - 4 && (L.x0 - minX) > bodyW * 0.3; });
          var full = P.lines.length >= 3 && P.lines.slice(0, -1).every(function (L) { return L.x1 > maxX - bodyW * 0.03; });
          var rest = P.lines.length > 1 ? P.lines.slice(1) : P.lines;
          var left = Math.min.apply(null, rest.map(function (L) { return L.x0; }));
          return {
            runs: runs,
            align: centered ? 'center' : right ? 'right' : full ? 'justify' : 'left',
            left: left,
            firstLeft: P.lines[0].x0,
            spaceBefore: Math.min(48, Math.round(P.gapBefore))
          };
        })
      };
    }

    window.extractForDocx = async function (run) {
      try {
        var pdf = await pdfReady;
        var total = pdf.numPages;
        var OPS = pdfjsLib.OPS;
        var imageOps = [OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageXObjectRepeat, OPS.paintJpegXObject];
        for (var p = 1; p <= total; p++) {
          var page = await pdf.getPage(p);
          var vp = page.getViewport({ scale: 1 });
          var ops = await page.getOperatorList(); // also loads the fonts used for bold/italic detection
          var tc = await page.getTextContent();
          var images = 0;
          for (var k = 0; k < ops.fnArray.length; k++) if (imageOps.indexOf(ops.fnArray[k]) >= 0) images++;
          var chars = 0;
          tc.items.forEach(function (it) { if (it.str) chars += it.str.trim().length; });
          var out = { width: vp.width, height: vp.height, paragraphs: [] };
          if (chars < 25 || (images > 0 && chars < 150)) {
            out.image = await renderPageJpeg(page);
          } else {
            var a = analyseText(page, tc, vp);
            out.paragraphs = a.paragraphs; out.minX = a.minX; out.maxX = a.maxX;
          }
          page.cleanup();
          post({ type: 'pdf-docx-page', run: run, index: p - 1, total: total, page: out });
        }
        post({ type: 'pdf-docx-done', run: run });
      } catch (e) {
        post({ type: 'pdf-error', run: run, message: (e && e.message) || 'Could not read this PDF.' });
      }
    };

    pdfReady.then(function (pdf) {
      post({ type: 'pdf-ready', pages: pdf.numPages });
      if (EXTRACT_RUN) window.extractForDocx(EXTRACT_RUN);
      else showPages(pdf);
    }).catch(function (e) {
      var msg = (e && e.message) || 'Could not open this PDF.';
      statusEl.textContent = msg;
      post({ type: 'pdf-load-error', message: msg });
      if (EXTRACT_RUN) post({ type: 'pdf-error', run: EXTRACT_RUN, message: msg });
    });
  })();
  </script>
</body>
</html>`;
}
