/**
 * Headless HTML5 Canvas engine for the PrintQ document scanner:
 * 1) Document edge detection: Canny edges -> Hough line pairs + paper segmentation candidates,
 *    every candidate quad scored by how much of its perimeter lies on real edges, then the
 *    winner's sides are re-fitted at higher resolution for pixel-accurate corners.
 * 2) 4-point perspective warp (inverse homography) + rotation
 * 3) Filters: Original, Magic Color (local shadow removal), Lighten, B&W, Grayscale
 * 4) Manual adjustments: brightness, contrast, sharpness
 *
 * Commands (window.handleScannerCommand):
 *   { type: 'detect', base64, refine? }                       -> { detected, corners, imgWidth, imgHeight }
 *   { type: 'warp', base64, corners, filter, rotation, adjust?, maxOutDim?, jpegQuality? } -> { base64, width, height }
 *   { type: 'filter', base64, filter, rotation, adjust?, jpegQuality? }                    -> { base64, width, height }
 */
export const PAGE_DETECTOR_HTML = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:0;background:transparent;">
<canvas id="work"></canvas>
<canvas id="ref"></canvas>
<canvas id="src"></canvas>
<canvas id="out"></canvas>
<canvas id="filt"></canvas>
<script>
(function () {
  function post(obj) {
    if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
      window.ReactNativeWebView.postMessage(JSON.stringify(obj));
    }
  }

  function loadImage(dataUrl) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () { resolve(img); };
      img.onerror = function () { reject(new Error('Image load failed')); };
      img.src = dataUrl;
    });
  }

  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

  function polyArea(pts) {
    var a = 0;
    for (var i = 0; i < pts.length; i++) {
      var j = (i + 1) % pts.length;
      a += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
    }
    return Math.abs(a) * 0.5;
  }

  function isConvexQuad(pts) {
    var sign = 0;
    for (var i = 0; i < 4; i++) {
      var p0 = pts[i], p1 = pts[(i + 1) % 4], p2 = pts[(i + 2) % 4];
      var cross = (p1.x - p0.x) * (p2.y - p1.y) - (p1.y - p0.y) * (p2.x - p1.x);
      if (Math.abs(cross) < 1e-6) return false;
      var s = cross > 0 ? 1 : -1;
      if (sign === 0) sign = s;
      else if (sign !== s) return false;
    }
    return true;
  }

  /** Interior angle (degrees) at every corner. */
  function cornerAngles(q) {
    var out = [];
    for (var i = 0; i < 4; i++) {
      var p = q[i], a = q[(i + 3) % 4], b = q[(i + 1) % 4];
      var v1x = a.x - p.x, v1y = a.y - p.y, v2x = b.x - p.x, v2y = b.y - p.y;
      var d = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y) || 1;
      out.push(Math.acos(clamp((v1x * v2x + v1y * v2y) / d, -1, 1)) * 180 / Math.PI);
    }
    return out;
  }

  /** Orders 4 points as TL, TR, BR, BL. */
  function orderQuad(pts) {
    var cx = 0, cy = 0;
    for (var i = 0; i < 4; i++) { cx += pts[i].x; cy += pts[i].y; }
    cx /= 4; cy /= 4;
    var sorted = pts.slice().sort(function (a, b) {
      return Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx);
    });
    // atan2 order from -PI: TL(-135), TR(-45), BR(45), BL(135) for an upright page
    var best = 0, bestSum = Infinity;
    for (var k = 0; k < 4; k++) {
      var s = sorted[k].x + sorted[k].y;
      if (s < bestSum) { bestSum = s; best = k; }
    }
    return [sorted[best], sorted[(best + 1) % 4], sorted[(best + 2) % 4], sorted[(best + 3) % 4]];
  }

  function drawScaled(canvas, img, maxDim) {
    var scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    var w = Math.max(16, Math.round(img.width * scale));
    var h = Math.max(16, Math.round(img.height * scale));
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    return { w: w, h: h, ctx: ctx };
  }

  // ---------------------------------------------------------------- image primitives

  function gaussian5(src, w, h) {
    // separable [1 4 6 4 1] / 16
    var tmp = new Float32Array(w * h);
    var dst = new Float32Array(w * h);
    for (var y = 0; y < h; y++) {
      var row = y * w;
      for (var x = 0; x < w; x++) {
        var xm2 = x < 2 ? 0 : x - 2, xm1 = x < 1 ? 0 : x - 1;
        var xp1 = x >= w - 1 ? w - 1 : x + 1, xp2 = x >= w - 2 ? w - 1 : x + 2;
        tmp[row + x] = (src[row + xm2] + 4 * src[row + xm1] + 6 * src[row + x] + 4 * src[row + xp1] + src[row + xp2]) / 16;
      }
    }
    for (var y2 = 0; y2 < h; y2++) {
      var ym2 = (y2 < 2 ? 0 : y2 - 2) * w, ym1 = (y2 < 1 ? 0 : y2 - 1) * w;
      var yp1 = (y2 >= h - 1 ? h - 1 : y2 + 1) * w, yp2 = (y2 >= h - 2 ? h - 1 : y2 + 2) * w;
      var r0 = y2 * w;
      for (var x2 = 0; x2 < w; x2++) {
        dst[r0 + x2] = (tmp[ym2 + x2] + 4 * tmp[ym1 + x2] + 6 * tmp[r0 + x2] + 4 * tmp[yp1 + x2] + tmp[yp2 + x2]) / 16;
      }
    }
    return dst;
  }

  /** Separable running max (dilate=true) or min filter with the given radius. */
  function rankFilter(src, w, h, r, dilate) {
    var tmp = new Float32Array(w * h);
    var dst = new Float32Array(w * h);
    for (var y = 0; y < h; y++) {
      var row = y * w;
      for (var x = 0; x < w; x++) {
        var best = src[row + x];
        for (var k = -r; k <= r; k++) {
          var xx = x + k;
          if (xx < 0 || xx >= w) continue;
          var v = src[row + xx];
          if (dilate ? v > best : v < best) best = v;
        }
        tmp[row + x] = best;
      }
    }
    for (var y2 = 0; y2 < h; y2++) {
      for (var x2 = 0; x2 < w; x2++) {
        var best2 = tmp[y2 * w + x2];
        for (var k2 = -r; k2 <= r; k2++) {
          var yy = y2 + k2;
          if (yy < 0 || yy >= h) continue;
          var v2 = tmp[yy * w + x2];
          if (dilate ? v2 > best2 : v2 < best2) best2 = v2;
        }
        dst[y2 * w + x2] = best2;
      }
    }
    return dst;
  }

  /**
   * Morphological closing (max then min): erases dark text, lines and pictures printed on the page
   * while keeping the outline of the bright sheet exactly where it was. Without this, rows of text
   * produce stronger straight edges than the paper border itself.
   */
  function eraseText(lum, w, h, r) {
    return rankFilter(rankFilter(lum, w, h, r, true), w, h, r, false);
  }

  /**
   * Canny edge detector on a combined luminance + saturation gradient, so white paper is found
   * both on dark desks (brightness step) and on light coloured desks (colour step).
   */
  function cannyEdges(lum, sat, w, h) {
    var n = w * h;
    var gl = gaussian5(lum, w, h);
    var gs = gaussian5(sat, w, h);
    var mag = new Float32Array(n);
    var gxA = new Float32Array(n);
    var gyA = new Float32Array(n);

    for (var y = 1; y < h - 1; y++) {
      for (var x = 1; x < w - 1; x++) {
        var i = y * w + x;
        var gx1 = -gl[i - w - 1] + gl[i - w + 1] - 2 * gl[i - 1] + 2 * gl[i + 1] - gl[i + w - 1] + gl[i + w + 1];
        var gy1 = -gl[i - w - 1] - 2 * gl[i - w] - gl[i - w + 1] + gl[i + w - 1] + 2 * gl[i + w] + gl[i + w + 1];
        var gx2 = -gs[i - w - 1] + gs[i - w + 1] - 2 * gs[i - 1] + 2 * gs[i + 1] - gs[i + w - 1] + gs[i + w + 1];
        var gy2 = -gs[i - w - 1] - 2 * gs[i - w] - gs[i - w + 1] + gs[i + w - 1] + 2 * gs[i + w] + gs[i + w + 1];
        var m1 = Math.hypot(gx1, gy1);
        var m2 = Math.hypot(gx2, gy2) * 0.8;
        if (m1 >= m2) { mag[i] = m1; gxA[i] = gx1; gyA[i] = gy1; }
        else { mag[i] = m2; gxA[i] = gx2; gyA[i] = gy2; }
      }
    }

    // Non-maximum suppression
    var nms = new Float32Array(n);
    var hist = new Int32Array(256);
    var nmsCount = 0;
    var MAXM = 1100;
    for (var y3 = 1; y3 < h - 1; y3++) {
      for (var x3 = 1; x3 < w - 1; x3++) {
        var k = y3 * w + x3;
        var m = mag[k];
        if (m < 6) continue;
        var ang = Math.atan2(gyA[k], gxA[k]) * 180 / Math.PI;
        if (ang < 0) ang += 180;
        var a, b;
        if (ang < 22.5 || ang >= 157.5) { a = mag[k - 1]; b = mag[k + 1]; }
        else if (ang < 67.5) { a = mag[k - w - 1]; b = mag[k + w + 1]; }
        else if (ang < 112.5) { a = mag[k - w]; b = mag[k + w]; }
        else { a = mag[k - w + 1]; b = mag[k + w - 1]; }
        if (m >= a && m >= b) {
          nms[k] = m;
          hist[Math.min(255, (m / MAXM * 255) | 0)]++;
          nmsCount++;
        }
      }
    }

    // Automatic thresholds from the distribution of surviving edge strengths
    var target = nmsCount * 0.6, acc = 0, hiBin = 0;
    for (var t = 0; t < 256; t++) { acc += hist[t]; if (acc >= target) { hiBin = t; break; } }
    var high = clamp((hiBin / 255) * MAXM, 22, 160);
    var low = Math.max(10, high * 0.4);

    var edges = new Uint8Array(n);
    var stack = new Int32Array(n);
    var sp = 0;
    for (var q = 0; q < n; q++) {
      if (nms[q] >= high && !edges[q]) {
        edges[q] = 1;
        stack[sp++] = q;
        while (sp > 0) {
          var c = stack[--sp];
          var cx = c % w, cy = (c / w) | 0;
          for (var dy = -1; dy <= 1; dy++) {
            var yy = cy + dy;
            if (yy < 0 || yy >= h) continue;
            for (var dx = -1; dx <= 1; dx++) {
              var xx = cx + dx;
              if (xx < 0 || xx >= w) continue;
              var nb = yy * w + xx;
              if (!edges[nb] && nms[nb] >= low) { edges[nb] = 1; stack[sp++] = nb; }
            }
          }
        }
      }
    }
    return { edges: edges, gx: gxA, gy: gyA, blurLum: gl };
  }

  function dilate(src, w, h) {
    var dst = new Uint8Array(w * h);
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var i = y * w + x;
        if (src[i]) { dst[i] = 1; continue; }
        var hit = 0;
        for (var dy = -1; dy <= 1 && !hit; dy++) {
          var yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (var dx = -1; dx <= 1; dx++) {
            var xx = x + dx;
            if (xx < 0 || xx >= w) continue;
            if (src[yy * w + xx]) { hit = 1; break; }
          }
        }
        dst[i] = hit;
      }
    }
    return dst;
  }

  // ---------------------------------------------------------------- candidate generation

  /** Hough transform restricted to each edge pixel's gradient direction. Returns strong, distinct lines. */
  function houghLines(edges, gx, gy, w, h) {
    var diag = Math.ceil(Math.hypot(w, h));
    var nR = diag * 2 + 1;
    var NT = 180;
    var cosT = new Float32Array(NT), sinT = new Float32Array(NT);
    for (var t = 0; t < NT; t++) {
      cosT[t] = Math.cos(t * Math.PI / 180);
      sinT[t] = Math.sin(t * Math.PI / 180);
    }
    var acc = new Int32Array(NT * nR);
    var SPREAD = 7;
    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var i = y * w + x;
        if (!edges[i]) continue;
        var th = Math.round(Math.atan2(gy[i], gx[i]) * 180 / Math.PI);
        for (var d = -SPREAD; d <= SPREAD; d++) {
          var tt = (((th + d) % NT) + NT) % NT;
          var rho = Math.round(x * cosT[tt] + y * sinT[tt]) + diag;
          acc[tt * nR + rho]++;
        }
      }
    }

    var minVotes = Math.max(14, Math.round(Math.min(w, h) * 0.14));
    var peaks = [];
    for (var t2 = 0; t2 < NT; t2++) {
      for (var r = 0; r < nR; r++) {
        var v = acc[t2 * nR + r];
        if (v < minVotes) continue;
        var isMax = true;
        for (var dt = -3; dt <= 3 && isMax; dt++) {
          var t3 = (((t2 + dt) % NT) + NT) % NT;
          for (var dr = -3; dr <= 3; dr++) {
            if (dt === 0 && dr === 0) continue;
            var rr = r + dr;
            if (rr < 0 || rr >= nR) continue;
            if (acc[t3 * nR + rr] > v) { isMax = false; break; }
          }
        }
        if (isMax) peaks.push({ t: t2, rho: r - diag, votes: v });
      }
    }
    peaks.sort(function (a, b) { return b.votes - a.votes; });

    var lines = [];
    var nH = 0, nV = 0;
    for (var p = 0; p < peaks.length && (nH < 10 || nV < 10); p++) {
      var pk = peaks[p];
      var isH = Math.abs(pk.t - 90) < 45;
      if ((isH && nH >= 10) || (!isH && nV >= 10)) continue;
      var dup = false;
      for (var q = 0; q < lines.length; q++) {
        var L = lines[q];
        var dT = Math.abs(L.t - pk.t);
        var sameDir = dT < 10 && Math.abs(L.rho - pk.rho) < 8;
        var wrapDir = dT > 170 && Math.abs(L.rho + pk.rho) < 8;
        if (sameDir || wrapDir) { dup = true; break; }
      }
      if (!dup) {
        lines.push({ t: pk.t, rho: pk.rho, votes: pk.votes, c: cosT[pk.t], s: sinT[pk.t] });
        if (isH) nH++; else nV++;
      }
    }
    return lines;
  }

  function intersect(l1, l2) {
    var det = l1.c * l2.s - l1.s * l2.c;
    if (Math.abs(det) < 1e-6) return null;
    return {
      x: (l1.rho * l2.s - l1.s * l2.rho) / det,
      y: (l1.c * l2.rho - l1.rho * l2.c) / det
    };
  }

  function quadsFromLines(lines, w, h) {
    var horiz = [], vert = [];
    for (var i = 0; i < lines.length; i++) {
      var L = lines[i];
      // normal angle near 90 deg => the line itself is near horizontal
      if (Math.abs(L.t - 90) < 45) horiz.push(L); else vert.push(L);
    }
    horiz = horiz.slice(0, 10);
    vert = vert.slice(0, 10);
    var cxm = w / 2, cym = h / 2;
    function yAt(L, x) { return (L.rho - x * L.c) / (Math.abs(L.s) < 1e-6 ? 1e-6 : L.s); }
    function xAt(L, y) { return (L.rho - y * L.s) / (Math.abs(L.c) < 1e-6 ? 1e-6 : L.c); }
    function angDiff(a, b) { var d = Math.abs(a.t - b.t); return d > 90 ? 180 - d : d; }

    var quads = [];
    for (var a = 0; a < horiz.length; a++) {
      for (var b = a + 1; b < horiz.length; b++) {
        var ya = yAt(horiz[a], cxm), yb = yAt(horiz[b], cxm);
        if (Math.abs(ya - yb) < h * 0.2 || angDiff(horiz[a], horiz[b]) > 32) continue;
        var top = ya < yb ? horiz[a] : horiz[b];
        var bottom = ya < yb ? horiz[b] : horiz[a];
        for (var c = 0; c < vert.length; c++) {
          for (var d = c + 1; d < vert.length; d++) {
            var xc = xAt(vert[c], cym), xd = xAt(vert[d], cym);
            if (Math.abs(xc - xd) < w * 0.2 || angDiff(vert[c], vert[d]) > 32) continue;
            var left = xc < xd ? vert[c] : vert[d];
            var right = xc < xd ? vert[d] : vert[c];
            var tl = intersect(top, left), tr = intersect(top, right);
            var br = intersect(bottom, right), bl = intersect(bottom, left);
            if (!tl || !tr || !br || !bl) continue;
            quads.push([tl, tr, br, bl]);
          }
        }
      }
    }
    return quads;
  }

  function convexHull(pts) {
    if (pts.length < 3) return pts.slice();
    pts.sort(function (a, b) { return a.x - b.x || a.y - b.y; });
    function cross(o, a, b) { return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x); }
    var lower = [], upper = [];
    for (var i = 0; i < pts.length; i++) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], pts[i]) <= 0) lower.pop();
      lower.push(pts[i]);
    }
    for (var j = pts.length - 1; j >= 0; j--) {
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], pts[j]) <= 0) upper.pop();
      upper.push(pts[j]);
    }
    upper.pop(); lower.pop();
    return lower.concat(upper);
  }

  /**
   * Reduces a convex hull to its best-fitting quadrilateral by repeatedly dropping the vertex that
   * contributes the least area. Works for pages at any rotation (unlike extreme-point picking).
   */
  function hullToQuad(hull) {
    if (hull.length < 4) return null;
    var poly = hull.slice();
    while (poly.length > 4) {
      var bestI = 0, bestA = Infinity, m = poly.length;
      for (var i = 0; i < m; i++) {
        var a = poly[(i + m - 1) % m], b = poly[i], c = poly[(i + 1) % m];
        var ar = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
        if (ar < bestA) { bestA = ar; bestI = i; }
      }
      poly.splice(bestI, 1);
    }
    return poly;
  }

  /** Pushes every corner of a quad outward from its centre by px pixels. */
  function expandQuad(q, px) {
    var cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4, cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
    return q.map(function (p) {
      var dx = p.x - cx, dy = p.y - cy, dl = Math.hypot(dx, dy) || 1;
      return { x: p.x + dx / dl * px, y: p.y + dy / dl * px };
    });
  }

  /**
   * Connected components of a binary mask; every large one is turned into a quad via its convex hull.
   * Returns at most maxOut quads, biggest first.
   */
  function componentQuads(mask, w, h, minFrac, eight, maxOut) {
    var n = w * h, visited = new Uint8Array(n), queue = new Int32Array(n), found = [];
    var minW = w * minFrac, minH = h * minFrac;
    for (var s = 0; s < n; s++) {
      if (!mask[s] || visited[s]) continue;
      var head = 0, tail = 0;
      queue[tail++] = s; visited[s] = 1;
      var minx = w, maxx = 0, miny = h, maxy = 0;
      while (head < tail) {
        var cur = queue[head++];
        var cx = cur % w, cy = (cur / w) | 0;
        if (cx < minx) minx = cx; if (cx > maxx) maxx = cx;
        if (cy < miny) miny = cy; if (cy > maxy) maxy = cy;
        for (var dy = -1; dy <= 1; dy++) {
          var yy = cy + dy;
          if (yy < 0 || yy >= h) continue;
          for (var dx = -1; dx <= 1; dx++) {
            if (!dx && !dy) continue;
            if (!eight && dx && dy) continue;
            var xx = cx + dx;
            if (xx < 0 || xx >= w) continue;
            var nb = yy * w + xx;
            if (mask[nb] && !visited[nb]) { visited[nb] = 1; queue[tail++] = nb; }
          }
        }
      }
      if (maxx - minx < minW || maxy - miny < minH) continue;
      // per-row extremes are enough to build the hull of the whole component
      var rows = maxy - miny + 1;
      var rmin = new Int32Array(rows).fill(w), rmax = new Int32Array(rows).fill(-1);
      for (var k = 0; k < tail; k++) {
        var px = queue[k] % w, r = ((queue[k] / w) | 0) - miny;
        if (px < rmin[r]) rmin[r] = px;
        if (px > rmax[r]) rmax[r] = px;
      }
      var pts = [];
      for (var r2 = 0; r2 < rows; r2++) {
        if (rmax[r2] < 0) continue;
        pts.push({ x: rmin[r2], y: miny + r2 });
        if (rmax[r2] !== rmin[r2]) pts.push({ x: rmax[r2], y: miny + r2 });
      }
      var quad = hullToQuad(convexHull(pts));
      if (quad) found.push({ quad: quad, size: (maxx - minx) * (maxy - miny) });
    }
    found.sort(function (a, b) { return b.size - a.size; });
    return found.slice(0, maxOut).map(function (f) { return f.quad; });
  }

  /**
   * Regions fully enclosed by edges (not reachable from the image border). When the page outline is
   * a closed contour, its interior is such a region, whatever the background colour.
   */
  function enclosedQuads(edgesD, w, h) {
    var n = w * h;
    var wall = dilate(edgesD, w, h); // close small gaps in the outline
    var outside = new Uint8Array(n), queue = new Int32Array(n), head = 0, tail = 0;
    function seed(i) { if (!wall[i] && !outside[i]) { outside[i] = 1; queue[tail++] = i; } }
    for (var x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
    for (var y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
    while (head < tail) {
      var c = queue[head++], cx = c % w;
      if (cx > 0) seed(c - 1);
      if (cx < w - 1) seed(c + 1);
      if (c >= w) seed(c - w);
      if (c < n - w) seed(c + w);
    }
    var inner = new Uint8Array(n);
    for (var i = 0; i < n; i++) inner[i] = !wall[i] && !outside[i] ? 1 : 0;
    // the interior sits ~2px inside the outline because of the dilation
    return componentQuads(inner, w, h, 0.2, false, 3).map(function (q) { return expandQuad(q, 2); });
  }

  /** Brightness segmentation of the paper sheet (works well on dark / contrasting backgrounds). */
  function segmentationQuad(blur, sat, w, h) {
    var n = w * h;
    var hist = new Int32Array(256);
    for (var i = 0; i < n; i++) hist[clamp(blur[i] | 0, 0, 255)]++;
    var sum = 0;
    for (var t = 0; t < 256; t++) sum += t * hist[t];
    var sumB = 0, wB = 0, maxVar = -1, otsu = 128;
    for (var t2 = 0; t2 < 256; t2++) {
      wB += hist[t2];
      if (!wB) continue;
      var wF = n - wB;
      if (!wF) break;
      sumB += t2 * hist[t2];
      var mB = sumB / wB, mF = (sum - sumB) / wF;
      var between = wB * wF * (mB - mF) * (mB - mF);
      if (between > maxVar) { maxVar = between; otsu = t2; }
    }
    var out = [];
    // Otsu split plus a slightly stricter one: the second separates a white page from a light desk.
    var levels = [clamp(otsu, 55, 225), clamp(otsu + (255 - otsu) * 0.35, 80, 235)];
    for (var lv = 0; lv < levels.length; lv++) {
      var thresh = levels[lv];
      var mask = new Uint8Array(n), count = 0;
      for (var j = 0; j < n; j++) if (blur[j] >= thresh && sat[j] < 110) { mask[j] = 1; count++; }
      if (count < n * 0.08 || count > n * 0.97) continue;
      var qs = componentQuads(mask, w, h, 0.2, false, 2);
      for (var k = 0; k < qs.length; k++) out.push(qs[k]);
    }
    return out;
  }

  // ---------------------------------------------------------------- scoring

  /** Fraction of each side lying on detected edges. Sides on the image border count as neutral. */
  function scoreQuad(q, edgesD, w, h) {
    var minDim = Math.min(w, h);
    for (var i = 0; i < 4; i++) {
      if (q[i].x < -w * 0.06 || q[i].x > w * 1.06 || q[i].y < -h * 0.06 || q[i].y > h * 1.06) return null;
    }
    var c = q.map(function (p) { return { x: clamp(p.x, 0, w - 1), y: clamp(p.y, 0, h - 1) }; });
    if (!isConvexQuad(c)) return null;
    var area = polyArea(c);
    var areaRatio = area / (w * h);
    if (areaRatio < 0.1) return null;
    var angles = cornerAngles(c);
    for (var a = 0; a < 4; a++) if (angles[a] < 40 || angles[a] > 140) return null;
    for (var e = 0; e < 4; e++) if (dist(c[e], c[(e + 1) % 4]) < minDim * 0.2) return null;

    var totalLen = 0, weighted = 0, minSide = 1;
    for (var s = 0; s < 4; s++) {
      var A = c[s], B = c[(s + 1) % 4];
      var len = dist(A, B);
      var steps = Math.max(12, Math.round(len));
      var hits = 0, inside = 0, onBorder = 0;
      for (var k = 0; k <= steps; k++) {
        var f = k / steps;
        var x = Math.round(A.x + (B.x - A.x) * f);
        var y = Math.round(A.y + (B.y - A.y) * f);
        if (x <= 1 || y <= 1 || x >= w - 2 || y >= h - 2) { onBorder++; continue; }
        inside++;
        if (edgesD[y * w + x]) hits++;
      }
      var support;
      if (onBorder > (steps + 1) * 0.6) support = 0.4; // page runs past the frame on this side
      else support = inside > 0 ? hits / inside : 0;
      totalLen += len;
      weighted += support * len;
      if (support < minSide) minSide = support;
    }
    var mean = weighted / totalLen;
    if (mean < 0.38 || minSide < 0.15) return null;
    return {
      quad: c,
      score: mean * (0.55 + 0.45 * minSide) * (0.6 + 0.4 * Math.sqrt(areaRatio)),
      mean: mean
    };
  }

  function bilerpQuad(q, u, v) {
    var ax = q[0].x + (q[1].x - q[0].x) * u, ay = q[0].y + (q[1].y - q[0].y) * u;
    var bx = q[3].x + (q[2].x - q[3].x) * u, by = q[3].y + (q[2].y - q[3].y) * u;
    return { x: ax + (bx - ax) * v, y: ay + (by - ay) * v };
  }

  /**
   * Paper check: a sheet is (almost always) a bright, fairly even area that is not darker than what
   * surrounds it. Rejects rectangles formed by furniture, screens or dark objects. Returns a factor
   * in 0..1 used to scale the candidate's score, or 0 to reject.
   */
  function paperFactor(q, cleanLum, w, h) {
    var inSum = 0, inCnt = 0;
    for (var a = 1; a < 10; a++) {
      for (var b = 1; b < 10; b++) {
        var p = bilerpQuad(q, a / 10, b / 10);
        var x = clamp(Math.round(p.x), 0, w - 1), y = clamp(Math.round(p.y), 0, h - 1);
        inSum += cleanLum[y * w + x]; inCnt++;
      }
    }
    var inside = inSum / inCnt;
    // ring just outside the quad: push each side's sample points away from the centre
    var cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4, cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
    var outSum = 0, outCnt = 0, off = Math.min(w, h) * 0.035;
    for (var s = 0; s < 4; s++) {
      var A = q[s], B = q[(s + 1) % 4];
      for (var k = 1; k < 10; k++) {
        var px = A.x + (B.x - A.x) * k / 10, py = A.y + (B.y - A.y) * k / 10;
        var dx = px - cx, dy = py - cy, dl = Math.hypot(dx, dy) || 1;
        var ox = Math.round(px + dx / dl * off), oy = Math.round(py + dy / dl * off);
        if (ox < 0 || oy < 0 || ox >= w || oy >= h) continue;
        outSum += cleanLum[oy * w + ox]; outCnt++;
      }
    }
    var outside = outCnt ? outSum / outCnt : inside - 30;
    if (inside < 60) return 0; // dim rooms: paper can read as mid-grey
    if (inside < outside - 12) return 0;
    // brighter-than-surroundings pages get full credit; equal brightness (white desk) gets partial
    return clamp(0.75 + (inside - outside) / 120, 0.75, 1);
  }

  // ---------------------------------------------------------------- sub-pixel refinement

  /**
   * Re-fits every side of a coarse quad on a higher-resolution copy: samples points along the side,
   * finds the strongest gradient across the side within a small band, fits a line through those points
   * (total least squares) and re-intersects neighbouring sides.
   */
  function refineQuad(img, quadN) {
    var canvas = document.getElementById('ref');
    var info = drawScaled(canvas, img, 1400);
    var w = info.w, h = info.h, n = w * h;
    var data = info.ctx.getImageData(0, 0, w, h).data;
    var lum = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var p = i * 4;
      lum[i] = 0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
    }
    function L(x, y) {
      x = clamp(x | 0, 1, w - 2); y = clamp(y | 0, 1, h - 2);
      var k = y * w + x;
      return (lum[k] * 4 + lum[k - 1] + lum[k + 1] + lum[k - w] + lum[k + w]) / 8;
    }
    var q = quadN.map(function (pt) { return { x: pt.x * (w - 1), y: pt.y * (h - 1) }; });
    var band = Math.max(6, Math.round(Math.max(w, h) / 90));
    var sideLines = [];
    for (var s = 0; s < 4; s++) {
      var A = q[s], B = q[(s + 1) % 4];
      var len = dist(A, B);
      var ux = (B.x - A.x) / len, uy = (B.y - A.y) / len;
      var nx = -uy, ny = ux;
      var pts = [];
      var samples = clamp(Math.round(len / 6), 32, 72);
      // the quad runs clockwise, so (nx, ny) points into the page
      var prof = new Float32Array(band * 2 + 1);
      for (var k = 3; k < samples - 3; k++) {
        var f = k / samples;
        var bx = A.x + (B.x - A.x) * f, by = A.y + (B.y - A.y) * f;
        var bestPos = 0, posO = 0, bestAbs = 0, absO = 0;
        for (var o = -band; o <= band; o++) {
          var x = bx + nx * o, y = by + ny * o;
          if (x < 2 || y < 2 || x > w - 3 || y > h - 3) { prof[o + band] = 0; continue; }
          // signed step: positive when it gets brighter going into the page (desk -> paper)
          var g = L(x + nx * 1.5, y + ny * 1.5) - L(x - nx * 1.5, y - ny * 1.5);
          prof[o + band] = g;
          if (g > bestPos) { bestPos = g; posO = o; }
          if (Math.abs(g) > bestAbs) { bestAbs = Math.abs(g); absO = o; }
        }
        // Prefer the dark-to-bright step of the paper border; that ignores text rows and shadows
        // inside the sheet. Fall back to any strong step for pages on a brighter desk.
        var useO, useG, sign;
        if (bestPos > 14) { useO = posO; useG = bestPos; sign = 1; }
        else if (bestAbs > 18) { useO = absO; useG = bestAbs; sign = prof[absO + band] < 0 ? -1 : 1; }
        else continue;
        // parabolic interpolation of the peak for sub-pixel accuracy
        var sub = 0;
        if (useO > -band && useO < band) {
          var gm = prof[useO - 1 + band] * sign, gp = prof[useO + 1 + band] * sign;
          var den = gm - 2 * useG + gp;
          if (den < -1e-6) sub = clamp(0.5 * (gm - gp) / den, -0.5, 0.5);
        }
        pts.push({ x: bx + nx * (useO + sub), y: by + ny * (useO + sub) });
      }
      if (pts.length < 10) { sideLines.push(null); continue; }
      // total least squares line fit with one round of outlier rejection
      var fit = function (arr) {
        var mx = 0, my = 0;
        for (var a = 0; a < arr.length; a++) { mx += arr[a].x; my += arr[a].y; }
        mx /= arr.length; my /= arr.length;
        var sxx = 0, syy = 0, sxy = 0;
        for (var b = 0; b < arr.length; b++) {
          var dx = arr[b].x - mx, dy = arr[b].y - my;
          sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
        }
        var theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
        var dxl = Math.cos(theta), dyl = Math.sin(theta);
        var c = -dyl, sN = dxl;
        return { c: c, s: sN, rho: c * mx + sN * my };
      };
      var line = fit(pts);
      var kept = pts.filter(function (pt) { return Math.abs(line.c * pt.x + line.s * pt.y - line.rho) < 2.5; });
      if (kept.length >= 8) line = fit(kept);
      sideLines.push(line);
    }
    var out = [];
    for (var c2 = 0; c2 < 4; c2++) {
      var prev = sideLines[(c2 + 3) % 4], cur = sideLines[c2];
      var pt = null;
      if (prev && cur) pt = intersect(prev, cur);
      if (!pt || dist(pt, q[c2]) > Math.max(w, h) * 0.04) pt = q[c2];
      out.push({ x: clamp(pt.x / (w - 1), 0, 1), y: clamp(pt.y / (h - 1), 0, 1) });
    }
    return isConvexQuad(out) ? out : quadN;
  }

  // ---------------------------------------------------------------- detection entry point

  function detectDocument(img, refine) {
    var canvas = document.getElementById('work');
    var info = drawScaled(canvas, img, 320);
    var w = info.w, h = info.h, n = w * h;
    var data = info.ctx.getImageData(0, 0, w, h).data;
    var lum = new Float32Array(n), sat = new Float32Array(n);
    for (var i = 0; i < n; i++) {
      var p = i * 4;
      var r = data[p], g = data[p + 1], b = data[p + 2];
      lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
      var mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
      var mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
      sat[i] = mx - mn;
    }

    var cleanLum = eraseText(lum, w, h, Math.max(2, Math.round(Math.max(w, h) / 85)));
    var cny = cannyEdges(cleanLum, sat, w, h);
    var edgesD = dilate(cny.edges, w, h);

    // Candidates from three independent methods; each is scored against the real edges below.
    var lines = houghLines(cny.edges, cny.gx, cny.gy, w, h);
    var candidates = quadsFromLines(lines, w, h);
    candidates = candidates.concat(componentQuads(edgesD, w, h, 0.2, true, 6));
    candidates = candidates.concat(enclosedQuads(edgesD, w, h));
    candidates = candidates.concat(segmentationQuad(cny.blurLum, sat, w, h));

    var best = null;
    for (var c = 0; c < candidates.length; c++) {
      var sc = scoreQuad(candidates[c], edgesD, w, h);
      if (!sc) continue;
      var pf = paperFactor(sc.quad, cleanLum, w, h);
      if (pf <= 0) continue;
      sc.score *= pf;
      sc.mean *= pf;
      if (!best || sc.score > best.score) best = sc;
    }

    if (!best) {
      return { detected: false, imgWidth: img.width, imgHeight: img.height, corners: null };
    }

    var corners = orderQuad(best.quad).map(function (pt) {
      return { x: clamp(pt.x / (w - 1), 0, 1), y: clamp(pt.y / (h - 1), 0, 1) };
    });
    if (refine) corners = refineQuad(img, corners);

    return { detected: true, imgWidth: img.width, imgHeight: img.height, corners: corners, confidence: best.mean };
  }

  // ---------------------------------------------------------------- warp

  function solveHomography(srcPts, dstPts) {
    var A = [], B = [];
    for (var i = 0; i < 4; i++) {
      var x = srcPts[i].x, y = srcPts[i].y, u = dstPts[i].x, v = dstPts[i].y;
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); B.push(v);
    }
    var n = 8;
    for (var col = 0; col < n; col++) {
      var pivot = col;
      for (var row = col + 1; row < n; row++) {
        if (Math.abs(A[row][col]) > Math.abs(A[pivot][col])) pivot = row;
      }
      var tA = A[col]; A[col] = A[pivot]; A[pivot] = tA;
      var tB = B[col]; B[col] = B[pivot]; B[pivot] = tB;
      var div = A[col][col] || 1e-12;
      for (var j = col; j < n; j++) A[col][j] /= div;
      B[col] /= div;
      for (var r2 = 0; r2 < n; r2++) {
        if (r2 === col) continue;
        var factor = A[r2][col];
        for (var j2 = col; j2 < n; j2++) A[r2][j2] -= factor * A[col][j2];
        B[r2] -= factor * B[col];
      }
    }
    return [B[0], B[1], B[2], B[3], B[4], B[5], B[6], B[7], 1];
  }

  // ---------------------------------------------------------------- filters & adjustments

  function applyFilter(outCanvas, filter) {
    if (!filter || filter === 'original') return;
    var w = outCanvas.width, h = outCanvas.height;
    var ctx = outCanvas.getContext('2d', { willReadFrequently: true });
    var imgData = ctx.getImageData(0, 0, w, h);
    var d = imgData.data;

    if (filter === 'lighten') {
      for (var i2 = 0; i2 < d.length; i2 += 4) {
        d[i2] = Math.min(255, (d[i2] * 1.16 + 18) | 0);
        d[i2 + 1] = Math.min(255, (d[i2 + 1] * 1.16 + 18) | 0);
        d[i2 + 2] = Math.min(255, (d[i2 + 2] * 1.16 + 18) | 0);
      }
      ctx.putImageData(imgData, 0, 0);
      return;
    }

    // 'magic', 'gray' and 'bw': estimate the paper white locally and divide it out. That removes
    // shadows, uneven light and colour casts before any tone curve is applied.
    var bg = estimatePaperWhite(d, w, h);
    var cell = bg.cell, gw = bg.gw, gh = bg.gh, bgR = bg.r, bgG = bg.g, bgB = bg.b;
    for (var yy = 0; yy < h; yy++) {
      var fy = clamp((yy + 0.5) / cell - 0.5, 0, gh - 1), y0 = fy | 0, y1 = Math.min(gh - 1, y0 + 1);
      var ty = fy - y0, ty1 = 1 - ty;
      for (var xx = 0; xx < w; xx++) {
        var fx = clamp((xx + 0.5) / cell - 0.5, 0, gw - 1), x0 = fx | 0, x1 = Math.min(gw - 1, x0 + 1);
        var tx = fx - x0, tx1 = 1 - tx;
        var i00 = y0 * gw + x0, i10 = y0 * gw + x1, i01 = y1 * gw + x0, i11 = y1 * gw + x1;
        var w00 = tx1 * ty1, w10 = tx * ty1, w01 = tx1 * ty, w11 = tx * ty;
        var lr = bgR[i00] * w00 + bgR[i10] * w10 + bgR[i01] * w01 + bgR[i11] * w11;
        var lg = bgG[i00] * w00 + bgG[i10] * w10 + bgG[i01] * w01 + bgG[i11] * w11;
        var lb = bgB[i00] * w00 + bgB[i10] * w10 + bgB[i01] * w01 + bgB[i11] * w11;
        var pp = (yy * w + xx) * 4;
        // 1.0 = paper white
        var r = d[pp] / lr, g = d[pp + 1] / lg, b = d[pp + 2] / lb;
        var lm = 0.299 * r + 0.587 * g + 0.114 * b;
        if (filter === 'bw') {
          // smooth threshold: crisp black text with anti-aliased edges, pure white paper
          var t = clamp((lm - 0.5) / 0.32, 0, 1);
          var v = t * t * (3 - 2 * t);
          d[pp] = d[pp + 1] = d[pp + 2] = (v * 255) | 0;
        } else if (filter === 'gray') {
          var gv = docTone(lm);
          d[pp] = d[pp + 1] = d[pp + 2] = (gv * 255) | 0;
        } else {
          // magic colour: tone-map luminance, keep (and slightly boost) the colour of ink and pictures
          var nl = docTone(lm);
          var k = lm > 0.02 ? nl / lm : 0;
          var sat = 1.25;
          r = nl + (r * k - nl) * sat; g = nl + (g * k - nl) * sat; b = nl + (b * k - nl) * sat;
          d[pp] = clamp((r * 255) | 0, 0, 255);
          d[pp + 1] = clamp((g * 255) | 0, 0, 255);
          d[pp + 2] = clamp((b * 255) | 0, 0, 255);
        }
      }
    }
    // a light unsharp mask makes small print noticeably crisper
    if (filter === 'magic' || filter === 'gray') sharpenData(d, w, h, 0.55);
    ctx.putImageData(imgData, 0, 0);
  }

  /**
   * Document tone curve on paper-normalised luminance (1 = paper white): paper and light noise
   * become pure white, ink gets deeper, mid-tones (photos) keep their gradation.
   */
  function docTone(l) {
    if (l >= 0.9) return 1;
    var t = clamp((l - 0.06) / 0.84, 0, 1);
    return Math.pow(t, 1.35);
  }

  /**
   * Paper-white estimate on a grid: in each cell the mean colour of its brightest 15% of pixels
   * (so text does not darken it), then a max + blur pass so cells covered by pictures or dense
   * print borrow the paper colour from their neighbours.
   */
  function estimatePaperWhite(d, w, h) {
    var cell = Math.max(12, Math.round(Math.max(w, h) / 36));
    var gw = Math.ceil(w / cell), gh = Math.ceil(h / cell), gn = gw * gh;
    var R = new Float32Array(gn), G = new Float32Array(gn), B = new Float32Array(gn), Lc = new Float32Array(gn);
    var hist = new Int32Array(256);
    for (var cy = 0; cy < gh; cy++) {
      for (var cx = 0; cx < gw; cx++) {
        var xa = cx * cell, xb = Math.min(w, xa + cell), ya = cy * cell, yb = Math.min(h, ya + cell);
        hist.fill(0);
        var cnt = 0;
        for (var y = ya; y < yb; y += 2) {
          for (var x = xa; x < xb; x += 2) {
            var p = (y * w + x) * 4;
            hist[(77 * d[p] + 150 * d[p + 1] + 29 * d[p + 2]) >> 8]++;
            cnt++;
          }
        }
        var want = cnt * 0.15, acc = 0, thr = 255;
        for (; thr > 0; thr--) { acc += hist[thr]; if (acc >= want) break; }
        var sr = 0, sg = 0, sb = 0, sn = 0;
        for (var y2 = ya; y2 < yb; y2 += 2) {
          for (var x2 = xa; x2 < xb; x2 += 2) {
            var p2 = (y2 * w + x2) * 4;
            if (((77 * d[p2] + 150 * d[p2 + 1] + 29 * d[p2 + 2]) >> 8) >= thr) {
              sr += d[p2]; sg += d[p2 + 1]; sb += d[p2 + 2]; sn++;
            }
          }
        }
        var gi = cy * gw + cx;
        R[gi] = sr / (sn || 1); G[gi] = sg / (sn || 1); B[gi] = sb / (sn || 1);
        Lc[gi] = 0.299 * R[gi] + 0.587 * G[gi] + 0.114 * B[gi];
      }
    }
    // cells much darker than their brightest neighbour sit on a picture/heavy print: replace them
    var R2 = new Float32Array(gn), G2 = new Float32Array(gn), B2 = new Float32Array(gn);
    for (var y3 = 0; y3 < gh; y3++) {
      for (var x3 = 0; x3 < gw; x3++) {
        var i = y3 * gw + x3, best = i;
        for (var dy = -1; dy <= 1; dy++) {
          for (var dx = -1; dx <= 1; dx++) {
            var yy = y3 + dy, xx = x3 + dx;
            if (yy < 0 || xx < 0 || yy >= gh || xx >= gw) continue;
            var j = yy * gw + xx;
            if (Lc[j] > Lc[best]) best = j;
          }
        }
        var useBest = Lc[i] < Lc[best] * 0.82;
        R2[i] = useBest ? R[best] : R[i]; G2[i] = useBest ? G[best] : G[i]; B2[i] = useBest ? B[best] : B[i];
      }
    }
    // 3x3 blur so the correction has no visible blocks
    var outR = new Float32Array(gn), outG = new Float32Array(gn), outB = new Float32Array(gn);
    for (var y4 = 0; y4 < gh; y4++) {
      for (var x4 = 0; x4 < gw; x4++) {
        var ar = 0, ag = 0, ab = 0, an = 0;
        for (var ey = -1; ey <= 1; ey++) {
          for (var ex = -1; ex <= 1; ex++) {
            var yb2 = y4 + ey, xb2 = x4 + ex;
            if (yb2 < 0 || xb2 < 0 || yb2 >= gh || xb2 >= gw) continue;
            var k = yb2 * gw + xb2;
            ar += R2[k]; ag += G2[k]; ab += B2[k]; an++;
          }
        }
        var o = y4 * gw + x4;
        outR[o] = Math.max(60, ar / an); outG[o] = Math.max(60, ag / an); outB[o] = Math.max(60, ab / an);
      }
    }
    return { cell: cell, gw: gw, gh: gh, r: outR, g: outG, b: outB };
  }

  /** Unsharp mask on RGBA data in place. */
  function sharpenData(d, w, h, amount) {
    var src = new Uint8ClampedArray(d);
    var row = w * 4;
    for (var y = 1; y < h - 1; y++) {
      for (var x = 1; x < w - 1; x++) {
        var i = (y * w + x) * 4;
        for (var ch = 0; ch < 3; ch++) {
          var k = i + ch;
          var blur = (src[k - 4] + src[k + 4] + src[k - row] + src[k + row] + src[k] * 4) / 8;
          d[k] = src[k] + (src[k] - blur) * amount;
        }
      }
    }
  }

  /** adjust = { brightness: -100..100, contrast: -100..100, sharpness: 0..100 } */
  function applyAdjust(canvas, adjust) {
    if (!adjust) return;
    var br = adjust.brightness || 0, ct = adjust.contrast || 0, sh = adjust.sharpness || 0;
    if (!br && !ct && !sh) return;
    var w = canvas.width, h = canvas.height;
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    var imgData = ctx.getImageData(0, 0, w, h);
    var d = imgData.data;

    if (sh > 0) {
      var amount = (sh / 100) * 1.6;
      var src = new Uint8ClampedArray(d);
      for (var y = 1; y < h - 1; y++) {
        for (var x = 1; x < w - 1; x++) {
          var i = (y * w + x) * 4;
          for (var ch = 0; ch < 3; ch++) {
            var k = i + ch;
            var blur = (src[k - 4] + src[k + 4] + src[k - w * 4] + src[k + w * 4] + src[k] * 4) / 8;
            d[k] = src[k] + (src[k] - blur) * amount;
          }
        }
      }
    }

    if (br || ct) {
      var off = br * 1.28;
      var c = ct * 2.55;
      var factor = (259 * (c + 255)) / (255 * (259 - c));
      for (var j = 0; j < d.length; j += 4) {
        d[j] = factor * (d[j] - 128) + 128 + off;
        d[j + 1] = factor * (d[j + 1] - 128) + 128 + off;
        d[j + 2] = factor * (d[j + 2] - 128) + 128 + off;
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }

  function rotateAndEncode(srcCanvas, rotationDeg, quality) {
    var q = quality || 0.9;
    var rot = (((rotationDeg || 0) % 360) + 360) % 360;
    var sw = srcCanvas.width, sh = srcCanvas.height;
    if (rot === 0) {
      return { base64: srcCanvas.toDataURL('image/jpeg', q).split(',')[1], width: sw, height: sh };
    }
    var rCanvas = document.getElementById('filt');
    var rw = (rot === 90 || rot === 270) ? sh : sw;
    var rh = (rot === 90 || rot === 270) ? sw : sh;
    rCanvas.width = rw; rCanvas.height = rh;
    var rCtx = rCanvas.getContext('2d');
    rCtx.translate(rw / 2, rh / 2);
    rCtx.rotate((rot * Math.PI) / 180);
    rCtx.drawImage(srcCanvas, -sw / 2, -sh / 2);
    return { base64: rCanvas.toDataURL('image/jpeg', q).split(',')[1], width: rw, height: rh };
  }

  function warpAndFilter(img, normCorners, filter, rotationDeg, maxOutDim, adjust, quality) {
    var srcCanvas = document.getElementById('src');
    var cap = maxOutDim || 1600;
    var info = drawScaled(srcCanvas, img, Math.max(cap * 1.15, 1500));
    var sw = info.w, sh = info.h;
    var sData = info.ctx.getImageData(0, 0, sw, sh).data;
    var pts = normCorners.map(function (c) { return { x: c.x * (sw - 1), y: c.y * (sh - 1) }; });
    // Pull each corner ~2px towards the centre so no sliver of the desk survives along the page edge.
    var mcx = (pts[0].x + pts[1].x + pts[2].x + pts[3].x) / 4;
    var mcy = (pts[0].y + pts[1].y + pts[2].y + pts[3].y) / 4;
    pts = pts.map(function (p) {
      var dx = mcx - p.x, dy = mcy - p.y, dl = Math.hypot(dx, dy) || 1;
      var inset = Math.min(3, dl * 0.01);
      return { x: p.x + dx / dl * inset, y: p.y + dy / dl * inset };
    });

    var rawW = Math.max(dist(pts[0], pts[1]), dist(pts[3], pts[2]), 200);
    var rawH = Math.max(dist(pts[0], pts[3]), dist(pts[1], pts[2]), 200);
    var outScale = Math.min(1, cap / Math.max(rawW, rawH));
    var dw = Math.max(120, Math.round(rawW * outScale));
    var dh = Math.max(120, Math.round(rawH * outScale));

    var H = solveHomography(
      [{ x: 0, y: 0 }, { x: dw - 1, y: 0 }, { x: dw - 1, y: dh - 1 }, { x: 0, y: dh - 1 }],
      pts
    );
    var outCanvas = document.getElementById('out');
    outCanvas.width = dw; outCanvas.height = dh;
    var oCtx = outCanvas.getContext('2d', { willReadFrequently: true });
    var oImg = oCtx.createImageData(dw, dh);
    var oData = oImg.data;
    var h0 = H[0], h1 = H[1], h2 = H[2], h3 = H[3], h4 = H[4], h5 = H[5], h6 = H[6], h7 = H[7], h8 = H[8];
    for (var y = 0; y < dh; y++) {
      for (var x = 0; x < dw; x++) {
        var den = h6 * x + h7 * y + h8;
        var sx = (h0 * x + h1 * y + h2) / den, sy = (h3 * x + h4 * y + h5) / den;
        var oi = (y * dw + x) * 4;
        var x0 = sx | 0, y0 = sy | 0;
        if (x0 < 0 || y0 < 0 || x0 >= sw - 1 || y0 >= sh - 1) {
          oData[oi] = 255; oData[oi + 1] = 255; oData[oi + 2] = 255; oData[oi + 3] = 255;
          continue;
        }
        var fx = sx - x0, fy = sy - y0, fx1 = 1 - fx, fy1 = 1 - fy;
        var i00 = (y0 * sw + x0) * 4, i10 = i00 + 4, i01 = i00 + sw * 4, i11 = i01 + 4;
        var w00 = fx1 * fy1, w10 = fx * fy1, w01 = fx1 * fy, w11 = fx * fy;
        oData[oi] = (sData[i00] * w00 + sData[i10] * w10 + sData[i01] * w01 + sData[i11] * w11) | 0;
        oData[oi + 1] = (sData[i00 + 1] * w00 + sData[i10 + 1] * w10 + sData[i01 + 1] * w01 + sData[i11 + 1] * w11) | 0;
        oData[oi + 2] = (sData[i00 + 2] * w00 + sData[i10 + 2] * w10 + sData[i01 + 2] * w01 + sData[i11 + 2] * w11) | 0;
        oData[oi + 3] = 255;
      }
    }
    oCtx.putImageData(oImg, 0, 0);
    applyFilter(outCanvas, filter);
    applyAdjust(outCanvas, adjust);
    return rotateAndEncode(outCanvas, rotationDeg, quality);
  }

  function filterOnly(img, filter, rotationDeg, adjust, quality) {
    var outCanvas = document.getElementById('out');
    drawScaled(outCanvas, img, 2600);
    applyFilter(outCanvas, filter);
    applyAdjust(outCanvas, adjust);
    return rotateAndEncode(outCanvas, rotationDeg, quality);
  }

  // Commands are processed one at a time so live-preview detections never interleave with a warp.
  var queue = Promise.resolve();

  async function run(cmd) {
    try {
      var img = await loadImage('data:image/jpeg;base64,' + cmd.base64);
      if (cmd.type === 'detect') {
        var res = detectDocument(img, Boolean(cmd.refine));
        post({
          type: 'detect_result', id: cmd.id, detected: res.detected, corners: res.corners,
          imgWidth: res.imgWidth, imgHeight: res.imgHeight, confidence: res.confidence || 0
        });
      } else if (cmd.type === 'warp') {
        var warped = warpAndFilter(img, cmd.corners, cmd.filter || 'magic', cmd.rotation || 0,
          cmd.maxOutDim || 1600, cmd.adjust, cmd.jpegQuality);
        post({ type: 'warp_result', id: cmd.id, base64: warped.base64, width: warped.width, height: warped.height });
      } else if (cmd.type === 'filter') {
        var filtered = filterOnly(img, cmd.filter || 'magic', cmd.rotation || 0, cmd.adjust, cmd.jpegQuality);
        post({ type: 'filter_result', id: cmd.id, base64: filtered.base64, width: filtered.width, height: filtered.height });
      }
    } catch (err) {
      post({ type: 'error', id: cmd.id, message: String((err && err.message) || err) });
    }
  }

  window.handleScannerCommand = function (cmd) {
    queue = queue.then(function () { return run(cmd); });
  };

  post({ type: 'ready' });
})();
</script>
</body>
</html>`;
