/** Point normalised to the image: 0..1 on both axes. */
export interface Point {
  x: number;
  y: number;
}

export const FULL_CORNERS: Point[] = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];

export const DEFAULT_CORNERS: Point[] = [
  { x: 0.08, y: 0.1 },
  { x: 0.92, y: 0.1 },
  { x: 0.92, y: 0.9 },
  { x: 0.08, y: 0.9 },
];

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** True when the 4 points form a convex, non-degenerate quad (in either winding). */
export function isValidQuad(q: Point[], aspect = 1): boolean {
  if (q.length !== 4) return false;
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const p0 = q[i];
    const p1 = q[(i + 1) % 4];
    const p2 = q[(i + 2) % 4];
    // scale x by aspect so the test happens in real pixel proportions
    const cross =
      (p1.x - p0.x) * aspect * (p2.y - p1.y) - (p1.y - p0.y) * (p2.x - p1.x) * aspect;
    if (Math.abs(cross) < 1e-4) return false;
    const s = cross > 0 ? 1 : -1;
    if (sign === 0) sign = s;
    else if (sign !== s) return false;
  }
  return true;
}

export function maxCornerDelta(a: Point[] | null, b: Point[] | null): number {
  if (!a || !b || a.length !== 4 || b.length !== 4) return Infinity;
  let m = 0;
  for (let i = 0; i < 4; i++) {
    m = Math.max(m, Math.abs(a[i].x - b[i].x), Math.abs(a[i].y - b[i].y));
  }
  return m;
}

export function blendQuads(prev: Point[], next: Point[], t: number): Point[] {
  return prev.map((p, i) => ({ x: p.x + (next[i].x - p.x) * t, y: p.y + (next[i].y - p.y) * t }));
}

/**
 * Maps a quad normalised to a photo onto the camera preview. The preview shows the photo either
 * scaled to cover the view (centre-cropped) or fitted inside it (letterboxed), depending on how the
 * camera view scales its stream. Returns pixel coordinates in the preview view.
 */
export function photoToPreview(
  quad: Point[],
  photoAspect: number, // width / height
  viewW: number,
  viewH: number,
  scaleMode: 'cover' | 'contain' = 'cover'
): { x: number; y: number }[] {
  const viewAspect = viewW / viewH;
  let drawW: number;
  let drawH: number;
  const fitHeight = scaleMode === 'cover' ? photoAspect > viewAspect : photoAspect <= viewAspect;
  if (fitHeight) {
    drawH = viewH;
    drawW = viewH * photoAspect;
  } else {
    drawW = viewW;
    drawH = viewW / photoAspect;
  }
  const offX = (viewW - drawW) / 2;
  const offY = (viewH - drawH) / 2;
  return quad.map((p) => ({ x: offX + p.x * drawW, y: offY + p.y * drawH }));
}
