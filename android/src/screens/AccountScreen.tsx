import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import * as Google from 'expo-auth-session/providers/google';
import { Ionicons } from '@expo/vector-icons';
import { GOOGLE_ANDROID_CLIENT_ID, GOOGLE_CLIENT_ID } from '../config/env';
import { useAuth } from '../context/AuthContext';
import { colors, radii, spacing, typography } from '../theme/theme';

WebBrowser.maybeCompleteAuthSession();

export function AccountScreen() {
  const { user, guestName, hasBackendSession, saveLocalProfile, signInWithGoogle, signOut } =
    useAuth();
  const [name, setName] = useState(user?.name || guestName);
  const [email, setEmail] = useState(user?.email || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [savingLocal, setSavingLocal] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [request, response, promptAsync] = Google.useAuthRequest({
    androidClientId: GOOGLE_ANDROID_CLIENT_ID || 'missing-android-client-id',
  });

  useEffect(() => {
    setName(user?.name || guestName);
    setEmail(user?.email || '');
    setPhone(user?.phone || '');
  }, [user, guestName]);

  useEffect(() => {
    if (response?.type === 'success') {
      const idToken = response.authentication?.idToken || response.params?.id_token;
      if (idToken) {
        setSubmitting(true);
        signInWithGoogle(idToken)
          .catch((err: any) => {
            Alert.alert('Google Sign-In Failed', err?.message || 'Could not sign in with Google.');
          })
          .finally(() => setSubmitting(false));
      }
    }
  }, [response, signInWithGoogle]);

  const handleSaveLocalProfile = async () => {
    if (!name.trim()) {
      Alert.alert('Name required', 'Please enter a display name to save locally.');
      return;
    }
    setSavingLocal(true);
    try {
      await saveLocalProfile({ name, email, phone });
      Alert.alert('Saved Offline', 'Your profile is saved in local storage.');
    } catch {
      Alert.alert('Save failed', 'Could not save your profile on this device.');
    } finally {
      setSavingLocal(false);
    }
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.card}>
        <View style={styles.avatar}>
          <Ionicons name="person" size={32} color={colors.primary} />
        </View>
        <Text style={typography.title}>{user?.name || guestName}</Text>
        <View style={styles.offlineBadge}>
          <Ionicons name="phone-portrait-outline" size={13} color={colors.primaryDark} />
          <Text style={styles.offlineBadgeText}>Stored in local device storage</Text>
        </View>
      </View>

      <View style={styles.formCard}>
        <Text style={styles.sectionTitle}>Local Profile (Offline)</Text>
        <Text style={typography.caption}>
          Saved on your phone and sent to live print stations as your name.
        </Text>

        <Text style={styles.label}>Display Name</Text>
        <TextInput
          style={styles.input}
          value={name}
          onChangeText={setName}
          placeholder="Your name"
          placeholderTextColor={colors.textMuted}
          accessibilityLabel="Display Name"
        />

        <Text style={styles.label}>Email (Optional)</Text>
        <TextInput
          style={styles.input}
          value={email}
          onChangeText={setEmail}
          placeholder="you@example.com"
          placeholderTextColor={colors.textMuted}
          keyboardType="email-address"
          autoCapitalize="none"
          accessibilityLabel="Email address"
        />

        <Text style={styles.label}>Phone (Optional)</Text>
        <TextInput
          style={styles.input}
          value={phone}
          onChangeText={setPhone}
          placeholder="Phone number"
          placeholderTextColor={colors.textMuted}
          keyboardType="phone-pad"
          accessibilityLabel="Phone number"
        />

        <TouchableOpacity
          style={styles.saveBtn}
          onPress={handleSaveLocalProfile}
          disabled={savingLocal}
          accessibilityRole="button"
          accessibilityLabel="Save profile locally"
          accessibilityState={{ disabled: savingLocal, busy: savingLocal }}
        >
          {savingLocal ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.saveBtnText}>Save Locally</Text>
          )}
        </TouchableOpacity>
      </View>

      {/* A locally saved offline profile is not a server session; still allow sign-in. */}
      {Boolean(GOOGLE_CLIENT_ID || GOOGLE_ANDROID_CLIENT_ID) && !hasBackendSession && (
        <TouchableOpacity
          style={styles.googleBtn}
          onPress={() => promptAsync()}
          disabled={!request || submitting}
        >
          {submitting ? (
            <ActivityIndicator color={colors.text} />
          ) : (
            <>
              <Ionicons name="logo-google" size={18} color={colors.text} />
              <Text style={styles.googleBtnText}>Continue with Google</Text>
            </>
          )}
        </TouchableOpacity>
      )}

      {user && (
        <TouchableOpacity style={styles.logoutBtn} onPress={signOut}>
          <Text style={styles.logoutText}>Clear Saved Profile</Text>
        </TouchableOpacity>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    padding: spacing.lg,
    gap: spacing.lg,
    paddingBottom: 32,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.xl,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  avatar: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offlineBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primaryLight,
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderRadius: radii.full,
    marginTop: 2,
  },
  offlineBadgeText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.primaryDark,
  },
  formCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 4,
  },
  input: {
    backgroundColor: colors.surfaceMuted,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    height: 44,
    fontSize: 14,
    color: colors.text,
  },
  saveBtn: {
    marginTop: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: 13,
    alignItems: 'center',
  },
  saveBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  googleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 13,
    backgroundColor: colors.surface,
  },
  googleBtnText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  logoutBtn: {
    borderRadius: radii.md,
    paddingVertical: 13,
    alignItems: 'center',
    backgroundColor: '#FEF2F2',
  },
  logoutText: {
    color: colors.danger,
    fontWeight: '700',
    fontSize: 14,
  },
});
