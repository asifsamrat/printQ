import React, { useMemo, useRef, useState } from 'react';
import { Image, LayoutChangeEvent, StyleSheet, View } from 'react-native';
import { colors } from '../../theme/theme';
import { Point, clamp01, isValidQuad } from './geometry';

interface CropEditorProps {
  imageUri: string;
  /** width / height of the image */
  aspect: number;
  corners: Point[];
  onChange: (corners: Point[]) => void;
}

const LOUPE = 112;
const ZOOM = 2.4;
const INVALID = '#EF4444';

/** Thin straight segments forming the quad outline (pixel space). */
export function QuadLines({
  points,
  color,
  strokeWidth = 2.5,
}: {
  points: { x: number; y: number }[];
  color: string;
  strokeWidth?: number;
}) {
  if (points.length !== 4) return null;
  return (
    <>
      {points.map((a, idx) => {
        const b = points[(idx + 1) % 4];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const length = Math.hypot(dx, dy);
        return (
          <View
            key={idx}
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: (a.x + b.x) / 2 - length / 2,
              top: (a.y + b.y) / 2 - strokeWidth / 2,
              width: length,
              height: strokeWidth,
              backgroundColor: color,
              borderRadius: strokeWidth / 2,
              transform: [{ rotate: `${Math.atan2(dy, dx)}rad` }],
            }}
          />
        );
      })}
    </>
  );
}

/** A touch target that reports drag deltas in pixels, using the View's own responder props. */
function DragHandle({
  x,
  y,
  angle,
  kind,
  color,
  onStart,
  onMove,
  onEnd,
}: {
  x: number;
  y: number;
  angle?: number;
  kind: 'corner' | 'edge';
  color: string;
  onStart: () => void;
  onMove: (dx: number, dy: number) => void;
  onEnd: () => void;
}) {
  const start = useRef({ x: 0, y: 0 });
  const size = kind === 'corner' ? 48 : 40;
  return (
    <View
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => {
        start.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
        onStart();
      }}
      onResponderMove={(e) => onMove(e.nativeEvent.pageX - start.current.x, e.nativeEvent.pageY - start.current.y)}
      onResponderRelease={onEnd}
      onResponderTerminate={onEnd}
      hitSlop={6}
      style={[styles.handleTouch, { left: x - size / 2, top: y - size / 2, width: size, height: size }]}
    >
      {kind === 'corner' ? (
        <View style={[styles.cornerDot, { borderColor: color }]} />
      ) : (
        <View
          style={[
            styles.edgePill,
            { backgroundColor: color, transform: [{ rotate: `${angle ?? 0}rad` }] },
          ]}
        />
      )}
    </View>
  );
}

/**
 * Crop screen editor: drag the 4 corners, or an edge midpoint to slide a whole side.
 * While dragging, a magnifier shows the area under the finger for precise alignment.
 */
export function CropEditor({ imageUri, aspect, corners, onChange }: CropEditorProps) {
  const [area, setArea] = useState({ w: 0, h: 0 });
  const [focus, setFocus] = useState<{ x: number; y: number } | null>(null);
  // corners when the current drag began; every move is applied relative to this snapshot
  const startRef = useRef<Point[]>(corners);

  const box = useMemo(() => {
    if (area.w <= 0 || area.h <= 0) return { w: 0, h: 0 };
    const a = aspect > 0 ? aspect : 0.75;
    let w = area.w;
    let h = w / a;
    if (h > area.h) {
      h = area.h;
      w = h * a;
    }
    return { w, h };
  }, [area, aspect]);

  const valid = isValidQuad(corners, aspect);
  const lineColor = valid ? colors.primary : INVALID;
  const px = corners.map((c) => ({ x: c.x * box.w, y: c.y * box.h }));

  const onAreaLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setArea({ w: width, h: height });
  };

  const beginDrag = () => {
    startRef.current = corners;
  };
  const endDrag = () => setFocus(null);

  const moveCorner = (idx: number, dx: number, dy: number) => {
    if (box.w <= 0) return;
    const s = startRef.current[idx];
    const next = { x: clamp01(s.x + dx / box.w), y: clamp01(s.y + dy / box.h) };
    const out = startRef.current.slice();
    out[idx] = next;
    onChange(out);
    setFocus({ x: next.x * box.w, y: next.y * box.h });
  };

  const moveEdge = (idx: number, dx: number, dy: number) => {
    if (box.w <= 0) return;
    const j = (idx + 1) % 4;
    const a = startRef.current[idx];
    const b = startRef.current[j];
    // move only across the edge (along its normal), like sliding a ruler
    const ex = (b.x - a.x) * box.w;
    const ey = (b.y - a.y) * box.h;
    const len = Math.hypot(ex, ey) || 1;
    const nx = -ey / len;
    const ny = ex / len;
    const along = dx * nx + dy * ny;
    const mx = (along * nx) / box.w;
    const my = (along * ny) / box.h;
    const out = startRef.current.slice();
    out[idx] = { x: clamp01(a.x + mx), y: clamp01(a.y + my) };
    out[j] = { x: clamp01(b.x + mx), y: clamp01(b.y + my) };
    onChange(out);
    setFocus({
      x: ((out[idx].x + out[j].x) / 2) * box.w,
      y: ((out[idx].y + out[j].y) / 2) * box.h,
    });
  };

  // Loupe sits in the corner farthest from the finger
  const loupeOnRight = focus ? focus.x < box.w / 2 : false;

  return (
    <View style={styles.area} onLayout={onAreaLayout}>
      {box.w > 0 && (
        <View style={{ width: box.w, height: box.h }}>
          <Image source={{ uri: imageUri }} style={styles.image} resizeMode="stretch" />
          {/* dim everything outside the page a little so the selection reads clearly */}
          <View style={[StyleSheet.absoluteFill, styles.dim]} pointerEvents="none" />
          <QuadLines points={px} color={lineColor} />

          {px.map((p, idx) => {
            const q = px[(idx + 1) % 4];
            return (
              <DragHandle
                key={`e${idx}`}
                kind="edge"
                x={(p.x + q.x) / 2}
                y={(p.y + q.y) / 2}
                angle={Math.atan2(q.y - p.y, q.x - p.x)}
                color={lineColor}
                onStart={beginDrag}
                onMove={(dx, dy) => moveEdge(idx, dx, dy)}
                onEnd={endDrag}
              />
            );
          })}
          {px.map((p, idx) => (
            <DragHandle
              key={`c${idx}`}
              kind="corner"
              x={p.x}
              y={p.y}
              color={lineColor}
              onStart={beginDrag}
              onMove={(dx, dy) => moveCorner(idx, dx, dy)}
              onEnd={endDrag}
            />
          ))}

          {focus && (
            <View
              pointerEvents="none"
              style={[styles.loupe, loupeOnRight ? { right: 4 } : { left: 4 }]}
            >
              <Image
                source={{ uri: imageUri }}
                resizeMode="stretch"
                style={{
                  position: 'absolute',
                  width: box.w * ZOOM,
                  height: box.h * ZOOM,
                  left: LOUPE / 2 - focus.x * ZOOM,
                  top: LOUPE / 2 - focus.y * ZOOM,
                }}
              />
              <View style={styles.crossH} />
              <View style={styles.crossV} />
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  area: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  dim: {
    backgroundColor: 'rgba(0,0,0,0.08)',
  },
  handleTouch: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cornerDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(255,255,255,0.95)',
    borderWidth: 3,
    elevation: 4,
  },
  edgePill: {
    width: 26,
    height: 8,
    borderRadius: 4,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  loupe: {
    position: 'absolute',
    top: 4,
    width: LOUPE,
    height: LOUPE,
    borderRadius: LOUPE / 2,
    overflow: 'hidden',
    borderWidth: 3,
    borderColor: '#FFFFFF',
    backgroundColor: '#000000',
    elevation: 8,
  },
  crossH: {
    position: 'absolute',
    left: LOUPE / 2 - 12,
    top: LOUPE / 2 - 1,
    width: 24,
    height: 2,
    backgroundColor: colors.primary,
  },
  crossV: {
    position: 'absolute',
    left: LOUPE / 2 - 1,
    top: LOUPE / 2 - 12,
    width: 2,
    height: 24,
    backgroundColor: colors.primary,
  },
});
