import React, { useCallback, useState } from 'react';
import {
  Alert,
  FlatList,
  Image,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { MY_JOBS_PAGE_LIMIT, getJobTracking, getMyJobs } from '../api/printJobs';
import { JobCard } from '../components/JobCard';
import { StatusBadge } from '../components/StatusBadge';
import { DocumentViewerModal } from '../components/DocumentViewerModal';
import { jobFilesSummary } from '../utils/jobFiles';
import { scanWithNativeScanner } from '../utils/nativeScanner';
import { DocumentScannerModal } from '../components/DocumentScannerModal';
import { PdfThumbnail } from '../components/PdfThumbnail';
import {
  formatQueueSerialLabel,
  getLocalJobs,
  isActiveQueueJob,
  mergeLiveJobsWithLocal,
} from '../utils/localJobs';
import { getSavedFiles, SavedLocalFile, saveLocalFile } from '../utils/savedFiles';
import { useAuth } from '../context/AuthContext';
import { colors, radii, spacing, typography } from '../theme/theme';
import { PrintJobTracking } from '../types/api';
import { RootStackParamList } from '../navigation/types';

type Props = NativeStackScreenProps<RootStackParamList, 'HomeTab'>;

export function HomeScreen({ navigation }: Props) {
  const { hasBackendSession, guestJobIds } = useAuth();
  const [search, setSearch] = useState('');
  const [recentJobs, setRecentJobs] = useState<PrintJobTracking[]>([]);
  const [savedFiles, setSavedFiles] = useState<SavedLocalFile[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [importedFile, setImportedFile] = useState<{
    uri: string;
    name: string;
    mimeType?: string;
    previewUri?: string;
    previewUris?: string[];
  } | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);

  const loadRecent = useCallback(async () => {
    try {
      const [localFiles, cachedJobs] = await Promise.all([
        getSavedFiles(),
        getLocalJobs(),
      ]);
      setSavedFiles(localFiles);
      setRecentJobs(cachedJobs.slice(0, 10));

      // Only connect to backend for active live queue updates
      if (hasBackendSession) {
        const live = await getMyJobs();
        if (Array.isArray(live)) {
          const liveIds = new Set(live.map((j) => j.id));
          const extraActiveIds = Array.from(
            new Set([
              ...guestJobIds,
              ...cachedJobs.filter(isActiveQueueJob).map((j) => j.id),
            ])
          )
            .filter((id) => !liveIds.has(id))
            .slice(0, 10);

          const extraTracked =
            extraActiveIds.length > 0
              ? (
                  await Promise.all(
                    extraActiveIds.map(async (id) => {
                      try {
                        return await getJobTracking(id);
                      } catch {
                        return null;
                      }
                    })
                  )
                ).filter((j): j is PrintJobTracking => j !== null)
              : [];

          const merged = await mergeLiveJobsWithLocal([...live, ...extraTracked], {
            // A full (non-truncated) server list is authoritative for active jobs.
            pruneMissingActive: live.length < MY_JOBS_PAGE_LIMIT,
            keepIds: guestJobIds,
          });
          setRecentJobs(merged.slice(0, 10));
        }
      } else {
        const activeIds = Array.from(
          new Set([
            ...guestJobIds,
            ...cachedJobs.filter(isActiveQueueJob).map((j) => j.id),
          ])
        ).slice(0, 10);

        if (activeIds.length > 0) {
          const tracked = await Promise.all(
            activeIds.map(async (id) => {
              try {
                return await getJobTracking(id);
              } catch {
                return null;
              }
            })
          );
          const valid = tracked.filter((j): j is PrintJobTracking => j !== null);
          if (valid.length > 0) {
            const merged = await mergeLiveJobsWithLocal(valid);
            setRecentJobs(merged.slice(0, 10));
          }
        }
      }
    } catch {
      // Offline — keep locally saved files and cached queue/jobs
    } finally {
      setRefreshing(false);
    }
  }, [hasBackendSession, guestJobIds]);

  useFocusEffect(
    useCallback(() => {
      void loadRecent();
      const interval = setInterval(() => {
        void loadRecent();
      }, 4000);
      return () => clearInterval(interval);
    }, [loadRecent])
  );

  const handleScanned = (saved: SavedLocalFile) => {
    setSavedFiles((prev) => [saved, ...prev]);
    setImportedFile({
      uri: saved.uri,
      name: saved.name,
      mimeType: saved.mimeType,
      previewUri: saved.previewUri,
      previewUris: saved.previewUris,
    });
  };

  // Google's ML Kit scanner first; the built-in scanner when this phone has no ML Kit.
  const handleScanDocument = async () => {
    const result = await scanWithNativeScanner().catch(
      () => ({ status: 'unavailable' }) as const
    );
    if (result.status === 'saved') handleScanned(result.file);
    else if (result.status === 'unavailable') setScannerOpen(true);
  };

  const activeQueueJobs = recentJobs.filter(
    (j) =>
      j.status === 'QUEUED' ||
      j.status === 'CALLED' ||
      j.status === 'PRINTING' ||
      j.status === 'OWNER_ABSENT'
  );

  const filteredFiles = recentJobs.filter((job) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const names = [job.file_name, ...(job.file_names || [])]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return names.includes(q);
  });

  const handleImportFile = async (
    type?: string | string[],
    expectedExtension?: '.pdf' | '.docx'
  ) => {
    const result = await DocumentPicker.getDocumentAsync({
      type,
      multiple: false,
      copyToCacheDirectory: true,
    });
    if (!result.canceled && result.assets?.[0]) {
      const asset = result.assets[0];
      if (expectedExtension && !asset.name.toLowerCase().endsWith(expectedExtension)) {
        Alert.alert(
          'Unsupported file',
          expectedExtension === '.pdf'
            ? 'Choose a PDF file to convert to Word.'
            : 'Choose a DOCX file to convert to PDF. Legacy DOC files are not supported.'
        );
        return;
      }
      const file = {
        uri: asset.uri,
        name: asset.name,
        mimeType: asset.mimeType,
      };
      try {
        const saved = await saveLocalFile(file);
        setSavedFiles((prev) => [saved, ...prev]);
        setImportedFile({
          uri: saved.uri,
          name: saved.name,
          mimeType: saved.mimeType,
          previewUri: saved.previewUri,
          previewUris: saved.previewUris,
        });
      } catch {
        Alert.alert('Import failed', `Could not save "${asset.name}" to this device.`);
      }
    }
  };

  const handleImportImage = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert('Permission needed', 'Allow photo library access to import images.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.9,
    });
    if (!result.canceled && result.assets?.[0]) {
      const asset = result.assets[0];
      const file = {
        uri: asset.uri,
        name: asset.fileName || `Image_${Date.now()}.jpg`,
        mimeType: asset.mimeType || 'image/jpeg',
      };
      try {
        const saved = await saveLocalFile(file);
        setSavedFiles((prev) => [saved, ...prev]);
        setImportedFile({
          uri: saved.uri,
          name: saved.name,
          mimeType: saved.mimeType,
          previewUri: saved.previewUri,
          previewUris: saved.previewUris,
        });
      } catch {
        Alert.alert('Import failed', 'Could not save the selected image to this device.');
      }
    }
  };

  const tools = [
    {
      label: 'Scan',
      icon: 'scan-outline' as const,
      bg: colors.primary,
      fg: '#FFFFFF',
      onPress: handleScanDocument,
    },
    {
      label: 'PDF to Word',
      icon: 'document-text-outline' as const,
      bg: colors.danger,
      fg: '#FFFFFF',
      onPress: () => handleImportFile('application/pdf', '.pdf'),
    },
    {
      label: 'Word to PDF',
      icon: 'document-outline' as const,
      bg: colors.info,
      fg: '#FFFFFF',
      onPress: () =>
        handleImportFile([
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        ], '.docx'),
    },
    {
      label: 'Import File',
      icon: 'folder-open-outline' as const,
      bg: colors.warning,
      fg: '#FFFFFF',
      onPress: () => handleImportFile(),
    },
    {
      label: 'Import Image',
      icon: 'image-outline' as const,
      bg: colors.success,
      fg: '#FFFFFF',
      onPress: handleImportImage,
    },
  ];

  return (
    <View style={styles.container}>
      <View style={styles.searchRow}>
        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color={colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search files..."
            placeholderTextColor={colors.textMuted}
            value={search}
            onChangeText={setSearch}
            accessibilityLabel="Search files"
            returnKeyType="search"
          />
          {search.length > 0 && (
            <TouchableOpacity
              onPress={() => setSearch('')}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          )}
        </View>
        <TouchableOpacity
          style={styles.sendFileBtn}
          onPress={() => navigation.navigate('StationsTab')}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel="Send file to print station"
        >
          <Ionicons name="send" size={15} color="#FFFFFF" />
          <Text style={styles.sendFileText}>Send File</Text>
        </TouchableOpacity>
      </View>

      <FlatList
        data={filteredFiles}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadRecent();
            }}
            colors={[colors.primary]}
          />
        }
        ListHeaderComponent={
          <View style={styles.headerBlock}>
            <Text style={styles.sectionTitle}>Tools</Text>
            <View style={styles.toolsGrid}>
              {tools.map((tool) => (
                <TouchableOpacity
                  key={tool.label}
                  style={styles.toolCard}
                  onPress={tool.onPress}
                  activeOpacity={0.75}
                >
                  <View style={[styles.toolIcon, { backgroundColor: tool.bg }]}>
                    <Ionicons name={tool.icon} size={22} color={tool.fg} />
                  </View>
                  <Text style={styles.toolLabel}>{tool.label}</Text>
                </TouchableOpacity>
              ))}
            </View>
            <Text style={styles.sectionTitle}>Queue</Text>
            {activeQueueJobs.length > 0 ? (
              <View style={styles.queueList}>
                {activeQueueJobs.map((job) => {
                  const isWaiting = job.waiting_number != null;
                  const serial = formatQueueSerialLabel(job);
                  const { name: firstFile, more } = jobFilesSummary(job);
                  const subtitle = [
                    job.station_name,
                    more > 0 ? `+${more} more ${more === 1 ? 'file' : 'files'}` : null,
                  ]
                    .filter(Boolean)
                    .join('  ·  ');

                  return (
                    <TouchableOpacity
                      key={job.id}
                      style={styles.queueCard}
                      onPress={() => navigation.navigate('MyJobsTab')}
                      activeOpacity={0.75}
                    >
                      <View
                        style={[
                          styles.dialCircle,
                          isWaiting ? styles.dialCircleWaiting : styles.dialCircleActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.dialNumber,
                            { color: isWaiting ? '#B45309' : colors.primaryDark },
                          ]}
                        >
                          {serial}
                        </Text>
                      </View>
                      <View style={styles.queueInfo}>
                        <Text style={styles.queueFileName} numberOfLines={1} ellipsizeMode="middle">
                          {firstFile}
                        </Text>
                        {Boolean(subtitle) && (
                          <Text style={styles.queueSubtitle} numberOfLines={1}>
                            {subtitle}
                          </Text>
                        )}
                      </View>
                      <StatusBadge status={job.status} />
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : (
              <View style={styles.queueEmpty}>
                <Text style={typography.caption}>No active jobs in queue</Text>
              </View>
            )}

            <Text style={styles.sectionTitle}>Recent Activity</Text>
            {savedFiles
              .filter((f) =>
                !search.trim()
                  ? true
                  : f.name.toLowerCase().includes(search.trim().toLowerCase())
              )
              .slice(0, 5)
              .map((f) => {
                const lower = f.name.toLowerCase();
                const isPdf = f.mimeType?.includes('pdf') || lower.endsWith('.pdf');
                const isImage =
                  f.mimeType?.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/.test(lower);
                return (
                  <TouchableOpacity
                    key={f.id}
                    style={styles.activityCard}
                    onPress={() =>
                      setImportedFile({
                        uri: f.uri,
                        name: f.name,
                        mimeType: f.mimeType,
                        previewUri: f.previewUri,
                        previewUris: f.previewUris,
                      })
                    }
                    activeOpacity={0.75}
                  >
                    <View style={styles.activityThumb}>
                      {isImage ? (
                        <Image source={{ uri: f.uri }} style={styles.activityThumbImg} />
                      ) : isPdf ? (
                        <PdfThumbnail uri={f.uri} />
                      ) : (
                        <Ionicons name="document-outline" size={22} color={colors.textMuted} />
                      )}
                    </View>
                    <View style={styles.activityBody}>
                      <Text style={styles.activityTitle} numberOfLines={1}>
                        {f.name}
                      </Text>
                      <Text style={styles.activityMeta}>
                        Imported · {new Date(f.createdAt).toLocaleString([], {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
          </View>
        }
        renderItem={({ item }) => (
          <JobCard
            job={item}
            onPress={() => navigation.navigate('MyJobsTab')}
          />
        )}
        ListEmptyComponent={
          savedFiles.length === 0 ? (
            <View style={styles.emptyBox}>
              <Ionicons name="document-outline" size={36} color={colors.textMuted} />
              <Text style={[typography.body, styles.emptyText]}>No recent activity</Text>
            </View>
          ) : undefined
        }
      />

      <TouchableOpacity
        style={styles.cameraFab}
        onPress={handleScanDocument}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Scan document with camera"
      >
        <Ionicons name="camera" size={26} color="#FFFFFF" />
      </TouchableOpacity>

      <DocumentViewerModal
        file={importedFile}
        onClose={() => setImportedFile(null)}
        onConversionSaved={(saved) => setSavedFiles((prev) => [saved, ...prev])}
        onRename={() => {
          getSavedFiles()
            .then(setSavedFiles)
            .catch(() => null);
        }}
        onPrint={() => {
          // Carry the previewed file over so it is attached once a station is chosen.
          const file = importedFile;
          setImportedFile(null);
          navigation.navigate(
            'StationsTab',
            file ? { files: [{ uri: file.uri, name: file.name, mimeType: file.mimeType }] } : undefined
          );
        }}
      />

      <DocumentScannerModal
        visible={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScanned={handleScanned}
      />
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
    margin: spacing.lg,
    marginBottom: spacing.sm,
    gap: spacing.sm,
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
  sendFileBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.md,
    height: 44,
    borderRadius: radii.md,
  },
  sendFileText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    color: colors.text,
  },
  list: {
    paddingHorizontal: spacing.lg,
    paddingBottom: 96,
  },
  headerBlock: {
    marginBottom: spacing.sm,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textSecondary,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  toolsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  toolCard: {
    width: '31.5%',
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.xs,
  },
  toolIcon: {
    width: 42,
    height: 42,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text,
  },
  queueList: {
    gap: spacing.sm,
  },
  queueCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.md,
  },
  dialCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  dialCircleActive: {
    borderColor: colors.primary,
    backgroundColor: '#FFFFFF',
  },
  dialCircleWaiting: {
    borderColor: '#F59E0B',
    backgroundColor: '#FFFFFF',
  },
  dialNumber: {
    fontSize: 15,
    fontWeight: '900',
  },
  queueInfo: {
    flex: 1,
    minWidth: 0,
  },
  queueFileName: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  queueSubtitle: {
    marginTop: 2,
    fontSize: 12,
    color: colors.textMuted,
  },
  queueEmpty: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  activityCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    padding: spacing.sm + 2,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.xs + 2,
    gap: spacing.md,
  },
  activityThumb: {
    width: 50,
    height: 50,
    borderRadius: radii.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  activityThumbImg: {
    width: '100%',
    height: '100%',
  },
  activityBody: {
    flex: 1,
    gap: 2,
  },
  activityTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  activityMeta: {
    fontSize: 12,
    color: colors.textMuted,
  },
  emptyBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
    gap: spacing.sm,
  },
  emptyText: {
    color: colors.textSecondary,
  },
  cameraFab: {
    position: 'absolute',
    right: spacing.xl,
    bottom: spacing.xl,
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 6,
  },
});
