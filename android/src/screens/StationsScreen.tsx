import React, { useCallback, useState } from 'react';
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
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { getStations } from '../api/stations';
import { StationCard } from '../components/StationCard';
import { useUserLocation } from '../hooks/useUserLocation';
import { distanceKm, distanceLabel, openDirections, stationLatLng } from '../utils/geo';
import { colors, radii, spacing, typography } from '../theme/theme';
import { PrintStation } from '../types/api';
import { RootStackParamList } from '../navigation/types';

type Props = NativeStackScreenProps<RootStackParamList, 'StationsTab'>;

const SAVED_STATIONS_KEY = 'printq_saved_station_ids';
const CACHED_STATIONS_KEY = 'printq_cached_stations';
// A station is open only while its operator is online, so keep the list fresh while visible.
const REFRESH_INTERVAL_MS = 15000;

export function StationsScreen({ navigation, route }: Props) {
  const [stations, setStations] = useState<PrintStation[]>([]);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);

  // Follow the user's location while this tab is on screen (for distances and the map).
  const isFocused = useIsFocused();
  const {
    coords,
    accuracy,
    status: locationStatus,
    retry: retryLocation,
  } = useUserLocation(isFocused);

  const loadStations = useCallback(async () => {
    try {
      const [storedSaved, storedCached] = await Promise.all([
        AsyncStorage.getItem(SAVED_STATIONS_KEY),
        AsyncStorage.getItem(CACHED_STATIONS_KEY),
      ]);
      // Corrupt cache entries must not block the live station fetch below.
      try {
        const parsedSaved = storedSaved ? JSON.parse(storedSaved) : [];
        if (Array.isArray(parsedSaved)) setSavedIds(parsedSaved);
        const parsedCached = storedCached ? JSON.parse(storedCached) : [];
        if (Array.isArray(parsedCached) && parsedCached.length > 0) {
          setStations(parsedCached);
          setLoading(false);
        }
      } catch {
        // Ignore corrupt cache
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

  // Reload whenever the tab is opened, then every few seconds while it stays on screen, so
  // stations going online/offline show up without a manual pull-to-refresh.
  useFocusEffect(
    useCallback(() => {
      loadStations();
      const interval = setInterval(loadStations, REFRESH_INTERVAL_MS);
      return () => clearInterval(interval);
    }, [loadStations])
  );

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
    // Match the web app: search by station name, address, owner email/name or phone.
    return [s.name, s.address, s.owner_email, s.owner_name, s.phone].some(
      (field) => typeof field === 'string' && field.toLowerCase().includes(q)
    );
  });

  // Distance from the user to each station that has a location.
  const distances = new Map<string, number>();
  if (coords) {
    for (const s of filtered) {
      const point = stationLatLng(s);
      if (point) distances.set(s.id, distanceKm(coords, point));
    }
  }
  // Nearest first; stations without a known distance keep their order after them.
  const byDistance = (list: PrintStation[]) =>
    distances.size === 0
      ? list
      : [...list].sort(
          (a, b) => (distances.get(a.id) ?? Infinity) - (distances.get(b.id) ?? Infinity)
        );

  const savedStations = byDistance(filtered.filter((s) => savedIds.includes(s.id)));
  const suggestedStations = byDistance(filtered.filter((s) => !savedIds.includes(s.id)));

  const openCreateJob = (station: PrintStation) => {
    const files = route.params?.files;
    if (files) navigation.setParams({ files: undefined });
    navigation.navigate('CreateJob', { station, files });
  };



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
      <View style={styles.searchRow}>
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
      </View>

      {(locationStatus === 'denied' || locationStatus === 'unavailable') && (
        <TouchableOpacity style={styles.locationBanner} onPress={retryLocation} activeOpacity={0.8}>
          <Ionicons name="location-outline" size={16} color={colors.info} />
          <Text style={styles.locationBannerText}>
            {locationStatus === 'denied'
              ? 'Allow location to see how far stations are'
              : 'Turn on location to see how far stations are'}
          </Text>
          <Text style={styles.locationBannerAction}>Allow</Text>
        </TouchableOpacity>
      )}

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
          // A clear gap between the Saved and Suggested groups.
          renderSectionFooter={() => <View style={styles.sectionGap} />}
          renderItem={({ item }) => (
            <StationCard
              station={item}
              isSaved={savedIds.includes(item.id)}
              onToggleSave={() => toggleSave(item.id)}
              onPress={() => openCreateJob(item)}
              distance={distances.has(item.id) ? distanceLabel(distances.get(item.id)!, accuracy) : null}
              onOpenMap={stationLatLng(item) ? () => openDirections(stationLatLng(item)!) : undefined}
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
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    margin: spacing.lg,
    marginBottom: spacing.sm,
  },
  locationBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: spacing.lg,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radii.md,
    backgroundColor: colors.infoLight,
  },
  locationBannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: colors.info,
  },
  locationBannerAction: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.info,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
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
    marginBottom: spacing.md,
    marginTop: spacing.sm,
  },
  sectionGap: {
    height: spacing.lg,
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
