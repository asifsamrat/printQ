import React from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { colors, radii, spacing, typography } from '../theme/theme';

interface BurgerMenuModalProps {
  visible: boolean;
  onClose: () => void;
  onNavigate: (screen: string) => void;
}

const MENU_ITEMS = [
  { key: 'HomeTab', label: 'Home', icon: 'home-outline' as const },
  { key: 'StationsTab', label: 'Print', icon: 'print-outline' as const },
  { key: 'MyJobsTab', label: 'My Jobs', icon: 'documents-outline' as const },
  { key: 'FilesTab', label: 'Files', icon: 'folder-outline' as const },
  { key: 'Settings', label: 'Settings', icon: 'settings-outline' as const },
];

export function BurgerMenuModal({ visible, onClose, onNavigate }: BurgerMenuModalProps) {
  const { user, guestName } = useAuth();

  const handleSelect = (screen: string) => {
    onClose();
    onNavigate(screen);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
          <TouchableOpacity
            style={styles.profileRow}
            onPress={() => handleSelect('Account')}
          >
            <View style={styles.avatar}>
              <Ionicons name="person" size={22} color={colors.primary} />
            </View>
            <View style={styles.profileInfo}>
              <Text style={typography.subtitle} numberOfLines={1}>
                {user ? user.name : guestName}
              </Text>
              <Text style={typography.caption} numberOfLines={1}>
                {user ? user.email || 'Saved locally (offline ready)' : 'Local profile · Tap to edit'}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
          </TouchableOpacity>

          <View style={styles.divider} />

          {MENU_ITEMS.map((item) => (
            <TouchableOpacity
              key={item.key}
              style={styles.menuItem}
              onPress={() => handleSelect(item.key)}
            >
              <Ionicons name={item.icon} size={20} color={colors.textSecondary} />
              <Text style={styles.menuLabel}>{item.label}</Text>
            </TouchableOpacity>
          ))}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.35)',
    justifyContent: 'flex-start',
    alignItems: 'flex-end',
    paddingTop: 56,
    paddingRight: spacing.md,
  },
  sheet: {
    width: 250,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 6,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileInfo: {
    flex: 1,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
    marginVertical: spacing.sm,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.sm,
  },
  menuLabel: {
    fontSize: 15,
    fontWeight: '500',
    color: colors.text,
  },
});
