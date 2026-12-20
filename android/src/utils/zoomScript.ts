/**
 * Pinch-to-zoom and double-tap zoom for the document previews (PDF, Word, images), done in
 * the page itself so it behaves the same in every Android WebView. Pages put their content
 * in <div id="zoom">; the script sets CSS zoom on it and keeps the point under the fingers
 * still. After a zoom it calls window.onZoomEnd(zoom), e.g. to redraw PDF pages sharper.
 */

/** Native zoom is off so it cannot fight the script. */
export const ZOOM_VIEWPORT =
  '<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />';

export const ZOOM_CSS = `
  html, body { -webkit-text-size-adjust: 100%; }
  #zoom { transform-origin: 0 0; }
`;

export const ZOOM_SCRIPT = `
(function () {
  var MIN = 1, MAX = 5, DOUBLE_TAP_ZOOM = 2.5;
  var root = document.getElementById('zoom');
  if (!root) return;
  window.currentZoom = 1;
  // A fixed width makes CSS zoom widen the content too (an auto-width block would just
  // re-wrap to the screen), so zoomed pages scroll sideways like a real document viewer.
  function setBaseWidth() { root.style.width = document.documentElement.clientWidth + 'px'; }
  setBaseWidth();
  window.addEventListener('resize', setBaseWidth);

  function clamp(z) { return Math.max(MIN, Math.min(MAX, z)); }
  function dist(t) { var dx = t[0].clientX - t[1].clientX, dy = t[0].clientY - t[1].clientY; return Math.sqrt(dx * dx + dy * dy) || 1; }
  function mid(t) { return { x: (t[0].clientX + t[1].clientX) / 2, y: (t[0].clientY + t[1].clientY) / 2 }; }

  // Zoom from \`from\` to \`to\`, keeping the content point under \`anchor\` (screen px) under \`target\`.
  function apply(from, to, startScroll, anchor, target) {
    root.style.zoom = String(to);
    window.currentZoom = to;
    var r = to / from;
    window.scrollTo((startScroll.x + anchor.x) * r - target.x, (startScroll.y + anchor.y) * r - target.y);
  }
  var endTimer = 0;
  function zoomEnded() {
    clearTimeout(endTimer);
    endTimer = setTimeout(function () {
      if (typeof window.onZoomEnd === 'function') window.onZoomEnd(window.currentZoom);
      window.dispatchEvent(new Event('scroll'));
    }, 120);
  }

  var pinch = null, lastTap = 0, lastTapPos = null, moved = false, touchStartPos = null;
  document.addEventListener('touchstart', function (e) {
    if (e.touches.length === 2) {
      e.preventDefault();
      pinch = { d: dist(e.touches), z: window.currentZoom, m: mid(e.touches), s: { x: window.scrollX, y: window.scrollY } };
    } else if (e.touches.length === 1) {
      moved = false;
      touchStartPos = { x: e.touches[0].clientX, y: e.touches[0].clientY };
    }
  }, { passive: false });

  document.addEventListener('touchmove', function (e) {
    if (pinch && e.touches.length === 2) {
      e.preventDefault();
      var z = clamp(pinch.z * dist(e.touches) / pinch.d);
      apply(pinch.z, z, pinch.s, pinch.m, mid(e.touches));
    } else if (touchStartPos && e.touches.length === 1) {
      var dx = e.touches[0].clientX - touchStartPos.x, dy = e.touches[0].clientY - touchStartPos.y;
      if (dx * dx + dy * dy > 100) moved = true;
    }
  }, { passive: false });

  document.addEventListener('touchend', function (e) {
    if (pinch) {
      if (e.touches.length < 2) { pinch = null; zoomEnded(); }
      return;
    }
    if (moved || e.changedTouches.length !== 1) return;
    var t = e.changedTouches[0], now = Date.now(), pos = { x: t.clientX, y: t.clientY };
    var near = lastTapPos && Math.abs(pos.x - lastTapPos.x) < 30 && Math.abs(pos.y - lastTapPos.y) < 30;
    if (now - lastTap < 300 && near) {
      e.preventDefault();
      var from = window.currentZoom, to = from > 1.05 ? 1 : DOUBLE_TAP_ZOOM;
      apply(from, to, { x: window.scrollX, y: window.scrollY }, pos, pos);
      zoomEnded();
      lastTap = 0;
    } else {
      lastTap = now;
      lastTapPos = pos;
    }
  }, { passive: false });
})();
`;

/**
 * Zoomable page for one image or a column of scanned pages, with a "Page x / n" badge.
 * `sources` are file:// URLs (load the page with a file:/// base URL and file access on) or
 * data: URLs. An image that fails to load posts { type: 'img-error', index }.
 */
export function buildImagesViewerHtml(sources: string[]): string {
  const imgs = sources
    .map(
      (src, i) =>
        `<img class="page" src="${src.replace(/"/g, '&quot;')}" onerror="window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify({type:'img-error',index:${i}}))" />`
    )
    .join('');
  const multi = sources.length > 1;
  return `<!DOCTYPE html><html><head><meta charset="utf-8" />
${ZOOM_VIEWPORT}
<style>
  html, body { margin: 0; padding: 0; background: #F1F5F9; }
  ${ZOOM_CSS}
  #pages { padding: 12px; ${multi ? '' : 'min-height: calc(100vh - 24px); display: flex; align-items: center;'} }
  .page { display: block; width: 100%; height: auto; background: #fff; margin: 0 auto ${multi ? '12px' : '0'};
          border-radius: 4px; box-shadow: 0 1px 4px rgba(0,0,0,0.1); }
  #page-badge { position: fixed; top: 12px; right: 14px; background: rgba(15,23,42,0.8); color: #fff;
                font: 600 12px sans-serif; padding: 6px 12px; border-radius: 999px; z-index: 10;
                display: ${multi ? 'block' : 'none'}; }
</style></head>
<body>
<div id="page-badge">Page 1 / ${sources.length}</div>
<div id="zoom"><div id="pages">${imgs}</div></div>
<script>${ZOOM_SCRIPT}</script>
<script>
(function () {
  var pages = document.querySelectorAll('.page'), badge = document.getElementById('page-badge');
  function update() {
    var mid = window.innerHeight / 2, idx = 0;
    for (var i = 0; i < pages.length; i++) if (pages[i].getBoundingClientRect().top <= mid) idx = i;
    badge.textContent = 'Page ' + (idx + 1) + ' / ' + pages.length;
  }
  window.addEventListener('scroll', update);
})();
</script>
</body></html>`;
}
