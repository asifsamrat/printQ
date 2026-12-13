import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { cardShadow, colors, radii, spacing } from '../theme/theme';
import { PrintJob } from '../types/api';
import { StatusBadge } from './StatusBadge';

interface JobCardProps {
  job: PrintJob;
  onPress: () => void;
}

export function JobCard({ job, onPress }: JobCardProps) {
  const fileLabel =
    job.file_names && job.file_names.length > 1
      ? `${job.file_names[0]} +${job.file_names.length - 1}`
      : job.file_name || job.file_names?.[0] || 'Document';

  return (
    <TouchableOpacity style={styles.card} onPress={onPress} activeOpacity={0.75}>
      <View style={styles.header}>
        <View style={styles.serialBox}>
          <Text style={styles.serialText}>
            {job.serial_number != null ? `#${job.serial_number}` : '#--'}
          </Text>
        </View>
        <View style={styles.titleBlock}>
          <Text style={styles.fileName} numberOfLines={1}>
            {fileLabel}
          </Text>
          <Text style={styles.specs}>
            {job.copies} {job.copies === 1 ? 'copy' : 'copies'} · {job.paper_size} ·{' '}
            {job.color_mode === 'COLOR' ? 'Color' : 'B&W'}
            {job.double_sided ? ' · 2-Sided' : ''}
          </Text>
        </View>
        <StatusBadge status={job.status} />
      </View>

      <View style={styles.footer}>
        <Text style={styles.dateText}>{new Date(job.created_at).toLocaleString()}</Text>
        <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.lg,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    ...cardShadow,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  serialBox: {
    backgroundColor: colors.primaryLight,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
  },
  serialText: {
    color: colors.primaryDark,
    fontWeight: '700',
    fontSize: 15,
  },
  titleBlock: {
    flex: 1,
  },
  fileName: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
  },
  specs: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: spacing.md,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceMuted,
  },
  dateText: {
    fontSize: 12,
    color: colors.textMuted,
  },
});
