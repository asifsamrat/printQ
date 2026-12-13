import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getStations } from '../api/stations';
import { StationCard } from '../components/StationCard';
import { colors, radii, spacing, typography } from '../theme/theme';
import { PrintStation } from '../types/api';
import { RootStackParamList } from '../navigation/types';

type Props = NativeStackScreenProps<RootStackParamList, 'StationsTab'>;

const SAVED_STATIONS_KEY = 'printq_saved_station_ids';
const CACHED_STATIONS_KEY = 'printq_cached_stations';

export function StationsScreen({ navigation }: Props) {
  const [stations, setStations] = useState<PrintStation[]>([]);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);

  const loadStations = useCallback(async () => {
    try {
      const [storedSaved, storedCached] = await Promise.all([
        AsyncStorage.getItem(SAVED_STATIONS_KEY),
        AsyncStorage.getItem(CACHED_STATIONS_KEY),
      ]);
      if (storedSaved) {
        setSavedIds(JSON.parse(storedSaved));
      }
      if (storedCached) {
        const parsedCached = JSON.parse(storedCached);
        if (Array.isArray(parsedCached) && parsedCached.length > 0) {
          setStations(parsedCached);
          setLoading(false);
        }
      }

      const liveData = await getStations();
      const liveList = Array.isArray(liveData) ? liveData : [];
      setStations(liveList);
      setOfflineMode(false);
      await AsyncStorage.setItem(CACHED_STATIONS_KEY, JSON.stringify(liveList));
    } catch {
      setOfflineMode(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadStations();
  }, [loadStations]);

  const toggleSave = async (stationId: string) => {
    const next = savedIds.includes(stationId)
      ? savedIds.filter((id) => id !== stationId)
      : [stationId, ...savedIds];
    setSavedIds(next);
    await AsyncStorage.setItem(SAVED_STATIONS_KEY, JSON.stringify(next));
  };

  const filtered = (Array.isArray(stations) ? stations : []).filter((s) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return s.name.toLowerCase().includes(q) || s.address.toLowerCase().includes(q);
  });

  const savedStations = filtered.filter((s) => savedIds.includes(s.id));
  const suggestedStations = filtered.filter((s) => !savedIds.includes(s.id));

  const sections = [
    ...(savedStations.length > 0
      ? [{ title: 'Saved Station', data: savedStations }]
      : []),
    ...(suggestedStations.length > 0
      ? [{ title: 'Suggested', data: suggestedStations }]
      : []),
  ];

  return (
    <View style={styles.container}>
      <View style={styles.searchBox}>
        <Ionicons name="search" size={18} color={colors.textMuted} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search print stations..."
          placeholderTextColor={colors.textMuted}
          value={query}
          onChangeText={setQuery}
          accessibilityLabel="Search print stations"
          returnKeyType="search"
        />
        {query.length > 0 && (
          <TouchableOpacity
            onPress={() => setQuery('')}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button"
            accessibilityLabel="Clear station search"
          >
            <Ionicons name="close-circle" size={18} color={colors.textMuted} />
          </TouchableOpacity>
        )}
      </View>

      {offlineMode && (
        <View style={styles.offlineBanner}>
          <Ionicons name="cloud-offline-outline" size={15} color="#B45309" />
          <Text style={styles.offlineBannerText}>
            Server unreachable — showing cached stations
          </Text>
        </View>
      )}

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          stickySectionHeadersEnabled={false}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                loadStations();
              }}
              colors={[colors.primary]}
            />
          }
          renderSectionHeader={({ section: { title } }) => (
            <Text style={styles.sectionTitle}>{title}</Text>
          )}
          renderItem={({ item }) => (
            <StationCard
              station={item}
              isSaved={savedIds.includes(item.id)}
              onToggleSave={() => toggleSave(item.id)}
              onPress={() => navigation.navigate('CreateJob', { station: item })}
            />
          )}
          ListEmptyComponent={
            <View style={styles.center}>
              <Ionicons name="print-outline" size={40} color={colors.textMuted} />
              <Text style={[typography.body, styles.emptyText]}>No print stations found</Text>
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    margin: spacing.lg,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    height: 44,
    gap: spacing.sm,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    color: colors.text,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: radii.md,
    backgroundColor: '#FEF3C7',
  },
  offlineBannerText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#B45309',
  },
  list: {
    padding: spacing.lg,
    paddingTop: spacing.xs,
    flexGrow: 1,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: spacing.sm,
    marginTop: spacing.xs,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyText: {
    color: colors.textMuted,
    marginTop: spacing.sm,
  },
});
