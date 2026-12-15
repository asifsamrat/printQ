import React from 'react';
import { ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radii } from '../../theme/theme';
import { ScanSettings } from '../../utils/scanSettings';
import { FILTER_OPTIONS } from './filters';

interface ScanSettingsSheetProps {
  settings: ScanSettings;
  onChange: (next: ScanSettings) => void;
  onClose: () => void;
}

function Segmented<T extends string>({
  options,
  value,
  onSelect,
}: {
  options: { key: T; label: string }[];
  value: T;
  onSelect: (key: T) => void;
}) {
  return (
    <View style={styles.segmented}>
      {options.map((o) => {
        const active = o.key === value;
        return (
          <TouchableOpacity
            key={o.key}
            style={[styles.segment, active && styles.segmentActive]}
            onPress={() => onSelect(o.key)}
            accessibilityRole="radio"
            accessibilityState={{ selected: active }}
          >
            <Text style={[styles.segmentText, active && styles.segmentTextActive]}>{o.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function ToggleRow({
  title,
  desc,
  value,
  onToggle,
  disabled,
}: {
  title: string;
  desc: string;
  value: boolean;
  onToggle: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <View style={[styles.toggleRow, disabled && { opacity: 0.45 }]}>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle}>{title}</Text>
        <Text style={styles.rowDesc}>{desc}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={onToggle}
        disabled={disabled}
        trackColor={{ true: colors.primary, false: '#374151' }}
        thumbColor="#FFFFFF"
      />
    </View>
  );
}

/** Bottom sheet with remembered scanner defaults. */
export function ScanSettingsSheet({ settings, onChange, onClose }: ScanSettingsSheetProps) {
  const set = <K extends keyof ScanSettings>(key: K, value: ScanSettings[K]) =>
    onChange({ ...settings, [key]: value });

  return (
    <View style={styles.backdrop}>
      <TouchableOpacity style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close settings" />
      <View style={styles.sheet}>
        <View style={styles.header}>
          <Text style={styles.title}>Scan settings</Text>
          <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="Close settings">
            <Ionicons name="close" size={22} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={styles.body}>
          <ToggleRow
            title="Live edge detection"
            desc="Outline the page in the camera view."
            value={settings.liveDetection}
            onToggle={(v) => onChange({ ...settings, liveDetection: v, autoCapture: v ? settings.autoCapture : false })}
          />
          <ToggleRow
            title="Auto-capture"
            desc="Take the photo when the page is found and held steady."
            value={settings.autoCapture}
            disabled={!settings.liveDetection}
            onToggle={(v) => set('autoCapture', v)}
          />

          <Text style={styles.sectionLabel}>Start in</Text>
          <Segmented
            options={[
              { key: 'single', label: 'Single page' },
              { key: 'batch', label: 'Batch' },
            ]}
            value={settings.defaultMode}
            onSelect={(v) => set('defaultMode', v)}
          />

          <Text style={styles.sectionLabel}>Default filter</Text>
          <View style={styles.chipWrap}>
            {FILTER_OPTIONS.map((f) => {
              const active = settings.defaultFilter === f.key;
              return (
                <TouchableOpacity
                  key={f.key}
                  style={[styles.chip, active && styles.chipActive]}
                  onPress={() => set('defaultFilter', f.key)}
                >
                  <Ionicons name={f.icon} size={15} color={active ? '#FFFFFF' : '#9CA3AF'} />
                  <Text style={[styles.chipText, active && styles.segmentTextActive]}>{f.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <Text style={styles.sectionLabel}>PDF page size</Text>
          <Segmented
            options={[
              { key: 'a4', label: 'A4' },
              { key: 'letter', label: 'Letter' },
              { key: 'fit', label: 'Fit to page' },
            ]}
            value={settings.pageSize}
            onSelect={(v) => set('pageSize', v)}
          />

          <Text style={styles.sectionLabel}>Image quality</Text>
          <Segmented
            options={[
              { key: 'standard', label: 'Standard (smaller file)' },
              { key: 'high', label: 'High' },
            ]}
            value={settings.quality}
            onSelect={(v) => set('quality', v)}
          />
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: '#111827',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '82%',
    paddingBottom: 18,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  title: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '800',
  },
  body: {
    padding: 18,
    gap: 10,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 4,
  },
  rowTitle: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  rowDesc: {
    color: '#9CA3AF',
    fontSize: 12,
    marginTop: 2,
  },
  sectionLabel: {
    color: '#9CA3AF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    marginTop: 8,
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: '#1F2937',
    borderRadius: radii.md,
    padding: 3,
    gap: 3,
  },
  segment: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: radii.sm,
    alignItems: 'center',
  },
  segmentActive: {
    backgroundColor: colors.primary,
  },
  segmentText: {
    color: '#D1D5DB',
    fontSize: 12,
    fontWeight: '700',
  },
  segmentTextActive: {
    color: '#FFFFFF',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.full,
    backgroundColor: '#1F2937',
  },
  chipActive: {
    backgroundColor: colors.primary,
  },
  chipText: {
    color: '#D1D5DB',
    fontSize: 12,
    fontWeight: '700',
  },
});
