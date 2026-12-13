/**
 * Headless HTML5 Canvas engine for CamScanner-grade:
 * 1) Real-time document page-edge detection (dual-cue: adaptive paper segmentation + Sobel border projection)
 * 2) 4-point perspective warp (inverse homography) + rotation
 * 3) CamScanner filters: Original, Magic Color (local shadow removal), Lighten, B&W, Grayscale
 */
export const PAGE_DETECTOR_HTML = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:0;background:transparent;">
<canvas id="work"></canvas>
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

  function otsuThreshold(hist, total) {
    var sum = 0;
    for (var i = 0; i < 256; i++) sum += i * hist[i];
    var sumB = 0, wB = 0, wF = 0, maxVar = -1, threshold = 128;
    for (var t = 0; t < 256; t++) {
      wB += hist[t];
      if (wB === 0) continue;
      wF = total - wB;
      if (wF === 0) break;
      sumB += t * hist[t];
      var mB = sumB / wB;
      var mF = (sum - sumB) / wF;
      var diff = mB - mF;
      var between = wB * wF * diff * diff;
      if (between > maxVar) {
        maxVar = between;
        threshold = t;
      }
    }
    return threshold;
  }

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
      var p0 = pts[i];
      var p1 = pts[(i + 1) % 4];
      var p2 = pts[(i + 2) % 4];
      var cross = (p1.x - p0.x) * (p2.y - p1.y) - (p1.y - p0.y) * (p2.x - p1.x);
      if (Math.abs(cross) < 1e-3) return false;
      var s = cross > 0 ? 1 : -1;
      if (sign === 0) sign = s;
      else if (sign !== s) return false;
    }
    return true;
  }

  function dist(a, b) {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function drawOriented(canvas, img, maxDim, expectPortrait) {
    var needRotate = Boolean(expectPortrait && img.width > img.height);
    var rawW = needRotate ? img.height : img.width;
    var rawH = needRotate ? img.width : img.height;
    var scale = Math.min(1, maxDim / Math.max(rawW, rawH));
    var w = Math.max(32, Math.round(rawW * scale));
    var h = Math.max(32, Math.round(rawH * scale));
    canvas.width = w;
    canvas.height = h;
    var ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.save();
    if (needRotate) {
      ctx.translate(w, 0);
      ctx.rotate(Math.PI / 2);
      ctx.drawImage(img, 0, 0, h, w);
    } else {
      ctx.drawImage(img, 0, 0, w, h);
    }
    ctx.restore();
    return { w: w, h: h, ctx: ctx };
  }

  function detectBySobelLines(blur, w, h) {
    // Compute Sobel gradient magnitude
    var gxRow = new Float32Array(h);
    var gyCol = new Float32Array(w);
    for (var y = 2; y < h - 2; y++) {
      for (var x = 2; x < w - 2; x++) {
        var i = y * w + x;
        var gx =
          -blur[i - w - 1] + blur[i - w + 1] +
          -2 * blur[i - 1] + 2 * blur[i + 1] +
          -blur[i + w - 1] + blur[i + w + 1];
        var gy =
          -blur[i - w - 1] - 2 * blur[i - w] - blur[i - w + 1] +
          blur[i + w - 1] + 2 * blur[i + w] + blur[i + w + 1];
        var agx = Math.abs(gx);
        var agy = Math.abs(gy);
        if (agy > 45) gxRow[y] += agy;
        if (agx > 45) gyCol[x] += agx;
      }
    }

    function findPeak(arr, start, end) {
      var bestIdx = -1, bestVal = 0, sum = 0, cnt = 0;
      for (var k = start; k < end; k++) {
        sum += arr[k];
        cnt++;
        if (arr[k] > bestVal) {
          bestVal = arr[k];
          bestIdx = k;
        }
      }
      var mean = cnt > 0 ? sum / cnt : 0;
      if (bestVal < mean * 2.1 || bestVal < 900) return -1;
      return bestIdx;
    }

    var top = findPeak(gxRow, Math.floor(h * 0.03), Math.floor(h * 0.42));
    var bottom = findPeak(gxRow, Math.floor(h * 0.58), Math.floor(h * 0.97));
    var left = findPeak(gyCol, Math.floor(w * 0.03), Math.floor(w * 0.42));
    var right = findPeak(gyCol, Math.floor(w * 0.58), Math.floor(w * 0.97));

    if (top < 0 || bottom < 0 || left < 0 || right < 0) return null;
    if ((right - left) < w * 0.28 || (bottom - top) < h * 0.28) return null;

    return [
      { x: left / (w - 1), y: top / (h - 1) },
      { x: right / (w - 1), y: top / (h - 1) },
      { x: right / (w - 1), y: bottom / (h - 1) },
      { x: left / (w - 1), y: bottom / (h - 1) }
    ];
  }

  function detectDocument(img, expectPortrait) {
    var canvas = document.getElementById('work');
    var info = drawOriented(canvas, img, 180, expectPortrait);
    var w = info.w, h = info.h;
    var data = info.ctx.getImageData(0, 0, w, h).data;

    var n = w * h;
    var lum = new Uint8Array(n);
    var sat = new Uint8Array(n);
    var hist = new Int32Array(256);

    for (var i = 0; i < n; i++) {
      var p = i * 4;
      var r = data[p], g = data[p + 1], b = data[p + 2];
      var l = (77 * r + 150 * g + 29 * b) >> 8;
      var mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
      var mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
      lum[i] = l;
      sat[i] = mx - mn;
      hist[l]++;
    }

    // 3x3 box blur
    var blur = new Uint8Array(n);
    for (var y = 1; y < h - 1; y++) {
      for (var x = 1; x < w - 1; x++) {
        var idx = y * w + x;
        var s =
          lum[idx - w - 1] + lum[idx - w] + lum[idx - w + 1] +
          lum[idx - 1] + lum[idx] + lum[idx + 1] +
          lum[idx + w - 1] + lum[idx + w] + lum[idx + w + 1];
        blur[idx] = (s / 9) | 0;
      }
    }

    var otsu = otsuThreshold(hist, n);
    // Compute 20th percentile to know how dark the background is
    var acc = 0, p20 = 60, p80 = 200;
    for (var t = 0; t < 256; t++) {
      acc += hist[t];
      if (acc >= n * 0.20 && p20 === 60) p20 = t;
      if (acc >= n * 0.80) { p80 = t; break; }
    }

    // Only use brightness segmentation if there's meaningful contrast between paper & background
    if (p80 - p20 >= 22) {
      var thresh = Math.max(65, Math.min(220, otsu));
      var mask = new Uint8Array(n);
      for (var i = 0; i < n; i++) {
        if (blur[i] >= thresh && sat[i] < 125) {
          mask[i] = 1;
        }
      }

      function morph(src, dilate) {
        var dst = new Uint8Array(n);
        for (var y = 1; y < h - 1; y++) {
          for (var x = 1; x < w - 1; x++) {
            var k = y * w + x;
            if (dilate) {
              dst[k] = (
                src[k] | src[k - 1] | src[k + 1] |
                src[k - w] | src[k + w] |
                src[k - w - 1] | src[k - w + 1] |
                src[k + w - 1] | src[k + w + 1]
              ) ? 1 : 0;
            } else {
              dst[k] = (
                src[k] & src[k - 1] & src[k + 1] &
                src[k - w] & src[k + w]
              ) ? 1 : 0;
            }
          }
        }
        return dst;
      }

      mask = morph(mask, true);
      mask = morph(mask, true);
      mask = morph(mask, false);

      var visited = new Uint8Array(n);
      var queue = new Int32Array(n);
      var bestPixels = null;
      var bestCount = 0;

      for (var i = 0; i < n; i++) {
        if (mask[i] === 0 || visited[i] === 1) continue;
        var head = 0, tail = 0;
        queue[tail++] = i;
        visited[i] = 1;
        while (head < tail) {
          var cur = queue[head++];
          var cx = cur % w;
          var cy = (cur / w) | 0;
          if (cx > 0 && mask[cur - 1] && !visited[cur - 1]) { visited[cur - 1] = 1; queue[tail++] = cur - 1; }
          if (cx < w - 1 && mask[cur + 1] && !visited[cur + 1]) { visited[cur + 1] = 1; queue[tail++] = cur + 1; }
          if (cy > 0 && mask[cur - w] && !visited[cur - w]) { visited[cur - w] = 1; queue[tail++] = cur - w; }
          if (cy < h - 1 && mask[cur + w] && !visited[cur + w]) { visited[cur + w] = 1; queue[tail++] = cur + w; }
        }
        if (tail > bestCount) {
          bestCount = tail;
          bestPixels = queue.slice(0, tail);
        }
      }

      var areaRatio = bestCount / n;
      if (bestPixels && areaRatio >= 0.08 && areaRatio <= 0.96) {
        var tl = { x: w, y: h }, tr = { x: 0, y: h }, br = { x: 0, y: 0 }, bl = { x: w, y: 0 };
        var minSum = 1e9, maxSum = -1e9, maxDiff = -1e9, minDiff = 1e9;
        for (var k = 0; k < bestPixels.length; k++) {
          var idx = bestPixels[k];
          var px = idx % w;
          var py = (idx / w) | 0;
          var sum = px + py;
          var diff = px - py;
          if (sum < minSum) { minSum = sum; tl = { x: px, y: py }; }
          if (sum > maxSum) { maxSum = sum; br = { x: px, y: py }; }
          if (diff > maxDiff) { maxDiff = diff; tr = { x: px, y: py }; }
          if (diff < minDiff) { minDiff = diff; bl = { x: px, y: py }; }
        }

        var quad = [tl, tr, br, bl];
        if (isConvexQuad(quad)) {
          var qArea = polyArea(quad);
          var minSide = Math.min(dist(tl, tr), dist(tr, br), dist(br, bl), dist(bl, tl));
          var fillRatio = qArea > 0 ? bestCount / qArea : 0;
          if (minSide >= Math.min(w, h) * 0.14 && fillRatio >= 0.46 && fillRatio <= 1.3) {
            return {
              detected: true,
              imgWidth: img.width,
              imgHeight: img.height,
              corners: quad.map(function (pt) {
                return {
                  x: Math.max(0.01, Math.min(0.99, pt.x / (w - 1))),
                  y: Math.max(0.01, Math.min(0.99, pt.y / (h - 1)))
                };
              })
            };
          }
        }
      }
    }

    // Strategy B: Sobel border-line projection fallback (works on light desks too)
    var sobelQuad = detectBySobelLines(blur, w, h);
    if (sobelQuad) {
      return {
        detected: true,
        imgWidth: img.width,
        imgHeight: img.height,
        corners: sobelQuad
      };
    }

    return { detected: false, imgWidth: img.width, imgHeight: img.height, corners: null };
  }

  function solveHomography(srcPts, dstPts) {
    var A = [];
    var B = [];
    for (var i = 0; i < 4; i++) {
      var x = srcPts[i].x, y = srcPts[i].y;
      var u = dstPts[i].x, v = dstPts[i].y;
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
      B.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
      B.push(v);
    }
    var n = 8;
    for (var col = 0; col < n; col++) {
      var pivot = col;
      for (var row = col + 1; row < n; row++) {
        if (Math.abs(A[row][col]) > Math.abs(A[pivot][col])) pivot = row;
      }
      var tmpA = A[col]; A[col] = A[pivot]; A[pivot] = tmpA;
      var tmpB = B[col]; B[col] = B[pivot]; B[pivot] = tmpB;

      var div = A[col][col] || 1e-12;
      for (var j = col; j < n; j++) A[col][j] /= div;
      B[col] /= div;

      for (var row = 0; row < n; row++) {
        if (row === col) continue;
        var factor = A[row][col];
        for (var j = col; j < n; j++) A[row][j] -= factor * A[col][j];
        B[row] -= factor * B[col];
      }
    }
    return [B[0], B[1], B[2], B[3], B[4], B[5], B[6], B[7], 1];
  }

  /**
   * CamScanner-style local background illumination estimation & filter pass.
   * Removes uneven shadows so white paper becomes crisp pure white while ink stays sharp.
   */
  function applyFilter(outCanvas, filter) {
    if (!filter || filter === 'original') return;
    var w = outCanvas.width;
    var h = outCanvas.height;
    var ctx = outCanvas.getContext('2d', { willReadFrequently: true });
    var imgData = ctx.getImageData(0, 0, w, h);
    var d = imgData.data;

    if (filter === 'gray') {
      for (var i = 0; i < d.length; i += 4) {
        var l = (77 * d[i] + 150 * d[i + 1] + 29 * d[i + 2]) >> 8;
        l = Math.max(0, Math.min(255, ((l - 128) * 1.15 + 135) | 0));
        d[i] = d[i + 1] = d[i + 2] = l;
      }
      ctx.putImageData(imgData, 0, 0);
      return;
    }

    if (filter === 'lighten') {
      for (var i = 0; i < d.length; i += 4) {
        d[i] = Math.min(255, (d[i] * 1.16 + 18) | 0);
        d[i + 1] = Math.min(255, (d[i + 1] * 1.16 + 18) | 0);
        d[i + 2] = Math.min(255, (d[i + 2] * 1.16 + 18) | 0);
      }
      ctx.putImageData(imgData, 0, 0);
      return;
    }

    // For 'magic' and 'bw': compute smooth local paper-white background map
    var bw = Math.max(24, Math.round(w / 24));
    var bh = Math.max(24, Math.round(h / 24));
    var bgCanvas = document.getElementById('filt');
    bgCanvas.width = bw;
    bgCanvas.height = bh;
    var bCtx = bgCanvas.getContext('2d', { willReadFrequently: true });
    bCtx.drawImage(outCanvas, 0, 0, bw, bh);
    var bData = bCtx.getImageData(0, 0, bw, bh).data;

    // 3x3 max-dilate on coarse background map so dark text is ignored when estimating paper white
    var bgR = new Float32Array(bw * bh);
    var bgG = new Float32Array(bw * bh);
    var bgB = new Float32Array(bw * bh);
    for (var y = 0; y < bh; y++) {
      for (var x = 0; x < bw; x++) {
        var mr = 0, mg = 0, mb = 0;
        for (var dy = -1; dy <= 1; dy++) {
          var ny = Math.max(0, Math.min(bh - 1, y + dy));
          for (var dx = -1; dx <= 1; dx++) {
            var nx = Math.max(0, Math.min(bw - 1, x + dx));
            var p = (ny * bw + nx) * 4;
            if (bData[p] > mr) mr = bData[p];
            if (bData[p + 1] > mg) mg = bData[p + 1];
            if (bData[p + 2] > mb) mb = bData[p + 2];
          }
        }
        var idx = y * bw + x;
        bgR[idx] = Math.max(85, mr);
        bgG[idx] = Math.max(85, mg);
        bgB[idx] = Math.max(85, mb);
      }
    }

    var sxScale = (bw - 1) / Math.max(1, w - 1);
    var syScale = (bh - 1) / Math.max(1, h - 1);

    for (var y = 0; y < h; y++) {
      var fy = y * syScale;
      var y0 = fy | 0;
      var y1 = Math.min(bh - 1, y0 + 1);
      var ty = fy - y0;
      var ty1 = 1 - ty;

      for (var x = 0; x < w; x++) {
        var fx = x * sxScale;
        var x0 = fx | 0;
        var x1 = Math.min(bw - 1, x0 + 1);
        var tx = fx - x0;
        var tx1 = 1 - tx;

        var i00 = y0 * bw + x0, i10 = y0 * bw + x1;
        var i01 = y1 * bw + x0, i11 = y1 * bw + x1;
        var w00 = tx1 * ty1, w10 = tx * ty1, w01 = tx1 * ty, w11 = tx * ty;

        var lr = bgR[i00] * w00 + bgR[i10] * w10 + bgR[i01] * w01 + bgR[i11] * w11;
        var lg = bgG[i00] * w00 + bgG[i10] * w10 + bgG[i01] * w01 + bgG[i11] * w11;
        var lb = bgB[i00] * w00 + bgB[i10] * w10 + bgB[i01] * w01 + bgB[i11] * w11;

        var p = (y * w + x) * 4;
        // White-balance divide: removes shadows cleanly
        var r = (d[p] / lr) * 255;
        var g = (d[p + 1] / lg) * 255;
        var b = (d[p + 2] / lb) * 255;

        if (filter === 'bw') {
          var l = 0.299 * r + 0.587 * g + 0.114 * b;
          // Crisp adaptive B&W curve
          var v = l > 205 ? 255 : l < 120 ? Math.max(0, l * 0.45) : ((l - 120) / 85) * 255;
          v = Math.max(0, Math.min(255, v | 0));
          d[p] = d[p + 1] = d[p + 2] = v;
        } else {
          // Magic Color: push near-white paper to pure white while boosting ink/color contrast
          var l = 0.299 * r + 0.587 * g + 0.114 * b;
          if (l > 224) {
            r = Math.min(255, r + (255 - r) * 0.85);
            g = Math.min(255, g + (255 - g) * 0.85);
            b = Math.min(255, b + (255 - b) * 0.85);
          } else {
            r = (r - 128) * 1.24 + 132;
            g = (g - 128) * 1.24 + 132;
            b = (b - 128) * 1.24 + 132;
          }
          d[p] = Math.max(0, Math.min(255, r | 0));
          d[p + 1] = Math.max(0, Math.min(255, g | 0));
          d[p + 2] = Math.max(0, Math.min(255, b | 0));
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
  }

  function warpAndFilter(img, normCorners, filter, rotationDeg, maxOutDim) {
    var srcCanvas = document.getElementById('src');
    var info = drawOriented(srcCanvas, img, 1500, false);
    var sw = info.w, sh = info.h;
    var sData = info.ctx.getImageData(0, 0, sw, sh).data;

    var pts = normCorners.map(function (c) {
      return { x: c.x * (sw - 1), y: c.y * (sh - 1) };
    });

    var topW = dist(pts[0], pts[1]);
    var botW = dist(pts[3], pts[2]);
    var leftH = dist(pts[0], pts[3]);
    var rightH = dist(pts[1], pts[2]);

    var rawW = Math.max(topW, botW, 200);
    var rawH = Math.max(leftH, rightH, 200);
    var cap = maxOutDim || 1300;
    var outScale = Math.min(1, cap / Math.max(rawW, rawH));
    var dw = Math.max(120, Math.round(rawW * outScale));
    var dh = Math.max(120, Math.round(rawH * outScale));

    var dstRect = [
      { x: 0, y: 0 },
      { x: dw - 1, y: 0 },
      { x: dw - 1, y: dh - 1 },
      { x: 0, y: dh - 1 }
    ];

    var H = solveHomography(dstRect, pts);
    var outCanvas = document.getElementById('out');
    outCanvas.width = dw;
    outCanvas.height = dh;
    var oCtx = outCanvas.getContext('2d');
    var oImg = oCtx.createImageData(dw, dh);
    var oData = oImg.data;

    var h0 = H[0], h1 = H[1], h2 = H[2];
    var h3 = H[3], h4 = H[4], h5 = H[5];
    var h6 = H[6], h7 = H[7], h8 = H[8];

    for (var y = 0; y < dh; y++) {
      for (var x = 0; x < dw; x++) {
        var denom = h6 * x + h7 * y + h8;
        var sx = (h0 * x + h1 * y + h2) / denom;
        var sy = (h3 * x + h4 * y + h5) / denom;

        var oi = (y * dw + x) * 4;
        var x0 = sx | 0;
        var y0 = sy | 0;
        if (x0 < 0 || y0 < 0 || x0 >= sw - 1 || y0 >= sh - 1) {
          oData[oi] = 255; oData[oi + 1] = 255; oData[oi + 2] = 255; oData[oi + 3] = 255;
          continue;
        }
        var fx = sx - x0;
        var fy = sy - y0;
        var fx1 = 1 - fx;
        var fy1 = 1 - fy;

        var i00 = (y0 * sw + x0) * 4;
        var i10 = i00 + 4;
        var i01 = i00 + sw * 4;
        var i11 = i01 + 4;

        var w00 = fx1 * fy1, w10 = fx * fy1, w01 = fx1 * fy, w11 = fx * fy;
        oData[oi] = (sData[i00] * w00 + sData[i10] * w10 + sData[i01] * w01 + sData[i11] * w11) | 0;
        oData[oi + 1] = (sData[i00 + 1] * w00 + sData[i10 + 1] * w10 + sData[i01 + 1] * w01 + sData[i11 + 1] * w11) | 0;
        oData[oi + 2] = (sData[i00 + 2] * w00 + sData[i10 + 2] * w10 + sData[i01 + 2] * w01 + sData[i11 + 2] * w11) | 0;
        oData[oi + 3] = 255;
      }
    }

    oCtx.putImageData(oImg, 0, 0);
    applyFilter(outCanvas, filter);

    var rot = ((rotationDeg || 0) % 360 + 360) % 360;
    if (rot !== 0) {
      var rCanvas = document.getElementById('filt');
      var rw = (rot === 90 || rot === 270) ? dh : dw;
      var rh = (rot === 90 || rot === 270) ? dw : dh;
      rCanvas.width = rw;
      rCanvas.height = rh;
      var rCtx = rCanvas.getContext('2d');
      rCtx.translate(rw / 2, rh / 2);
      rCtx.rotate((rot * Math.PI) / 180);
      rCtx.drawImage(outCanvas, -dw / 2, -dh / 2);
      return rCanvas.toDataURL('image/jpeg', 0.9).split(',')[1];
    }

    return outCanvas.toDataURL('image/jpeg', 0.9).split(',')[1];
  }

  function filterOnly(img, filter, rotationDeg) {
    var outCanvas = document.getElementById('out');
    var info = drawOriented(outCanvas, img, 1300, false);
    applyFilter(outCanvas, filter);
    var rot = ((rotationDeg || 0) % 360 + 360) % 360;
    if (rot !== 0) {
      var rCanvas = document.getElementById('filt');
      var rw = (rot === 90 || rot === 270) ? info.h : info.w;
      var rh = (rot === 90 || rot === 270) ? info.w : info.h;
      rCanvas.width = rw;
      rCanvas.height = rh;
      var rCtx = rCanvas.getContext('2d');
      rCtx.translate(rw / 2, rh / 2);
      rCtx.rotate((rot * Math.PI) / 180);
      rCtx.drawImage(outCanvas, -info.w / 2, -info.h / 2);
      return rCanvas.toDataURL('image/jpeg', 0.9).split(',')[1];
    }
    return outCanvas.toDataURL('image/jpeg', 0.9).split(',')[1];
  }

  window.handleScannerCommand = async function (cmd) {
    try {
      var img = await loadImage('data:image/jpeg;base64,' + cmd.base64);
      if (cmd.type === 'detect') {
        var res = detectDocument(img, Boolean(cmd.expectPortrait));
        post({
          type: 'detect_result',
          id: cmd.id,
          detected: res.detected,
          corners: res.corners,
          imgWidth: res.imgWidth,
          imgHeight: res.imgHeight
        });
      } else if (cmd.type === 'warp') {
        var warpedBase64 = warpAndFilter(img, cmd.corners, cmd.filter || 'magic', cmd.rotation || 0, cmd.maxOutDim || 1300);
        post({ type: 'warp_result', id: cmd.id, base64: warpedBase64 });
      } else if (cmd.type === 'filter') {
        var filtBase64 = filterOnly(img, cmd.filter || 'magic', cmd.rotation || 0);
        post({ type: 'filter_result', id: cmd.id, base64: filtBase64 });
      }
    } catch (err) {
      post({ type: 'error', id: cmd.id, message: String(err && err.message || err) });
    }
  };

  post({ type: 'ready' });
})();
</script>
</body>
</html>`;
