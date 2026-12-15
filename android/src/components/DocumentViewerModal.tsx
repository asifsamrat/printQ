import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  LayoutChangeEvent,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Sharing from 'expo-sharing';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { colors, radii, spacing } from '../theme/theme';
import { SavedLocalFile, renameSavedFileByUri } from '../utils/savedFiles';
import { readUriAsBase64 } from '../utils/base64';
import {
  convertPdfToWord,
  convertScanToWord,
  convertWordToPdf,
  loadDocxPreviewHtml,
  readDocxText,
  writeDocxText,
} from '../utils/documentConverter';
import { PdfPageModel, buildPdfViewerHtml } from '../utils/pdfViewerHtml';

export interface ViewerFile {
  uri: string;
  name: string;
  mimeType?: string;
  previewUri?: string;
  previewUris?: string[];
}

interface DocumentViewerModalProps {
  file: ViewerFile | null;
  onClose: () => void;
  onSave?: (newTitle: string) => void;
  onRename?: (newTitle: string) => void;
  onAdd?: () => void;
  onPrint?: () => void;
  onConvert?: (target: 'WORD' | 'PDF') => void;
  onConversionSaved?: (file: SavedLocalFile) => void;
  onReorder?: () => void;
  onMerge?: () => void;
}

interface PdfExtractRequest {
  run: string;
  pages: PdfPageModel[];
  resolve: (pages: PdfPageModel[]) => void;
  reject: (error: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
}

/** A4 portrait, used until a page image reports its real size. */
const DEFAULT_PAGE_ASPECT = 210 / 297;

/** One scanned page, sized to its own aspect ratio like a rendered PDF page. */
function ScanPreviewPage({
  uri,
  onLayout,
}: {
  uri: string;
  onLayout: (e: LayoutChangeEvent) => void;
}) {
  const [aspect, setAspect] = useState(DEFAULT_PAGE_ASPECT);
  useEffect(() => {
    let alive = true;
    Image.getSize(
      uri,
      (w, h) => {
        if (alive && w > 0 && h > 0) setAspect(w / h);
      },
      () => undefined
    );
    return () => {
      alive = false;
    };
  }, [uri]);
  return (
    <View style={styles.scanPreviewPage} onLayout={onLayout}>
      <Image source={{ uri }} style={[styles.scanPreviewImage, { aspectRatio: aspect }]} resizeMode="contain" />
    </View>
  );
}

/** Scanned pages in a scrolling column with a floating "Page x / n" badge, matching the PDF viewer. */
function ScanPagesPreview({ uris }: { uris: string[] }) {
  const [current, setCurrent] = useState(1);
  const pageTops = useRef<number[]>([]);
  const pageHeights = useRef<number[]>([]);
  const viewportH = useRef(0);
  const total = uris.length;

  const updateCurrent = (scrollY: number) => {
    const mid = scrollY + viewportH.current / 2;
    let page = 1;
    for (let i = 0; i < total; i++) {
      const top = pageTops.current[i];
      if (top === undefined) continue;
      if (mid >= top) page = i + 1;
      if (mid < top + (pageHeights.current[i] ?? 0)) break;
    }
    setCurrent((prev) => (prev === page ? prev : page));
  };

  return (
    <View style={styles.scanPreviewWrap}>
      <ScrollView
        style={styles.scanPreviewScroll}
        contentContainerStyle={styles.scanPreviewContent}
        showsVerticalScrollIndicator
        scrollEventThrottle={32}
        onLayout={(e) => {
          viewportH.current = e.nativeEvent.layout.height;
        }}
        onScroll={(e) => updateCurrent(e.nativeEvent.contentOffset.y)}
      >
        {uris.map((uri, index) => (
          <ScanPreviewPage
            key={`${uri}-${index}`}
            uri={uri}
            onLayout={(e) => {
              pageTops.current[index] = e.nativeEvent.layout.y;
              pageHeights.current[index] = e.nativeEvent.layout.height;
            }}
          />
        ))}
      </ScrollView>
      <View style={styles.pageBadge} pointerEvents="none">
        <Text style={styles.pageBadgeText}>
          Page {current} / {total}
        </Text>
      </View>
    </View>
  );
}

/** Remounts per file, so every document opens with fresh viewer state. */
export function DocumentViewerModal(props: DocumentViewerModalProps) {
  if (!props.file) return null;
  return <DocumentViewerContent key={props.file.uri} {...props} />;
}

function DocumentViewerContent({
  file,
  onClose,
  onSave,
  onRename,
  onAdd,
  onPrint,
  onConvert,
  onConversionSaved,
  onReorder,
  onMerge,
}: DocumentViewerModalProps) {
  const lower = file?.name.toLowerCase() || '';
  const mime = (file?.mimeType || '').toLowerCase();
  const isImage = mime.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/.test(lower);
  const isPdf = mime.includes('pdf') || lower.endsWith('.pdf');
  const isWord = mime.includes('word') || lower.endsWith('.doc') || lower.endsWith('.docx');
  const convertTarget: 'WORD' | 'PDF' = isPdf ? 'WORD' : 'PDF';
  const legacyDoc = isWord && !lower.endsWith('.docx');

  const [pdfHtml, setPdfHtml] = useState<string | null>(null);
  const [docxHtml, setDocxHtml] = useState<string | null>(null);
  const [loading, setLoading] = useState((isPdf || isWord) && !legacyDoc);
  const [error, setError] = useState<string | null>(
    legacyDoc ? 'Legacy .doc files are not supported. Save this document as .docx to open it.' : null
  );
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [converting, setConverting] = useState(false);
  const [convertProgress, setConvertProgress] = useState<string | null>(null);
  const [extractHtml, setExtractHtml] = useState<string | null>(null);
  const [editingText, setEditingText] = useState(false);
  const [wordText, setWordText] = useState('');
  const [savingWord, setSavingWord] = useState(false);
  const [previewVersion, setPreviewVersion] = useState(0);
  const [title, setTitle] = useState(file?.name || '');
  const pdfBase64 = useRef<string | null>(null);
  const extractRequest = useRef<PdfExtractRequest | null>(null);


  useEffect(() => {
    if (!file || legacyDoc) return;

    if (isWord) {
      let cancelled = false;
      loadDocxPreviewHtml(file.uri)
        .then((html) => {
          if (!cancelled) setDocxHtml(html);
        })
        .catch((err: Error) => {
          if (!cancelled) setError(err.message || 'Could not open this Word document.');
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
      return () => {
        cancelled = true;
      };
    }

    if (!isPdf) return;

    let cancelled = false;
    readUriAsBase64(file.uri)
      .then((base64) => {
        if (cancelled) return;
        if (!base64) {
          setError('Empty PDF file');
          return;
        }
        pdfBase64.current = base64;
        setPdfHtml(buildPdfViewerHtml(base64));
      })
      .catch((err: any) => {
        if (!cancelled) setError(err?.message || 'Could not load PDF');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [file, isPdf, isWord, legacyDoc, previewVersion]);

  /** Ends the running PDF analysis (if any) with its pages, or with an error. */
  const finishExtract = (err?: Error) => {
    const request = extractRequest.current;
    if (!request) return;
    clearTimeout(request.timeout);
    extractRequest.current = null;
    setExtractHtml(null);
    if (err) request.reject(err);
    else request.resolve(request.pages.filter(Boolean));
  };
  const finishExtractRef = useRef(finishExtract);
  useEffect(() => {
    finishExtractRef.current = finishExtract;
  });

  // a conversion still running when the file changes or the viewer closes is cancelled
  useEffect(
    () => () => finishExtractRef.current(new Error('PDF conversion was cancelled.')),
    [file]
  );

  if (!file) return null;

  const commitRename = () => {
    const raw = title.trim() || file.name;
    const extMatch = file.name.match(/(\.[a-zA-Z0-9]+)$/);
    const ext = extMatch ? extMatch[1] : '';
    const next =
      ext && !raw.toLowerCase().endsWith(ext.toLowerCase()) ? `${raw}${ext}` : raw;
    setTitle(next);
    setRenaming(false);
    if (onSave) {
      onSave(next);
      return;
    }
    if (next === file.name) return;
    // Persist the new name on the saved-file record so it survives closing the viewer.
    renameSavedFileByUri(file.uri, next)
      .then(() => onRename?.(next))
      .catch(() => Alert.alert('Rename failed', 'Could not rename this file.'));
  };

  /** Analyses every PDF page in a hidden WebView (layout, fonts, scanned pages) for PDF -> Word. */
  const extractPdfPages = (base64: string): Promise<PdfPageModel[]> =>
    new Promise((resolve, reject) => {
      const run = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const timeout = setTimeout(
        () => finishExtractRef.current(new Error('PDF conversion timed out. Check your internet connection and retry.')),
        180_000
      );
      extractRequest.current = { run, pages: [], resolve, reject, timeout };
      setExtractHtml(buildPdfViewerHtml(base64, { extractRun: run }));
    });

  const handleExtractMessage = (event: WebViewMessageEvent) => {
    let message: { type?: string; run?: string; index?: number; total?: number; page?: PdfPageModel; message?: string };
    try {
      message = JSON.parse(event.nativeEvent.data);
    } catch {
      return;
    }
    const request = extractRequest.current;
    if (!request || message.run !== request.run) return;
    if (message.type === 'pdf-docx-page' && message.page && message.index !== undefined) {
      request.pages[message.index] = message.page;
      setConvertProgress(`Converting page ${message.index + 1} of ${message.total ?? '?'}...`);
    } else if (message.type === 'pdf-docx-done') {
      finishExtract();
    } else if (message.type === 'pdf-error') {
      finishExtract(new Error(message.message || 'Could not read this PDF.'));
    }
  };

  const openTextEditor = async () => {
    try {
      setWordText(await readDocxText(file.uri));
      setEditingText(true);
    } catch (err: any) {
      Alert.alert('Edit text', err?.message || 'Could not read the text of this document.');
    }
  };

  const handleConvert = async () => {
    if (onConvert) {
      onConvert(convertTarget);
      return;
    }
    setConverting(true);
    setConvertProgress(null);
    try {
      let converted: SavedLocalFile;
      if (convertTarget === 'WORD') {
        if (file.previewUris?.length) {
          converted = await convertScanToWord(file, file.previewUris);
        } else {
          const base64 = pdfBase64.current ?? (await readUriAsBase64(file.uri));
          const pages = await extractPdfPages(base64);
          setConvertProgress('Building Word document...');
          converted = await convertPdfToWord(file, pages);
        }
      } else {
        converted = await convertWordToPdf(file);
      }
      onConversionSaved?.(converted);
      Alert.alert(
        convertTarget === 'WORD' ? 'Converted to Word' : 'Converted to PDF',
        `Saved as ${converted.name} in Files.`
      );
    } catch (err: any) {
      Alert.alert('Conversion Failed', err?.message || `Could not convert ${file.name}.`);
    } finally {
      setConverting(false);
      setConvertProgress(null);
    }
  };

  return (
    <Modal visible animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <SafeAreaView style={styles.container}>
        {/* Top Bar: Back Arrow, File Name, Three Dots */}
        <View style={styles.topBar}>
          <TouchableOpacity onPress={onClose} hitSlop={8} style={styles.iconBtn}>
            <Ionicons name="arrow-back" size={22} color={colors.text} />
          </TouchableOpacity>

          {renaming || onSave ? (
            <View style={styles.renameRow}>
              <TextInput
                style={styles.titleInput}
                value={title}
                onChangeText={setTitle}
                placeholder="File name"
                placeholderTextColor="#94A3B8"
                onSubmitEditing={commitRename}
                autoFocus={renaming}
              />
              <TouchableOpacity style={styles.savePill} onPress={commitRename}>
                <Text style={styles.savePillText}>Save</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <Text style={styles.topTitle} numberOfLines={1}>
              {title}
            </Text>
          )}

          <TouchableOpacity
            onPress={() => setMenuOpen(true)}
            hitSlop={8}
            style={styles.iconBtn}
          >
            <Ionicons name="ellipsis-vertical" size={20} color={colors.text} />
          </TouchableOpacity>
        </View>

        {/* File Preview Area */}
        <View style={styles.previewArea}>
          {file.previewUris?.length ? (
            <ScanPagesPreview uris={file.previewUris} />
          ) : file.previewUri ? (
            <Image source={{ uri: file.previewUri }} style={styles.image} resizeMode="contain" />
          ) : isImage ? (
            <Image source={{ uri: file.uri }} style={styles.image} resizeMode="contain" />
          ) : isPdf || isWord ? (
            loading ? (
              <View style={styles.center}>
                <ActivityIndicator size="large" color={colors.primary} />
              </View>
            ) : error ? (
              <View style={styles.center}>
                <Ionicons name="alert-circle-outline" size={40} color="#94A3B8" />
                <Text style={styles.fallbackText}>{error}</Text>
              </View>
            ) : isWord && editingText ? (
              <View style={styles.wordEditorWrap}>
                <TextInput
                  style={styles.wordEditor}
                  multiline
                  textAlignVertical="top"
                  value={wordText}
                  onChangeText={setWordText}
                  placeholder="Edit document text..."
                  placeholderTextColor={colors.textMuted}
                />
                <View style={styles.wordEditorActions}>
                  <TouchableOpacity
                    style={styles.wordCancelBtn}
                    disabled={savingWord}
                    onPress={() => setEditingText(false)}
                  >
                    <Text style={styles.wordCancelText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.wordSaveBtn}
                    disabled={savingWord}
                    onPress={() => {
                      Alert.alert(
                        'Save text-only changes?',
                        'Saving rewrites this document as plain text and removes its original formatting and images.',
                        [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Save Changes',
                            style: 'destructive',
                            onPress: async () => {
                              setSavingWord(true);
                              try {
                                await writeDocxText(file.uri, wordText);
                                setEditingText(false);
                                setLoading(true);
                                setPreviewVersion((v) => v + 1);
                                Alert.alert('Saved', 'Word document updated.');
                              } catch (err: any) {
                                Alert.alert('Save Failed', err?.message || 'Could not save changes.');
                              } finally {
                                setSavingWord(false);
                              }
                            },
                          },
                        ]
                      );
                    }}
                  >
                    <Text style={styles.wordSaveText}>
                      {savingWord ? 'Saving...' : 'Save Changes'}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            ) : (isPdf ? pdfHtml : docxHtml) ? (
              <WebView
                key={`${file.uri}-${previewVersion}`}
                source={{ html: (isPdf ? pdfHtml : docxHtml) as string }}
                style={styles.webview}
                originWhitelist={['*']}
                javaScriptEnabled
                setSupportMultipleWindows={false}
              />
            ) : (
              <View style={styles.center}>
                <Ionicons name="alert-circle-outline" size={40} color="#94A3B8" />
                <Text style={styles.fallbackText}>Could not preview this file.</Text>
              </View>
            )
          ) : (
            <View style={styles.center}>
              <Ionicons name="document-text-outline" size={48} color="#94A3B8" />
              <Text style={styles.fallbackText}>{file.name}</Text>
            </View>
          )}

          {converting && convertProgress && (
            <View style={styles.convertPill} pointerEvents="none">
              <ActivityIndicator size="small" color="#FFFFFF" />
              <Text style={styles.convertPillText}>{convertProgress}</Text>
            </View>
          )}
        </View>

        {/* Hidden PDF analyser used by PDF -> Word */}
        {extractHtml && (
          <View style={styles.hiddenWorker} pointerEvents="none">
            <WebView
              source={{ html: extractHtml }}
              originWhitelist={['*']}
              javaScriptEnabled
              onMessage={handleExtractMessage}
            />
          </View>
        )}

        {/* Bottom Navbar: Add, Print, To Word / To PDF */}
        <View style={styles.bottomBar}>
          {/* Only offer actions the host screen actually implements. */}
          {onAdd && (
            <TouchableOpacity style={styles.bottomItem} onPress={onAdd}>
              <Ionicons name="add-circle-outline" size={22} color={colors.textMuted} />
              <Text style={styles.bottomLabel}>Add</Text>
            </TouchableOpacity>
          )}

          <TouchableOpacity
            style={styles.bottomItem}
            onPress={onPrint || onClose}
          >
            <Ionicons name="print-outline" size={22} color={colors.textMuted} />
            <Text style={styles.bottomLabel}>Print</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.bottomItem}
            onPress={async () => {
              try {
                if (await Sharing.isAvailableAsync()) {
                  await Sharing.shareAsync(file.uri, { dialogTitle: file.name });
                } else {
                  Alert.alert('Share', 'Sharing is not available on this device.');
                }
              } catch {
                Alert.alert('Share', 'Could not share this file.');
              }
            }}
          >
            <Ionicons name="share-social-outline" size={22} color={colors.textMuted} />
            <Text style={styles.bottomLabel}>Share</Text>
          </TouchableOpacity>

          {(isPdf || (isWord && lower.endsWith('.docx'))) && (
            <TouchableOpacity
              style={styles.bottomItem}
              disabled={converting || loading || (isPdf && !pdfHtml && !file.previewUris?.length)}
              onPress={handleConvert}
            >
              {converting ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Ionicons name="document-text-outline" size={22} color={colors.textMuted} />
              )}
              <Text style={styles.bottomLabel}>
                {converting ? 'Converting...' : convertTarget === 'WORD' ? 'To Word' : 'To PDF'}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Three-Dots Options Menu */}
        <Modal
          visible={menuOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setMenuOpen(false)}
        >
          <Pressable style={styles.menuBackdrop} onPress={() => setMenuOpen(false)}>
            <Pressable style={styles.menuCard} onPress={(e) => e.stopPropagation()}>
              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => {
                  setMenuOpen(false);
                  setRenaming(true);
                }}
              >
                <Ionicons name="pencil-outline" size={18} color={colors.text} />
                <Text style={styles.menuText}>Rename</Text>
              </TouchableOpacity>

              {isWord && lower.endsWith('.docx') && !editingText && !error && (
                <TouchableOpacity
                  style={styles.menuItem}
                  onPress={() => {
                    setMenuOpen(false);
                    openTextEditor();
                  }}
                >
                  <Ionicons name="create-outline" size={18} color={colors.text} />
                  <Text style={styles.menuText}>Edit text</Text>
                </TouchableOpacity>
              )}

              {onReorder && (
                <TouchableOpacity
                  style={styles.menuItem}
                  onPress={() => {
                    setMenuOpen(false);
                    onReorder();
                  }}
                >
                  <Ionicons name="swap-vertical-outline" size={18} color={colors.text} />
                  <Text style={styles.menuText}>Reorder</Text>
                </TouchableOpacity>
              )}

              {onMerge && (
                <TouchableOpacity
                  style={styles.menuItem}
                  onPress={() => {
                    setMenuOpen(false);
                    onMerge();
                  }}
                >
                  <Ionicons name="git-merge-outline" size={18} color={colors.text} />
                  <Text style={styles.menuText}>Merge File</Text>
                </TouchableOpacity>
              )}
            </Pressable>
          </Pressable>
        </Modal>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.surface,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    backgroundColor: colors.surface,
    gap: spacing.sm,
  },
  iconBtn: {
    padding: spacing.xs,
  },
  topTitle: {
    flex: 1,
    fontSize: 16,
    fontWeight: '600',
    color: colors.text,
  },
  renameRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  titleInput: {
    flex: 1,
    color: colors.text,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    fontSize: 14,
  },
  savePill: {
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 6,
    borderRadius: radii.sm,
  },
  savePillText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  previewArea: {
    flex: 1,
    backgroundColor: '#F1F5F9',
  },
  image: {
    flex: 1,
    width: '100%',
  },
  scanPreviewWrap: {
    flex: 1,
  },
  scanPreviewScroll: {
    flex: 1,
  },
  scanPreviewContent: {
    padding: 12,
    gap: 12,
  },
  scanPreviewPage: {
    backgroundColor: '#FFFFFF',
    borderRadius: 6,
    overflow: 'hidden',
    elevation: 2,
  },
  scanPreviewImage: {
    width: '100%',
  },
  // same look as the badge in the PDF.js viewer
  pageBadge: {
    position: 'absolute',
    top: 12,
    right: 14,
    backgroundColor: 'rgba(15, 23, 42, 0.8)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  pageBadgeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  webview: {
    flex: 1,
  },
  wordEditorWrap: {
    flex: 1,
    padding: spacing.md,
    gap: spacing.md,
  },
  wordEditor: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    fontSize: 15,
    color: colors.text,
  },
  wordEditorActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  wordCancelBtn: {
    flex: 1,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radii.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  wordCancelText: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '600',
  },
  convertPill: {
    position: 'absolute',
    bottom: spacing.md,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 999,
  },
  convertPillText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  hiddenWorker: {
    position: 'absolute',
    width: 1,
    height: 1,
    left: -10,
    top: -10,
    opacity: 0,
  },
  wordSaveBtn: {
    flex: 1,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  wordSaveText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
    padding: spacing.xl,
  },
  fallbackText: {
    fontSize: 15,
    color: colors.textSecondary,
    textAlign: 'center',
  },
  bottomBar: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    backgroundColor: colors.surface,
    paddingVertical: spacing.sm + 2,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  bottomItem: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingHorizontal: spacing.lg,
  },
  bottomLabel: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '500',
  },
  menuBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.25)',
    alignItems: 'flex-end',
    paddingTop: 52,
    paddingRight: spacing.md,
  },
  menuCard: {
    width: 180,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    paddingVertical: spacing.xs,
    borderWidth: 1,
    borderColor: colors.border,
    elevation: 6,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  menuText: {
    fontSize: 14,
    fontWeight: '500',
    color: colors.text,
  },
});
