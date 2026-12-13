import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { cardShadow, colors, radii, spacing, typography } from '../theme/theme';
import { PrintStation } from '../types/api';

interface StationCardProps {
  station: PrintStation;
  onPress: () => void;
  isSaved?: boolean;
  onToggleSave?: () => void;
}

export function StationCard({ station, onPress, isSaved, onToggleSave }: StationCardProps) {
  return (
    <View style={styles.card}>
      <View style={styles.mainRow}>
        <View style={styles.stationAvatar}>
          <Text style={styles.stationAvatarText}>
            {station.name?.trim().charAt(0).toUpperCase() || 'P'}
          </Text>
        </View>

        <View style={styles.infoCol}>
          <View style={styles.topRow}>
            <Text style={[typography.subtitle, styles.name]} numberOfLines={1}>
              {station.name}
            </Text>
            {onToggleSave && (
              <TouchableOpacity
                onPress={onToggleSave}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                accessibilityRole="button"
                accessibilityLabel={
                  isSaved ? `Remove ${station.name} from saved stations` : `Save ${station.name}`
                }
                accessibilityState={{ selected: Boolean(isSaved) }}
              >
                <Ionicons
                  name={isSaved ? 'bookmark' : 'bookmark-outline'}
                  size={20}
                  color={isSaved ? colors.primary : colors.textMuted}
                />
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.metaRow}>
            <Ionicons name="mail-outline" size={15} color={colors.textSecondary} />
            <Text style={styles.address} numberOfLines={2}>
              {station.address}
            </Text>
          </View>
        </View>
      </View>

      {station.is_open && (
        <View style={styles.footer}>
          <TouchableOpacity
            style={styles.sendBtn}
            onPress={onPress}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel={`Send file to ${station.name}`}
          >
            <Ionicons name="send" size={14} color="#FFFFFF" />
            <Text style={styles.cta}>Send File</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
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
  mainRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  stationAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stationAvatarText: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  infoCol: {
    flex: 1,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: spacing.sm,
  },
  name: {
    flex: 1,
  },
  statusPill: {
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs,
    borderRadius: radii.full,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '600',
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    marginTop: spacing.sm,
  },
  address: {
    flex: 1,
    fontSize: 13,
    color: colors.textSecondary,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginTop: spacing.md,
    paddingTop: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.surfaceMuted,
  },
  sendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 3,
    borderRadius: radii.md,
  },
  cta: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
