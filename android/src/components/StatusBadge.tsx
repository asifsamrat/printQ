import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, radii, spacing } from '../theme/theme';
import { PrintJobStatus } from '../types/api';

const STATUS_CONFIG: Record<PrintJobStatus, { label: string; bg: string; fg: string }> = {
  QUEUED: { label: 'In Queue', bg: colors.infoLight, fg: colors.info },
  CALLED: { label: 'Your Turn', bg: colors.warningLight, fg: colors.warning },
  PRINTING: { label: 'Printing', bg: colors.primaryLight, fg: colors.primary },
  COMPLETED: { label: 'Done', bg: colors.successLight, fg: colors.success },
  OWNER_ABSENT: { label: 'On Hold', bg: colors.warningLight, fg: colors.warning },
  CANCELLED: { label: 'Cancelled', bg: colors.surfaceMuted, fg: colors.textSecondary },
  FAILED: { label: 'Failed', bg: colors.dangerLight, fg: colors.danger },
};

export function StatusBadge({ status }: { status: PrintJobStatus }) {
  const cfg = STATUS_CONFIG[status] || STATUS_CONFIG.QUEUED;
  return (
    <View style={[styles.badge, { backgroundColor: cfg.bg }]}>
      <Text style={[styles.text, { color: cfg.fg }]}>{cfg.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs,
    borderRadius: radii.full,
    alignSelf: 'flex-start',
  },
  text: {
    fontSize: 12,
    fontWeight: '600',
  },
});
