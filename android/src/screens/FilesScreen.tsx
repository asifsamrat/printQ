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
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { zipSync } from 'fflate';
import { DocumentViewerModal } from '../components/DocumentViewerModal';
import { DocumentScannerModal } from '../components/DocumentScannerModal';
import { scanWithNativeScanner } from '../utils/nativeScanner';
import { PdfThumbnail } from '../components/PdfThumbnail';
import { decodeBase64, encodeBase64, readUriAsBase64 } from '../utils/base64';
import {
  deleteSavedFile,
  deleteSavedFiles,
  getSavedFiles,
  saveLocalFile,
  SavedLocalFile,
} from '../utils/savedFiles';
import { colors, radii, spacing, typography } from '../theme/theme';
import { RootStackParamList } from '../navigation/types';

type Props = NativeStackScreenProps<RootStackParamList, 'FilesTab'>;

interface FileEntry {
  key: string;
  savedId: string;
  uri: string;
  mimeType?: string;
  previewUri?: string;
  previewUris?: string[];
  name: string;
  createdAt: string;
}

function toFileEntry(file: SavedLocalFile): FileEntry {
  return {
    key: `saved-${file.id}`,
    savedId: file.id,
    uri: file.uri,
    mimeType: file.mimeType,
    previewUri: file.previewUri,
    previewUris: file.previewUris,
    name: file.name,
    createdAt: file.createdAt,
  };
}

export function FilesScreen({ navigation }: Props) {
  const [files, setFiles] = useState<FileEntry[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [selectionMode, setSelectionMode] = useState(false);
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
    previewUri?: string;
    previewUris?: string[];
  } | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const selectedFiles = files.filter((file) => selectedKeys.has(file.key));

  const toggleSelection = (key: string) => {
    setSelectionMode(true);
    setSelectedKeys((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const loadFiles = useCallback(async () => {
    try {
      const saved = await getSavedFiles();
      const entries = saved.map(toFileEntry);
      setFiles(entries);
      const availableKeys = new Set(entries.map((file) => file.key));
      setSelectedKeys((previous) => new Set([...previous].filter((key) => availableKeys.has(key))));
    } catch {
      Alert.alert('Files unavailable', 'Could not load your saved files.');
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

  const handleScanned = (saved: SavedLocalFile) => {
    setFiles((prev) => [toFileEntry(saved), ...prev]);
    setPreviewFile({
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

  const handleImportFile = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      multiple: false,
      copyToCacheDirectory: true,
    });
    if (!result.canceled && result.assets?.[0]) {
      const asset = result.assets[0];
      try {
        const saved = await saveLocalFile({
          uri: asset.uri,
          name: asset.name,
          mimeType: asset.mimeType,
        });
        setFiles((prev) => [toFileEntry(saved), ...prev]);
        setPreviewFile({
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
      try {
        const saved = await saveLocalFile({
          uri: asset.uri,
          name: asset.fileName || `Image_${Date.now()}.jpg`,
          mimeType: asset.mimeType || 'image/jpeg',
        });
        setFiles((prev) => [toFileEntry(saved), ...prev]);
        setPreviewFile({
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

  const handleDeleteLocal = (entry: FileEntry) => {
    Alert.alert('Delete Local File', `Remove "${entry.name}" from this device?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteSavedFile(entry.savedId);
            setFiles((prev) => prev.filter((f) => f.key !== entry.key));
          } catch {
            Alert.alert('Delete failed', `Could not delete "${entry.name}".`);
          }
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

  const toggleFilteredSelection = () => {
    const allSelected =
      filtered.length > 0 && filtered.every((file) => selectedKeys.has(file.key));
    setSelectedKeys((previous) => {
      const next = new Set(previous);
      filtered.forEach((file) => {
        if (allSelected) next.delete(file.key);
        else next.add(file.key);
      });
      return next;
    });
  };

  const handleShareSelected = async () => {
    if (selectedFiles.length === 0) return;
    try {
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert('Sharing unavailable', 'Sharing is not available on this device.');
        return;
      }

      const archiveEntries: Record<string, Uint8Array> = {};
      const usedNames = new Set<string>();
      for (const [index, file] of selectedFiles.entries()) {
        // Handles both file:// and content:// URIs (imports that could not be copied locally).
        const base64 = await readUriAsBase64(file.uri);
        const safeName = file.name.replace(/[\\/:*?"<>|]/g, '_') || `file-${index + 1}`;
        const dot = safeName.lastIndexOf('.');
        const stem = dot > 0 ? safeName.slice(0, dot) : safeName;
        const extension = dot > 0 ? safeName.slice(dot) : '';
        let archiveName = safeName;
        let suffix = 2;
        while (usedNames.has(archiveName.toLowerCase())) {
          archiveName = `${stem} (${suffix})${extension}`;
          suffix += 1;
        }
        usedNames.add(archiveName.toLowerCase());
        archiveEntries[archiveName] = decodeBase64(base64);
      }

      const directory = FileSystem.cacheDirectory || FileSystem.documentDirectory;
      if (!directory) throw new Error('App storage is unavailable.');
      const archiveUri = `${directory}PrintQ-files-${Date.now()}.zip`;
      await FileSystem.writeAsStringAsync(
        archiveUri,
        encodeBase64(zipSync(archiveEntries)),
        { encoding: FileSystem.EncodingType.Base64 }
      );
      await Sharing.shareAsync(archiveUri, {
        dialogTitle: `Share ${selectedFiles.length} files`,
        mimeType: 'application/zip',
        UTI: 'public.zip-archive',
      });
    } catch (error) {
      Alert.alert(
        'Share failed',
        error instanceof Error ? error.message : 'Could not prepare the selected files.'
      );
    }
  };

  const handleDeleteSelected = () => {
    Alert.alert(
      'Delete selected files',
      `Remove ${selectedFiles.length} selected files from this device?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              const remaining = await deleteSavedFiles(
                selectedFiles.map((file) => file.savedId)
              );
              setFiles(remaining.map(toFileEntry));
              setSelectedKeys(new Set());
              setSelectionMode(false);
            } catch {
              Alert.alert('Delete failed', 'Could not delete the selected files.');
            }
          },
        },
      ]
    );
  };

  const handlePrintSelected = () => {
    if (selectedFiles.length === 0) return;
    navigation.navigate('StationsTab', {
      files: selectedFiles.map(({ uri, name, mimeType }) => ({ uri, name, mimeType })),
    });
    setSelectedKeys(new Set());
    setSelectionMode(false);
  };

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

      {selectionMode ? (
        <View style={styles.selectionToolbar}>
          <View style={styles.selectionHeader}>
            <Text style={styles.listHeaderTitle}>{selectedKeys.size} selected</Text>
            <TouchableOpacity
              style={styles.textAction}
              onPress={toggleFilteredSelection}
              accessibilityRole="button"
              accessibilityLabel="Select or deselect all filtered files"
            >
              <Text style={styles.textActionLabel}>
                {filtered.length > 0 && filtered.every((file) => selectedKeys.has(file.key))
                  ? 'Deselect all'
                  : 'Select all'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.textAction}
              onPress={() => {
                setSelectedKeys(new Set());
                setSelectionMode(false);
              }}
              accessibilityRole="button"
              accessibilityLabel="Exit file selection"
            >
              <Text style={styles.textActionLabel}>Done</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.selectionActions}>
            <TouchableOpacity
              style={[
                styles.actionButton,
                selectedFiles.length === 0 && styles.actionDisabled,
              ]}
              onPress={handleShareSelected}
              disabled={selectedFiles.length === 0}
              accessibilityRole="button"
              accessibilityLabel="Share selected files as a ZIP archive"
            >
              <Ionicons name="share-social-outline" size={19} color={colors.primary} />
              <Text style={styles.actionLabel}>Share</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.actionButton,
                selectedFiles.length === 0 && styles.actionDisabled,
              ]}
              onPress={handlePrintSelected}
              disabled={selectedFiles.length === 0}
              accessibilityRole="button"
              accessibilityLabel="Print selected files"
            >
              <Ionicons name="print-outline" size={19} color={colors.primary} />
              <Text style={styles.actionLabel}>Print</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.actionButton,
                selectedFiles.length === 0 && styles.actionDisabled,
              ]}
              onPress={handleDeleteSelected}
              disabled={selectedFiles.length === 0}
              accessibilityRole="button"
              accessibilityLabel="Delete selected files"
            >
              <Ionicons name="trash-outline" size={19} color={colors.danger} />
              <Text style={[styles.actionLabel, { color: colors.danger }]}>Delete</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <View style={styles.listHeaderRow}>
          <Text style={styles.listHeaderTitle}>Files ({filtered.length})</Text>
          <View style={styles.listHeaderActions}>
            <TouchableOpacity
              style={styles.headerAction}
              onPress={() => {
                setSelectionMode(true);
                setSelectedKeys(new Set());
              }}
              accessibilityRole="button"
              accessibilityLabel="Select multiple files"
            >
              <Ionicons name="checkbox-outline" size={18} color={colors.primary} />
              <Text style={styles.textActionLabel}>Select</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.headerAction}
              onPress={() => setSortMenuOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Sort files"
            >
              <Ionicons name="swap-vertical-outline" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>
        </View>
      )}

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
            const isSelected = selectedKeys.has(item.key);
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
                style={[styles.fileRow, isSelected && styles.fileRowSelected]}
                onPress={() => {
                  if (selectionMode) toggleSelection(item.key);
                  else
                    setPreviewFile({
                      uri: item.uri,
                      name: item.name,
                      mimeType: item.mimeType,
                      previewUri: item.previewUri,
                      previewUris: item.previewUris,
                    });
                }}
                onLongPress={() => toggleSelection(item.key)}
                activeOpacity={0.7}
                accessibilityRole={selectionMode ? 'checkbox' : 'button'}
                accessibilityState={{ selected: isSelected }}
                accessibilityLabel={
                  selectionMode
                    ? `${isSelected ? 'Selected' : 'Not selected'} ${displayName}`
                    : `Open ${displayName}`
                }
              >
                <View style={styles.thumbBox}>
                  {isImage ? (
                    <Image source={{ uri: item.uri }} style={styles.thumbImage} />
                  ) : isPdf ? (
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
                      {pageCounts[item.key] ?? 1}
                    </Text>
                  </View>
                </View>

                {selectionMode ? (
                  <View style={styles.selectionIndicator}>
                    <Ionicons
                      name={isSelected ? 'checkbox' : 'square-outline'}
                      size={22}
                      color={isSelected ? colors.primary : colors.textMuted}
                    />
                  </View>
                ) : (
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
        onConversionSaved={(saved) => setFiles((prev) => [toFileEntry(saved), ...prev])}
        onRename={() => void loadFiles()}
        onPrint={() => {
          // Carry the previewed file over so it is attached once a station is chosen.
          const file = previewFile;
          setPreviewFile(null);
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
  listHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  headerAction: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.xs,
  },
  listHeaderTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  selectionToolbar: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  selectionHeader: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  textAction: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.xs,
  },
  textActionLabel: {
    color: colors.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  selectionActions: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  actionButton: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  actionDisabled: {
    opacity: 0.45,
  },
  actionLabel: {
    color: colors.text,
    fontSize: 13,
    fontWeight: '600',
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
  fileRowSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryLight,
  },
  selectionIndicator: {
    minWidth: 48,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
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
