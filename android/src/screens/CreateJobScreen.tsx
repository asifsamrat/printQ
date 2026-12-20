import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import * as Sharing from 'expo-sharing';
import { Ionicons } from '@expo/vector-icons';
import { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useHeaderHeight } from '@react-navigation/elements';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DocumentViewerModal } from '../components/DocumentViewerModal';
import { displayFileName } from '../utils/jobFiles';
import { createPrintJob, PickedFile } from '../api/printJobs';
import { addLocalNotification, upsertLocalJob } from '../utils/localJobs';
import { getSavedFiles, saveLocalFile, SavedLocalFile } from '../utils/savedFiles';
import { useAuth } from '../context/AuthContext';
import { colors, radii, spacing } from '../theme/theme';
import { ColorMode, PaperSize } from '../types/api';
import { RootStackParamList } from '../navigation/types';

type Props = NativeStackScreenProps<RootStackParamList, 'CreateJob'>;

const PAPER_SIZES: PaperSize[] = ['A4', 'A3', 'A5', 'LETTER', 'LEGAL'];

// Where "Choose" / "Add more files" picks from: files already saved in this app (scans,
// imports, earlier uploads) or the phone's own storage.
type FileSource = 'app' | 'device';

const FILE_SOURCES: { value: FileSource; label: string }[] = [
  { value: 'app', label: 'This App' },
  { value: 'device', label: 'This Device' },
];

export function CreateJobScreen({ route, navigation }: Props) {
  const { station } = route.params;
  const { user, guestName, hasBackendSession, addGuestJobId } = useAuth();
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();

  const [files, setFiles] = useState<PickedFile[]>(route.params.files || []);
  const [copiesText, setCopiesText] = useState('1');
  const [colorMode, setColorMode] = useState<ColorMode>('BLACK_WHITE');
  const [paperSize, setPaperSize] = useState<PaperSize>('A4');
  const [doubleSided, setDoubleSided] = useState(false);
  const [isUrgent, setIsUrgent] = useState(false);
  const [message, setMessage] = useState('');
  const [customCopies, setCustomCopies] = useState(false);
  const [dropdown, setDropdown] = useState<'copies' | 'color' | 'paper' | null>(null);
  const [previewFile, setPreviewFile] = useState<PickedFile | null>(null);
  const [anchor, setAnchor] = useState({ x: 0, y: 0, width: 120, height: 44 });
  const [submitting, setSubmitting] = useState(false);
  const [fileSource, setFileSource] = useState<FileSource>('app');
  const [appPickerOpen, setAppPickerOpen] = useState(false);
  const [appFiles, setAppFiles] = useState<SavedLocalFile[] | null>(null);
  const [appSelection, setAppSelection] = useState<Set<string>>(new Set());

  const copiesRef = useRef<any>(null);
  const colorRef = useRef<any>(null);
  const paperRef = useRef<any>(null);

  const openDropdown = (type: 'copies' | 'color' | 'paper', ref: React.RefObject<any>) => {
    ref.current?.measureInWindow((x: number, y: number, width: number, height: number) => {
      setAnchor({ x, y, width, height });
      setDropdown(type);
    });
  };

  const pickFiles = () => (fileSource === 'app' ? openAppPicker() : pickDeviceFiles());

  const openAppPicker = async () => {
    setAppSelection(new Set());
    setAppFiles(null);
    setAppPickerOpen(true);
    const saved = await getSavedFiles();
    setAppFiles([...saved].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')));
  };

  const toggleAppFile = (id: string) => {
    setAppSelection((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const attachAppFiles = () => {
    const chosen = (appFiles || []).filter((f) => appSelection.has(f.id));
    setFiles((prev) => {
      const attached = new Set(prev.map((f) => f.uri));
      return [
        ...prev,
        ...chosen
          .filter((f) => !attached.has(f.uri))
          .map((f) => ({ uri: f.uri, name: f.name, mimeType: f.mimeType })),
      ];
    });
    setAppPickerOpen(false);
  };

  const browseDeviceInstead = () => {
    setAppPickerOpen(false);
    setFileSource('device');
    pickDeviceFiles();
  };

  const pickDeviceFiles = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      multiple: true,
      copyToCacheDirectory: true,
    });
    if (!result.canceled && result.assets) {
      const picked = result.assets.map((a) => ({
        uri: a.uri,
        name: displayFileName(a.name),
        mimeType: a.mimeType,
      }));
      setFiles((prev) => [...prev, ...picked]);
    }
  };

  const removeFile = (index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const getFileIcon = (file: PickedFile): { name: keyof typeof Ionicons.glyphMap; color: string } => {
    const lower = file.name.toLowerCase();
    const mime = (file.mimeType || '').toLowerCase();
    if (mime.includes('pdf') || lower.endsWith('.pdf')) {
      return { name: 'document-text', color: '#DC2626' };
    }
    if (mime.includes('word') || lower.endsWith('.doc') || lower.endsWith('.docx')) {
      return { name: 'document', color: '#2563EB' };
    }
    if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/.test(lower)) {
      return { name: 'image', color: '#16A34A' };
    }
    return { name: 'document-outline', color: colors.textSecondary };
  };

  const handlePreviewFile = (file: PickedFile) => {
    setPreviewFile(file);
  };

  const cycleColor = () => {
    setColorMode((prev) => (prev === 'BLACK_WHITE' ? 'COLOR' : 'BLACK_WHITE'));
  };

  const cyclePaperSize = () => {
    const idx = PAPER_SIZES.indexOf(paperSize);
    setPaperSize(PAPER_SIZES[(idx + 1) % PAPER_SIZES.length]);
  };

  const handleSubmit = async () => {
    if (files.length === 0) {
      Alert.alert('Select a file', 'Please attach at least one document or image.');
      return;
    }

    const copies = Math.max(1, parseInt(copiesText, 10) || 1);

    setSubmitting(true);
    try {
      const displayName = user?.name || guestName;
      const job = await createPrintJob({
        stationId: station.id,
        copies,
        colorMode,
        paperSize,
        doubleSided,
        isUrgent,
        guestName: hasBackendSession ? undefined : displayName,
        message: message.trim() || undefined,
        files,
      });

      // Persist sent files & job snapshot locally so they remain accessible offline
      // Files picked from this app are already saved; only keep a copy of device files.
      const alreadySaved = new Set((await getSavedFiles()).map((f) => f.uri));
      await Promise.all(
        files.filter((f) => !alreadySaved.has(f.uri)).map((f) =>
          saveLocalFile({ uri: f.uri, name: f.name, mimeType: f.mimeType }).catch(() => null)
        )
      );

      if (job?.id) {
        const fileNames = files.map((f) => f.name);
        await upsertLocalJob({
          id: job.id,
          station_id: station.id,
          station_name: station.name,
          station_email: station.owner_email || station.address,
          station_is_open: station.is_open,
          file_name: fileNames[0],
          file_names: fileNames,
          files: job.files,
          serial_number: job.serial_number,
          status: job.status || 'QUEUED',
          copies,
          color_mode: colorMode,
          paper_size: paperSize,
          double_sided: doubleSided,
          total_pages: job.total_pages,
          message: message.trim() || undefined,
          created_at: job.created_at || new Date().toISOString(),
        });
        await addLocalNotification({
          title: `Sent to ${station.name}`,
          message: `${fileNames[0]}${fileNames.length > 1 ? ` +${fileNames.length - 1} more` : ''} queued (#${
            job.serial_number ?? '—'
          }).`,
          type: 'JOB_SENT',
        });
        if (!hasBackendSession) {
          await addGuestJobId(job.id);
        }
      }
      navigation.navigate('MainTabs', { screen: 'MyJobsTab' });
    } catch (err: any) {
      Alert.alert('Upload Failed', err?.message || 'Could not submit print job.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    // The form fills the screen without scrolling; the Attached Document area takes the spare
    // height. Android apps are edge-to-edge, so the window no longer shrinks for the keyboard:
    // the KeyboardAvoidingView does it, shrinking the document area so the message box and the
    // button stay above the keyboard.
    <KeyboardAvoidingView
      style={styles.container}
      behavior="padding"
      keyboardVerticalOffset={headerHeight}
    >
      <View
        style={[
          styles.content,
          // Keep the button clear of the system navigation bar / gesture area.
          { paddingBottom: styles.content.paddingBottom + insets.bottom },
        ]}
      >
        {/* To: Station Profile */}
        <View style={styles.partyCard}>
          <Text style={styles.partyTag}>To</Text>
          <View style={styles.partyRow}>
            <View style={styles.avatar}>
              <Text style={styles.avatarInitial}>
                {station.name?.trim().charAt(0).toUpperCase() || 'P'}
              </Text>
            </View>
            <View style={styles.partyInfo}>
              <Text style={styles.partyName}>{station.name}</Text>
              <Text style={styles.partySub} numberOfLines={1}>
                {station.address}
              </Text>
            </View>
          </View>
        </View>

        {/* Attached Document: takes the spare height; its file list scrolls inside it */}
        <View style={[styles.section, styles.attachSection]}>
          <View style={styles.attachHeader}>
            <Text style={[styles.sectionLabel, styles.attachLabel]}>Attached Document</Text>
            <View style={styles.sourceToggle} accessibilityRole="radiogroup">
              {FILE_SOURCES.map((opt) => {
                const active = fileSource === opt.value;
                return (
                  <TouchableOpacity
                    key={opt.value}
                    style={[styles.sourceOption, active && styles.sourceOptionActive]}
                    onPress={() => setFileSource(opt.value)}
                    activeOpacity={0.8}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={`Choose files from ${opt.label}`}
                  >
                    <Text style={[styles.sourceText, active && styles.sourceTextActive]}>
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
          {files.length === 0 ? (
            <TouchableOpacity style={styles.uploadBtn} onPress={pickFiles}>
              <Ionicons
                name={fileSource === 'app' ? 'folder-open-outline' : 'cloud-upload-outline'}
                size={26}
                color={colors.primary}
              />
              <Text style={styles.uploadBtnText}>
                {fileSource === 'app' ? 'Choose from files in this app' : 'Choose PDF, Document or Image'}
              </Text>
            </TouchableOpacity>
          ) : (
            <>
              <ScrollView style={styles.filesList} keyboardShouldPersistTaps="handled">
                {files.map((file, idx) => {
                  const icon = getFileIcon(file);
                  return (
                    <TouchableOpacity
                      key={`${file.uri}-${idx}`}
                      style={styles.fileRow}
                      onPress={() => handlePreviewFile(file)}
                      activeOpacity={0.75}
                      accessibilityRole="button"
                      accessibilityLabel={`Preview ${file.name}`}
                    >
                      <Ionicons name={icon.name} size={20} color={icon.color} />
                      <Text style={styles.fileName} numberOfLines={1}>
                        {file.name}
                      </Text>
                      <TouchableOpacity
                        onPress={() => removeFile(idx)}
                        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${file.name}`}
                      >
                        <Ionicons name="close-circle" size={20} color={colors.textMuted} />
                      </TouchableOpacity>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              <TouchableOpacity style={styles.addMoreBtn} onPress={pickFiles}>
                <Ionicons name="add-circle-outline" size={18} color={colors.primary} />
                <Text style={styles.addMoreText}>Add more files</Text>
              </TouchableOpacity>
            </>
          )}
        </View>

        {/* Print Settings: Copies, Color, Paper Size, Double-sided, Urgent */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Print Settings</Text>
          <View style={styles.gridRow}>
            <View style={styles.colCopies}>
              <Text style={styles.gridTitle}>Copies</Text>
              {customCopies ? (
                <View ref={copiesRef} style={styles.customCopiesWrap}>
                  <TextInput
                    style={styles.customCopiesInput}
                    keyboardType="number-pad"
                    value={copiesText}
                    onChangeText={(t) => setCopiesText(t.replace(/[^0-9]/g, ''))}
                    placeholder="1"
                    placeholderTextColor={colors.textMuted}
                    autoFocus
                  />
                  <TouchableOpacity onPress={() => openDropdown('copies', copiesRef)} hitSlop={6}>
                    <Ionicons name="chevron-down" size={15} color={colors.textSecondary} />
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity
                  ref={copiesRef as any}
                  style={styles.gridSelect}
                  onPress={() => openDropdown('copies', copiesRef)}
                  activeOpacity={0.75}
                >
                  <Text style={styles.gridSelectText}>{copiesText || '1'}</Text>
                  <Ionicons name="chevron-down" size={15} color={colors.textSecondary} />
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.colColor}>
              <Text style={styles.gridTitle}>Color</Text>
              <TouchableOpacity
                ref={colorRef as any}
                style={styles.gridSelect}
                onPress={() => openDropdown('color', colorRef)}
                activeOpacity={0.75}
              >
                <Text style={styles.gridSelectText}>
                  {colorMode === 'COLOR' ? 'Color' : 'B&W'}
                </Text>
                <Ionicons name="chevron-down" size={15} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.colPaper}>
              <Text style={styles.gridTitle}>Paper Size</Text>
              <TouchableOpacity
                ref={paperRef as any}
                style={styles.gridSelect}
                onPress={() => openDropdown('paper', paperRef)}
                activeOpacity={0.75}
              >
                <Text style={styles.gridSelectText}>{paperSize}</Text>
                <Ionicons name="chevron-down" size={15} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
          </View>

          {/* Radio Buttons for Double-sided & Urgent */}
          <View style={styles.radioGroupRow}>
            <TouchableOpacity
              style={styles.radioRow}
              onPress={() => setDoubleSided((v) => !v)}
              activeOpacity={0.75}
              accessibilityRole="checkbox"
              accessibilityLabel="Double-sided printing"
              accessibilityState={{ checked: doubleSided }}
            >
              <View style={[styles.radioOuter, doubleSided && styles.radioOuterActive]}>
                {doubleSided && <View style={styles.radioInner} />}
              </View>
              <Text style={styles.radioLabel}>Double-sided</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.radioRow, isUrgent && styles.radioRowUrgentActive]}
              onPress={() => setIsUrgent((v) => !v)}
              activeOpacity={0.75}
              accessibilityRole="checkbox"
              accessibilityLabel="Mark print job as urgent"
              accessibilityState={{ checked: isUrgent }}
            >
              <View style={[styles.radioOuter, isUrgent && styles.radioOuterUrgentActive]}>
                {isUrgent && <View style={styles.radioInnerUrgent} />}
              </View>
              <Text style={[styles.radioLabel, isUrgent && styles.radioLabelUrgentActive]}>
                Urgent
              </Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Message (Optional) */}
        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Message (Optional)</Text>
          <TextInput
            style={styles.textArea}
            placeholder="Add any print instructions..."
            placeholderTextColor={colors.textMuted}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
            value={message}
            onChangeText={setMessage}
          />
        </View>

        <TouchableOpacity
          style={[styles.submitBtn, submitting && styles.submitBtnDisabled]}
          onPress={handleSubmit}
          disabled={submitting}
          accessibilityRole="button"
          accessibilityLabel="Send print job to queue"
          accessibilityState={{ disabled: submitting, busy: submitting }}
        >
          {submitting ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.submitText}>Send to Queue</Text>
          )}
        </TouchableOpacity>
      </View>

      <Modal
        visible={dropdown !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setDropdown(null)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setDropdown(null)}>
          <Pressable
            style={[
              styles.dropdownMenu,
              {
                top: anchor.y + anchor.height + 4,
                left: anchor.x,
                width: anchor.width,
              },
            ]}
            onPress={(e) => e.stopPropagation()}
          >
            <ScrollView style={styles.dropdownScroll} nestedScrollEnabled>
              {dropdown === 'copies' ? (
                <>
                {Array.from({ length: 10 }, (_, i) => String(i + 1)).map((num) => (
                  <TouchableOpacity
                    key={num}
                    style={styles.modalOption}
                    onPress={() => {
                      setCopiesText(num);
                      setCustomCopies(false);
                      setDropdown(null);
                    }}
                  >
                    <Text
                      style={[
                        styles.modalOptionText,
                        !customCopies && copiesText === num && styles.modalOptionActive,
                      ]}
                    >
                      {num}
                    </Text>
                  </TouchableOpacity>
                ))}
                <TouchableOpacity
                  style={styles.modalOption}
                  onPress={() => {
                    setCustomCopies(true);
                    setDropdown(null);
                  }}
                >
                  <Text
                    style={[
                      styles.modalOptionText,
                      customCopies && styles.modalOptionActive,
                    ]}
                  >
                    Custom
                  </Text>
                </TouchableOpacity>
              </>
            ) : dropdown === 'color'
              ? [
                  { value: 'BLACK_WHITE' as ColorMode, label: 'Black & White' },
                  { value: 'COLOR' as ColorMode, label: 'Color' },
                ].map((opt) => (
                  <TouchableOpacity
                    key={opt.value}
                    style={styles.modalOption}
                    onPress={() => {
                      setColorMode(opt.value);
                      setDropdown(null);
                    }}
                  >
                    <Text
                      style={[
                        styles.modalOptionText,
                        colorMode === opt.value && styles.modalOptionActive,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                ))
              : PAPER_SIZES.map((size) => (
                  <TouchableOpacity
                    key={size}
                    style={styles.modalOption}
                    onPress={() => {
                      setPaperSize(size);
                      setDropdown(null);
                    }}
                  >
                    <Text
                      style={[
                        styles.modalOptionText,
                        paperSize === size && styles.modalOptionActive,
                      ]}
                    >
                      {size}
                    </Text>
                  </TouchableOpacity>
                ))}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={appPickerOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setAppPickerOpen(false)}
      >
        <Pressable style={styles.sheetBackdrop} onPress={() => setAppPickerOpen(false)}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetHandle} />
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Files in this app</Text>
              <TouchableOpacity
                onPress={() => setAppPickerOpen(false)}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {appFiles === null ? (
              <ActivityIndicator color={colors.primary} style={styles.sheetLoading} />
            ) : appFiles.length === 0 ? (
              <View style={styles.sheetEmpty}>
                <Ionicons name="folder-open-outline" size={36} color={colors.textMuted} />
                <Text style={styles.sheetEmptyText}>
                  No files saved in this app yet. Scan or import one in Files, or pick from your
                  device.
                </Text>
              </View>
            ) : (
              <ScrollView style={styles.sheetList}>
                {appFiles.map((f) => {
                  const icon = getFileIcon(f);
                  const checked = appSelection.has(f.id);
                  const alreadyAttached = files.some((a) => a.uri === f.uri);
                  return (
                    <TouchableOpacity
                      key={f.id}
                      style={[styles.sheetRow, checked && styles.sheetRowActive]}
                      onPress={() => !alreadyAttached && toggleAppFile(f.id)}
                      disabled={alreadyAttached}
                      activeOpacity={0.75}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: checked || alreadyAttached, disabled: alreadyAttached }}
                      accessibilityLabel={f.name}
                    >
                      <Ionicons name={icon.name} size={20} color={icon.color} />
                      <View style={styles.sheetRowInfo}>
                        <Text style={styles.fileName} numberOfLines={1}>
                          {f.name}
                        </Text>
                        {alreadyAttached && <Text style={styles.sheetRowSub}>Already attached</Text>}
                      </View>
                      <Ionicons
                        name={checked || alreadyAttached ? 'checkbox' : 'square-outline'}
                        size={22}
                        color={alreadyAttached ? colors.textMuted : checked ? colors.primary : colors.textMuted}
                      />
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}

            <View style={styles.sheetActions}>
              <TouchableOpacity style={styles.sheetSecondaryBtn} onPress={browseDeviceInstead}>
                <Ionicons name="phone-portrait-outline" size={16} color={colors.primary} />
                <Text style={styles.sheetSecondaryText}>This Device</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.sheetPrimaryBtn, appSelection.size === 0 && styles.submitBtnDisabled]}
                onPress={attachAppFiles}
                disabled={appSelection.size === 0}
              >
                <Text style={styles.sheetPrimaryText}>
                  Attach{appSelection.size > 0 ? ` (${appSelection.size})` : ''}
                </Text>
              </TouchableOpacity>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <DocumentViewerModal
        file={previewFile}
        onClose={() => setPreviewFile(null)}
        onAdd={() => {
          setPreviewFile(null);
          pickFiles();
        }}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    flex: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
  },
  section: {
    marginBottom: spacing.lg + 2,
  },
  attachSection: {
    // Everything else keeps its natural height; this section gets the rest of the screen and
    // shrinks (down to a usable minimum) when the keyboard is open.
    flex: 1,
    minHeight: 120,
  },
  partyCard: {
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.lg + 2,
  },
  partyTag: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: spacing.sm,
  },
  partyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitial: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  partyInfo: {
    flex: 1,
  },
  partyName: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
    color: colors.text,
  },
  partySub: {
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
    marginTop: 2,
  },
  sectionLabel: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.md,
  },
  attachHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  attachLabel: {
    marginTop: 0,
    marginBottom: 0,
    flexShrink: 1,
  },
  sourceToggle: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceMuted,
    borderRadius: 999,
    padding: 3,
  },
  sourceOption: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: 999,
  },
  sourceOptionActive: {
    backgroundColor: colors.surface,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 2,
  },
  sourceText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  sourceTextActive: {
    color: colors.primary,
    fontWeight: '700',
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
    maxHeight: '75%',
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginTop: spacing.sm,
    marginBottom: spacing.sm,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  sheetTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  sheetLoading: {
    marginVertical: spacing.xl,
  },
  sheetEmpty: {
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.md,
  },
  sheetEmptyText: {
    fontSize: 13,
    lineHeight: 19,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  sheetList: {
    flexGrow: 0,
  },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginTop: spacing.sm,
  },
  sheetRowActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryLight,
  },
  sheetRowInfo: {
    flex: 1,
  },
  sheetRowSub: {
    fontSize: 11,
    color: colors.textMuted,
    marginTop: 2,
  },
  sheetActions: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  sheetSecondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.primary,
    paddingVertical: spacing.md,
  },
  sheetSecondaryText: {
    color: colors.primary,
    fontWeight: '700',
    fontSize: 14,
  },
  sheetPrimaryBtn: {
    flex: 1.4,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
    backgroundColor: colors.primary,
    paddingVertical: spacing.md,
  },
  sheetPrimaryText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  uploadBtn: {
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primaryLight,
    borderRadius: radii.md,
    // Fills the whole Attached Document area.
    flex: 1,
    minHeight: 72,
    paddingVertical: spacing.md,
    borderWidth: 1,
    borderColor: colors.primary,
    borderStyle: 'dashed',
  },
  uploadBtnText: {
    color: colors.primaryDark,
    fontWeight: '600',
    fontSize: 14,
    lineHeight: 20,
  },
  addMoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    paddingVertical: spacing.md,
    marginTop: spacing.xs,
    borderWidth: 1,
    borderColor: colors.primary,
    borderStyle: 'dashed',
  },
  addMoreText: {
    color: colors.primary,
    fontWeight: '600',
    fontSize: 13,
  },
  filesList: {
    // Natural height while the files fit; past that it shrinks to the free space and scrolls.
    flexGrow: 0,
    flexShrink: 1,
  },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: radii.md,
    marginBottom: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  fileName: {
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
    color: colors.text,
  },
  gridRow: {
    flexDirection: 'row',
    gap: spacing.sm + 2,
  },
  gridTitle: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
    color: colors.textSecondary,
    marginBottom: spacing.sm - 2,
  },
  colCopies: {
    flex: 0.8,
  },
  colColor: {
    flex: 1.1,
  },
  colPaper: {
    flex: 1.1,
  },
  gridInput: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    height: 44,
    paddingHorizontal: spacing.md,
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
    textAlign: 'center',
  },
  gridSelect: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    height: 44,
    paddingHorizontal: spacing.md,
  },
  gridSelectText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  customCopiesWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: radii.md,
    height: 44,
    paddingHorizontal: spacing.sm,
  },
  customCopiesInput: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
    textAlign: 'center',
  },
  radioGroupRow: {
    flexDirection: 'row',
    gap: spacing.sm + 2,
    marginTop: spacing.lg,
  },
  radioRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  radioRowUrgentActive: {
    backgroundColor: colors.dangerLight,
    borderColor: colors.danger,
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.textMuted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioOuterActive: {
    borderColor: colors.primary,
  },
  radioOuterUrgentActive: {
    borderColor: colors.danger,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.primary,
  },
  radioInnerUrgent: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.danger,
  },
  radioLabel: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.text,
  },
  radioLabelUrgentActive: {
    color: colors.danger,
    fontWeight: '600',
  },
  textArea: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    padding: spacing.md,
    minHeight: 76,
    maxHeight: 120,
    fontSize: 14,
    lineHeight: 20,
    color: colors.text,
  },
  submitBtn: {
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: spacing.lg,
    alignItems: 'center',
    marginTop: spacing.xs,
  },
  submitBtnDisabled: {
    opacity: 0.7,
  },
  submitText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'transparent',
  },
  dropdownMenu: {
    position: 'absolute',
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    maxHeight: 220,
    shadowColor: '#000',
    shadowOpacity: 0.12,
    shadowRadius: 8,
    elevation: 6,
  },
  dropdownScroll: {
    paddingHorizontal: spacing.sm,
  },
  modalOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm + 2,
    paddingHorizontal: spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: colors.surfaceMuted,
  },
  modalOptionText: {
    fontSize: 14,
    color: colors.text,
  },
  modalOptionActive: {
    color: colors.primary,
    fontWeight: '700',
  },
  previewBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.7)',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  previewCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.md,
    maxHeight: '80%',
  },
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
    gap: spacing.sm,
  },
  previewTitle: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: colors.text,
  },
  previewImage: {
    width: '100%',
    height: 360,
    borderRadius: radii.md,
  },
});
