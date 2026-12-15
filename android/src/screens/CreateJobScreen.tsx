import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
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
import { DocumentViewerModal } from '../components/DocumentViewerModal';
import { createPrintJob, PickedFile } from '../api/printJobs';
import { addLocalNotification, upsertLocalJob } from '../utils/localJobs';
import { saveLocalFile } from '../utils/savedFiles';
import { useAuth } from '../context/AuthContext';
import { colors, radii, spacing } from '../theme/theme';
import { ColorMode, PaperSize } from '../types/api';
import { RootStackParamList } from '../navigation/types';

type Props = NativeStackScreenProps<RootStackParamList, 'CreateJob'>;

const PAPER_SIZES: PaperSize[] = ['A4', 'A3', 'A5', 'LETTER', 'LEGAL'];

export function CreateJobScreen({ route, navigation }: Props) {
  const { station } = route.params;
  const { user, guestName, hasBackendSession, addGuestJobId } = useAuth();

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

  const copiesRef = useRef<any>(null);
  const colorRef = useRef<any>(null);
  const paperRef = useRef<any>(null);

  const openDropdown = (type: 'copies' | 'color' | 'paper', ref: React.RefObject<any>) => {
    ref.current?.measureInWindow((x: number, y: number, width: number, height: number) => {
      setAnchor({ x, y, width, height });
      setDropdown(type);
    });
  };

  const pickFiles = async () => {
    const result = await DocumentPicker.getDocumentAsync({
      multiple: true,
      copyToCacheDirectory: true,
    });
    if (!result.canceled && result.assets) {
      const picked = result.assets.map((a) => ({
        uri: a.uri,
        name: a.name,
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
      await Promise.all(
        files.map((f) =>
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
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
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

      {/* Attached Document */}
      <Text style={styles.sectionLabel}>Attached Document</Text>
      {files.length === 0 ? (
        <TouchableOpacity style={styles.uploadBtn} onPress={pickFiles}>
          <Ionicons name="cloud-upload-outline" size={26} color={colors.primary} />
          <Text style={styles.uploadBtnText}>Choose PDF, Document or Image</Text>
        </TouchableOpacity>
      ) : (
        <>
          <ScrollView
            style={files.length > 3 ? styles.filesScroll : undefined}
            nestedScrollEnabled
          >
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

      {/* Copies, Color, Paper Size */}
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

      {/* Message (Optional) */}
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

      <DocumentViewerModal
        file={previewFile}
        onClose={() => setPreviewFile(null)}
        onAdd={() => {
          setPreviewFile(null);
          pickFiles();
        }}
      />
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
    paddingBottom: 40,
  },
  partyCard: {
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.sm,
  },
  partyTag: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    marginBottom: spacing.xs,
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
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
  },
  partySub: {
    fontSize: 12,
    color: colors.textSecondary,
    marginTop: 2,
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
    marginBottom: spacing.sm,
    marginTop: spacing.md,
  },
  uploadBtn: {
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primaryLight,
    borderRadius: radii.md,
    minHeight: 112,
    paddingVertical: spacing.lg,
    borderWidth: 1,
    borderColor: colors.primary,
    borderStyle: 'dashed',
  },
  uploadBtnText: {
    color: colors.primaryDark,
    fontWeight: '600',
    fontSize: 14,
  },
  addMoreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    paddingVertical: spacing.md,
    marginTop: spacing.sm,
    borderWidth: 1,
    borderColor: colors.primary,
    borderStyle: 'dashed',
  },
  addMoreText: {
    color: colors.primary,
    fontWeight: '600',
    fontSize: 13,
  },
  filesScroll: {
    maxHeight: 168,
  },
  fileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surface,
    padding: spacing.md,
    borderRadius: radii.md,
    marginTop: spacing.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  fileName: {
    flex: 1,
    fontSize: 14,
    color: colors.text,
  },
  gridRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
  },
  gridTitle: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
    marginBottom: spacing.xs,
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
    gap: spacing.sm,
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
    minHeight: 84,
    fontSize: 14,
    color: colors.text,
  },
  submitBtn: {
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: spacing.lg,
    alignItems: 'center',
    marginTop: spacing.xl,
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
