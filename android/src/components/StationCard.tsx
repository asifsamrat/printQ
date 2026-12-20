import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radii, spacing } from '../theme/theme';
import { PrintStation } from '../types/api';

interface StationCardProps {
  station: PrintStation;
  onPress: () => void;
  isSaved?: boolean;
  onToggleSave?: () => void;
  /** e.g. "1.2 km from you" or "Near you", when both locations are known. */
  distance?: string | null;
  /** Shows the map button at the bottom right (only for stations with a location). */
  onOpenMap?: () => void;
}

// A steady colour per station, so stations are told apart at a glance.
const AVATAR_COLORS = ['#059669', '#2563EB', '#7C3AED', '#DB2777', '#EA580C', '#0891B2', '#4F46E5', '#CA8A04'];

function avatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

export function StationCard({
  station,
  onPress,
  isSaved,
  onToggleSave,
  distance,
  onOpenMap,
}: StationCardProps) {
  const open = station.is_open;
  const initial = station.name?.trim().charAt(0).toUpperCase() || 'P';

  return (
    <TouchableOpacity
      style={[styles.card, !open && styles.cardClosed]}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={`${station.name}, ${open ? 'open' : 'closed'}. Send a file`}
    >
      <View style={[styles.avatar, { backgroundColor: avatarColor(station.id || station.name) }, !open && styles.avatarClosed]}>
        <Text style={styles.avatarText}>{initial}</Text>
        <View style={[styles.statusDot, { backgroundColor: open ? colors.success : '#A1A1AA' }]} />
      </View>

      <View style={styles.info}>
        <Text style={styles.name} numberOfLines={1}>
          {station.name}
        </Text>
        <View style={styles.line}>
          <Ionicons name="mail-outline" size={13} color={colors.textMuted} />
          <Text style={styles.email} numberOfLines={1}>
            {station.address}
          </Text>
        </View>
        <Text style={styles.meta} numberOfLines={1}>
          <Text style={open ? styles.open : styles.closed}>{open ? 'Open' : 'Closed'}</Text>
          {distance ? <Text style={styles.distance}>{`  ·  ${distance}`}</Text> : null}
        </Text>
      </View>

      <View style={styles.actions}>
        {onToggleSave ? (
          <TouchableOpacity
            onPress={onToggleSave}
            style={styles.iconBtn}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={isSaved ? `Remove ${station.name} from saved stations` : `Save ${station.name}`}
            accessibilityState={{ selected: Boolean(isSaved) }}
          >
            <Ionicons
              name={isSaved ? 'bookmark' : 'bookmark-outline'}
              size={19}
              color={isSaved ? colors.primary : colors.textMuted}
            />
          </TouchableOpacity>
        ) : (
          <View />
        )}
        {onOpenMap && (
          <TouchableOpacity
            onPress={onOpenMap}
            style={styles.iconBtn}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`Directions to ${station.name} in Google Maps`}
          >
            <Ionicons name="location" size={21} color={colors.primary} />
          </TouchableOpacity>
        )}
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.background,
    borderRadius: radii.lg,
    paddingVertical: spacing.md + 2,
    paddingLeft: spacing.md + 2,
    paddingRight: spacing.sm + 2,
    marginBottom: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardClosed: {
    backgroundColor: colors.surface,
  },
  avatar: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarClosed: {
    opacity: 0.45,
  },
  avatarText: {
    fontSize: 18,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  statusDot: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 13,
    height: 13,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: colors.background,
  },
  info: {
    flex: 1,
    minWidth: 0,
  },
  name: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: '700',
    color: colors.text,
  },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
  email: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  meta: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 3,
    color: colors.textMuted,
  },
  open: {
    color: colors.success,
    fontWeight: '700',
  },
  closed: {
    color: colors.textMuted,
    fontWeight: '700',
  },
  actions: {
    alignSelf: 'stretch',
    justifyContent: 'space-between',
  },
  distance: {
    color: colors.text,
    fontWeight: '600',
  },
  iconBtn: {
    width: 32,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
