import React, { useRef, useState } from 'react';
import { GestureResponderEvent, LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';
import { colors } from '../../theme/theme';

interface AdjustSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  disabled?: boolean;
  /** Called while dragging, for the live number. */
  onChange: (value: number) => void;
  /** Called once when the finger lifts: the moment to re-render the page. */
  onComplete: (value: number) => void;
}

const THUMB = 22;

/** Lightweight horizontal slider (React Native core no longer ships one). */
export function AdjustSlider({ label, value, min, max, disabled, onChange, onComplete }: AdjustSliderProps) {
  const [trackW, setTrackW] = useState(0);
  // touch position (in track px) where the gesture began, and the matching page X
  const gesture = useRef({ startX: 0, startPageX: 0, last: value });

  const toValue = (x: number) => {
    if (trackW <= 0) return value;
    const ratio = Math.max(0, Math.min(1, x / trackW));
    return Math.round(min + ratio * (max - min));
  };

  const xFor = (e: GestureResponderEvent) => gesture.current.startX + (e.nativeEvent.pageX - gesture.current.startPageX);

  const onLayout = (e: LayoutChangeEvent) => {
    setTrackW(e.nativeEvent.layout.width - THUMB);
  };

  const ratio = (value - min) / (max - min || 1);
  const zeroRatio = (0 - min) / (max - min || 1);
  const thumbLeft = ratio * trackW;
  const fillLeft = Math.min(ratio, zeroRatio) * trackW + THUMB / 2;
  const fillWidth = Math.abs(ratio - zeroRatio) * trackW;

  return (
    <View style={[styles.row, disabled && { opacity: 0.5 }]}>
      <View style={styles.labelRow}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.value}>{value > 0 && min < 0 ? `+${value}` : value}</Text>
      </View>
      <View
        style={styles.touchArea}
        onLayout={onLayout}
        onStartShouldSetResponder={() => !disabled}
        onMoveShouldSetResponder={() => !disabled}
        onResponderTerminationRequest={() => false}
        onResponderGrant={(e) => {
          gesture.current.startX = e.nativeEvent.locationX - THUMB / 2;
          gesture.current.startPageX = e.nativeEvent.pageX;
          gesture.current.last = toValue(gesture.current.startX);
          onChange(gesture.current.last);
        }}
        onResponderMove={(e) => {
          gesture.current.last = toValue(xFor(e));
          onChange(gesture.current.last);
        }}
        onResponderRelease={(e) => onComplete(toValue(xFor(e)))}
        onResponderTerminate={() => onComplete(gesture.current.last)}
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ min, max, now: value }}
      >
        {/* children ignore touches so locationX is always measured against the touch area */}
        <View style={styles.track} pointerEvents="none" />
        <View style={[styles.fill, { left: fillLeft, width: fillWidth }]} pointerEvents="none" />
        <View style={[styles.thumb, { left: thumbLeft }]} pointerEvents="none" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    paddingHorizontal: 18,
    paddingVertical: 4,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  label: {
    color: '#D1D5DB',
    fontSize: 12,
    fontWeight: '700',
  },
  value: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  touchArea: {
    height: 32,
    justifyContent: 'center',
  },
  track: {
    position: 'absolute',
    left: THUMB / 2,
    right: THUMB / 2,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  fill: {
    position: 'absolute',
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.primary,
  },
  thumb: {
    position: 'absolute',
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    backgroundColor: '#FFFFFF',
    borderWidth: 3,
    borderColor: colors.primary,
  },
});
