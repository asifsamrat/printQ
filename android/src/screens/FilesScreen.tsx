import React, { useCallback, useLayoutEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Modal,
  Pressable,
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
import { DocumentViewerModal } from '../components/DocumentViewerModal';
import { DocumentScannerModal } from '../components/DocumentScannerModal';
import { PdfThumbnail } from '../components/PdfThumbnail';
import { getLocalJobs } from '../utils/localJobs';
import { deleteSavedFile, getSavedFiles, saveLocalFile } from '../utils/savedFiles';
import { colors, radii, spacing, typography } from '../theme/theme';
import { RootStackParamList } from '../navigation/types';

type Props = NativeStackScreenProps<RootStackParamList, 'FilesTab'>;

interface FileEntry {
  key: string;
  savedId?: string;
  jobId?: string;
  uri?: string;
  mimeType?: string;
  name: string;
  totalPages?: number;
  createdAt: string;
}

export function FilesScreen({ navigation }: Props) {
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [pageCounts, setPageCounts] = useState<Record<string, number>>({});
  const [sortOrder, setSortOrder] = useState<'newest' | 'oldest'>('newest');
  const [sortMenuOpen, setSortMenuOpen] = useState(false);

  useLayoutEffect(() => {
    navigation.setOptions({
      headerTitle: () => (
        <View style={styles.headerSearchBox}>
          <Ionicons name="search" size={16} color={colors.textMuted} />
          <TextInput
            style={styles.headerSearchInput}
            placeholder="Search files..."
            placeholderTextColor={colors.textMuted}
            value={query}
            onChangeText={setQuery}
            accessibilityLabel="Search local files"
            returnKeyType="search"
          />
          {query.length > 0 && (
            <TouchableOpacity
              onPress={() => setQuery('')}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel="Clear file search"
            >
              <Ionicons name="close-circle" size={16} color={colors.textMuted} />
            </TouchableOpacity>
          )}
        </View>
      ),
    });
  }, [navigation, query]);
  const [previewFile, setPreviewFile] = useState<{
    uri: string;
    name: string;
    mimeType?: string;
  } | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);

  const loadFiles = useCallback(async () => {
    try {
      const entries: FileEntry[] = [];
      const seenKeys = new Set<string>();
      const saved = await getSavedFiles();
      saved.forEach((s) => {
        entries.push({
          key: `saved-${s.id}`,
          savedId: s.id,
          uri: s.uri,
          mimeType: s.mimeType,
          name: s.name,
          createdAt: s.createdAt,
        });
        seenKeys.add(s.name.toLowerCase());
      });

      const localJobs = await getLocalJobs();
      localJobs.forEach((job) => {
        const names = job.file_names?.length
          ? job.file_names
          : job.file_name
          ? [job.file_name]
          : [];
        names.forEach((name, idx) => {
          if (seenKeys.has(name.toLowerCase())) return;
          seenKeys.add(name.toLowerCase());
          entries.push({
            key: `job-${job.id}-${idx}`,
            jobId: job.id,
            name,
            totalPages: job.total_pages,
            createdAt: job.created_at,
          });
        });
      });

      setFiles(entries);
    } catch {
      // Keep current list
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadFiles();
    }, [loadFiles])
  );

  const handleScanDocument = () => {
    setScannerOpen(true);
  };

  const handleImportFile = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      multiple: false,
      copyToCacheDirectory: true,
    });
    if (!result.canceled && result.assets?.[0]) {
      const asset = result.assets[0];
      const saved = await saveLocalFile({
        uri: asset.uri,
        name: asset.name,
        mimeType: asset.mimeType,
      });
      setFiles((prev) => [
        {
          key: `saved-${saved.id}`,
          savedId: saved.id,
          uri: saved.uri,
          mimeType: saved.mimeType,
          name: saved.name,
          createdAt: saved.createdAt,
        },
        ...prev,
      ]);
      setPreviewFile({ uri: saved.uri, name: saved.name, mimeType: saved.mimeType });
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
      const saved = await saveLocalFile({
        uri: asset.uri,
        name: asset.fileName || `Image_${Date.now()}.jpg`,
        mimeType: asset.mimeType || 'image/jpeg',
      });
      setFiles((prev) => [
        {
          key: `saved-${saved.id}`,
          savedId: saved.id,
          uri: saved.uri,
          mimeType: saved.mimeType,
          name: saved.name,
          createdAt: saved.createdAt,
        },
        ...prev,
      ]);
      setPreviewFile({ uri: saved.uri, name: saved.name, mimeType: saved.mimeType });
    }
  };

  const handleDeleteLocal = (entry: FileEntry) => {
    if (!entry.savedId) return;
    Alert.alert('Delete Local File', `Remove "${entry.name}" from this device?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteSavedFile(entry.savedId!);
          setFiles((prev) => prev.filter((f) => f.key !== entry.key));
        },
      },
    ]);
  };

  const filtered = files
    .filter((f) => f.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => {
      const ta = new Date(a.createdAt).getTime();
      const tb = new Date(b.createdAt).getTime();
      return sortOrder === 'newest' ? tb - ta : ta - tb;
    });

  return (
    <View style={styles.container}>
      <View style={styles.importRow}>
        <TouchableOpacity style={styles.importCard} onPress={handleScanDocument} activeOpacity={0.75}>
          <View style={[styles.importIcon, { backgroundColor: colors.primary }]}>
            <Ionicons name="scan-outline" size={22} color="#FFFFFF" />
          </View>
          <Text style={styles.importLabel}>Scan</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.importCard} onPress={handleImportFile} activeOpacity={0.75}>
          <View style={[styles.importIcon, { backgroundColor: colors.warning }]}>
            <Ionicons name="folder-open-outline" size={22} color="#FFFFFF" />
          </View>
          <Text style={styles.importLabel}>Import File</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.importCard} onPress={handleImportImage} activeOpacity={0.75}>
          <View style={[styles.importIcon, { backgroundColor: colors.success }]}>
            <Ionicons name="image-outline" size={22} color="#FFFFFF" />
          </View>
          <Text style={styles.importLabel}>Import Image</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.listHeaderRow}>
        <Text style={styles.listHeaderTitle}>Files ({filtered.length})</Text>
        <TouchableOpacity
          onPress={() => setSortMenuOpen(true)}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="button"
          accessibilityLabel="Sort files"
        >
          <Ionicons name="swap-vertical-outline" size={20} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.key}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                loadFiles();
              }}
              colors={[colors.primary]}
            />
          }
          renderItem={({ item }) => {
            const lower = item.name.toLowerCase();
            const isPdf = item.mimeType?.includes('pdf') || lower.endsWith('.pdf');
            const isImage =
              item.mimeType?.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/.test(lower);
            const hasExt = /\.[a-zA-Z0-9]{2,5}$/.test(item.name);
            const inferredExt = isPdf ? '.pdf' : isImage ? '.jpg' : '';
            const displayName = !hasExt && inferredExt ? `${item.name}${inferredExt}` : item.name;
            const dateStr = new Date(item.createdAt).toLocaleString([], {
              day: '2-digit',
              month: '2-digit',
              year: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            });

            return (
              <TouchableOpacity
                style={styles.fileRow}
                onPress={() => {
                  if (item.uri) {
                    setPreviewFile({ uri: item.uri, name: item.name, mimeType: item.mimeType });
                  } else if (item.jobId) {
                    navigation.navigate('MyJobsTab');
                  }
                }}
                activeOpacity={0.7}
              >
                <View style={styles.thumbBox}>
                  {isImage && item.uri ? (
                    <Image source={{ uri: item.uri }} style={styles.thumbImage} />
                  ) : isPdf && item.uri ? (
                    <PdfThumbnail
                      uri={item.uri}
                      onPageCount={(count) =>
                        setPageCounts((prev) =>
                          prev[item.key] === count ? prev : { ...prev, [item.key]: count }
                        )
                      }
                    />
                  ) : (
                    <Ionicons
                      name={isPdf ? 'document-text-outline' : 'document-outline'}
                      size={26}
                      color={colors.textMuted}
                    />
                  )}
                </View>

                <View style={styles.fileInfo}>
                  <Text style={styles.fileName} numberOfLines={1}>
                    {displayName}
                  </Text>
                  <View style={styles.metaRow}>
                    <Text style={styles.fileDate}>{dateStr}</Text>
                    <Text style={styles.metaSep}>|</Text>
                    <Ionicons name="copy-outline" size={12} color={colors.textMuted} />
                    <Text style={styles.fileDate}>
                      {pageCounts[item.key] ?? item.totalPages ?? 1}
                    </Text>
                  </View>
                </View>

                {item.savedId && (
                  <TouchableOpacity
                    onPress={() => handleDeleteLocal(item)}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    style={styles.deleteBtn}
                    accessibilityRole="button"
                    accessibilityLabel={`Delete ${displayName}`}
                  >
                    <Ionicons name="trash-outline" size={18} color={colors.textMuted} />
                  </TouchableOpacity>
                )}
              </TouchableOpacity>
            );
          }}
          ListEmptyComponent={
            <View style={styles.center}>
              <Ionicons name="folder-open-outline" size={40} color={colors.textMuted} />
              <Text style={[typography.body, styles.emptyText]}>No files yet</Text>
            </View>
          }
        />
      )}
      <DocumentViewerModal
        file={previewFile}
        onClose={() => setPreviewFile(null)}
        onPrint={() => {
          setPreviewFile(null);
          navigation.navigate('StationsTab');
        }}
      />

      <DocumentScannerModal
        visible={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScanned={(saved) => {
          setFiles((prev) => [
            {
              key: `saved-${saved.id}`,
              savedId: saved.id,
              uri: saved.uri,
              mimeType: saved.mimeType,
              name: saved.name,
              createdAt: saved.createdAt,
            },
            ...prev,
          ]);
          setPreviewFile({ uri: saved.uri, name: saved.name, mimeType: saved.mimeType });
        }}
      />

      <Modal
        visible={sortMenuOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setSortMenuOpen(false)}
      >
        <Pressable style={styles.sortBackdrop} onPress={() => setSortMenuOpen(false)}>
          <Pressable style={styles.sortCard} onPress={(e) => e.stopPropagation()}>
            {[
              { key: 'newest' as const, label: 'Newest' },
              { key: 'oldest' as const, label: 'Oldest' },
            ].map((opt) => (
              <TouchableOpacity
                key={opt.key}
                style={styles.sortOption}
                onPress={() => {
                  setSortOrder(opt.key);
                  setSortMenuOpen(false);
                }}
              >
                <Text
                  style={[
                    styles.sortOptionText,
                    sortOrder === opt.key && styles.sortOptionActive,
                  ]}
                >
                  {opt.label}
                </Text>
              </TouchableOpacity>
            ))}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  importRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginTop: spacing.sm,
  },
  importCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.xs,
  },
  importIcon: {
    width: 42,
    height: 42,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  importLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.text,
  },
  listHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  listHeaderTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  sortBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.25)',
    justifyContent: 'center',
    paddingHorizontal: spacing.xl * 2,
  },
  sortCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: spacing.xs,
  },
  sortOption: {
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.lg,
  },
  sortOptionText: {
    fontSize: 15,
    color: colors.text,
  },
  sortOptionActive: {
    color: colors.primary,
    fontWeight: '700',
  },
  headerSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    height: 38,
    width: 240,
    gap: spacing.xs,
  },
  headerSearchInput: {
    flex: 1,
    fontSize: 14,
    color: colors.text,
    paddingVertical: 0,
  },
  list: {
    padding: spacing.lg,
    paddingTop: spacing.sm,
    flexGrow: 1,
  },
  fileRow: {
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
  thumbBox: {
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
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  pdfBadge: {
    position: 'absolute',
    top: 4,
    left: 4,
    backgroundColor: '#DC2626',
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 3,
  },
  pdfBadgeText: {
    color: '#FFFFFF',
    fontSize: 8,
    fontWeight: '800',
  },
  fileInfo: {
    flex: 1,
    gap: 4,
  },
  fileName: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
  },
  fileDate: {
    fontSize: 12,
    color: colors.textMuted,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  metaSep: {
    fontSize: 12,
    color: colors.border,
  },
  deleteBtn: {
    alignSelf: 'center',
    padding: 6,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 64,
    gap: spacing.sm,
  },
  emptyText: {
    color: colors.textSecondary,
  },
});
