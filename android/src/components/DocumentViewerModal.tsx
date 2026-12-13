import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { WebView } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { colors, radii, spacing } from '../theme/theme';
import { convertPdfToWord } from '../utils/pdfToWord';

export interface ViewerFile {
  uri: string;
  name: string;
  mimeType?: string;
}

interface DocumentViewerModalProps {
  file: ViewerFile | null;
  onClose: () => void;
  onSave?: (newTitle: string) => void;
  onRename?: (newTitle: string) => void;
  onAdd?: () => void;
  onPrint?: () => void;
  onConvert?: (target: 'WORD' | 'PDF') => void;
  onReorder?: () => void;
  onMerge?: () => void;
}

function buildPdfHtml(base64Data: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=3.0" />
  <script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>
  <style>
    body { margin: 0; padding: 12px; background: #F1F5F9; }
    canvas { display: block; width: 100%; height: auto; margin-bottom: 12px; background: #fff; border-radius: 6px; box-shadow: 0 1px 4px rgba(0,0,0,0.08); }
    #page-badge {
      position: fixed;
      top: 12px;
      right: 14px;
      background: rgba(15, 23, 42, 0.8);
      color: #fff;
      font-family: sans-serif;
      font-size: 12px;
      font-weight: 600;
      padding: 6px 12px;
      border-radius: 999px;
      z-index: 10;
    }
  </style>
</head>
<body>
  <div id="page-badge">Page 1</div>
  <div id="pages"></div>
  <script>
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    const raw = atob('${base64Data}');
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    let totalPages = 1;
    const badge = document.getElementById('page-badge');
    const canvases = [];
    pdfjsLib.getDocument({ data: bytes }).promise.then(async (pdf) => {
      totalPages = pdf.numPages;
      badge.textContent = 'Page 1 / ' + totalPages;
      const container = document.getElementById('pages');
      for (let p = 1; p <= pdf.numPages; p++) {
        const page = await pdf.getPage(p);
        const viewport = page.getViewport({ scale: 1.5 });
        const canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
        container.appendChild(canvas);
        canvases.push(canvas);
        await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
      }
    });
    window.addEventListener('scroll', () => {
      const mid = window.scrollY + window.innerHeight / 2;
      for (let i = 0; i < canvases.length; i++) {
        const top = canvases[i].offsetTop;
        const bottom = top + canvases[i].offsetHeight;
        if (mid >= top && mid <= bottom) {
          badge.textContent = 'Page ' + (i + 1) + ' / ' + totalPages;
          break;
        }
      }
    });
  </script>
</body>
</html>`;
}

export function DocumentViewerModal({
  file,
  onClose,
  onSave,
  onRename,
  onAdd,
  onPrint,
  onConvert,
  onReorder,
  onMerge,
}: DocumentViewerModalProps) {
  const [pdfHtml, setPdfHtml] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [converting, setConverting] = useState(false);
  const [wordText, setWordText] = useState('');
  const [savingWord, setSavingWord] = useState(false);
  const [title, setTitle] = useState(file?.name || '');

  const lower = file?.name.toLowerCase() || '';
  const mime = (file?.mimeType || '').toLowerCase();
  const isImage = mime.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/.test(lower);
  const isPdf = mime.includes('pdf') || lower.endsWith('.pdf');
  const isWord = mime.includes('word') || lower.endsWith('.doc') || lower.endsWith('.docx');
  const convertTarget: 'WORD' | 'PDF' = isPdf ? 'WORD' : 'PDF';

  useEffect(() => {
    setTitle(file?.name || '');
    setRenaming(false);
    setMenuOpen(false);
    setPdfHtml(null);
    setWordText('');
    setError(null);
    if (!file) return;

    if (isWord) {
      FileSystem.readAsStringAsync(file.uri)
        .then((raw) => {
          const bodyMatch = raw.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
          const inner = bodyMatch ? bodyMatch[1] : raw;
          const plain = inner
            .replace(/<br\s*\/?>/gi, '\n')
            .replace(/<\/(p|h1|h2|h3|div|li)>/gi, '\n')
            .replace(/<[^>]+>/g, '')
            .replace(/\n{3,}/g, '\n\n')
            .trim();
          setWordText(plain);
        })
        .catch(() => setWordText(''));
      return;
    }

    if (!isPdf) return;

    let cancelled = false;
    setLoading(true);
    fetch(file.uri)
      .then((res) => res.blob())
      .then(
        (blob) =>
          new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const result = reader.result as string;
              resolve(result.split(',')[1] || '');
            };
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          })
      )
      .then((base64) => {
        if (!cancelled) {
          if (base64) setPdfHtml(buildPdfHtml(base64));
          else setError('Empty PDF file');
        }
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
  }, [file, isPdf]);

  if (!file) return null;

  const commitRename = () => {
    const raw = title.trim() || file.name;
    const extMatch = file.name.match(/(\.[a-zA-Z0-9]+)$/);
    const ext = extMatch ? extMatch[1] : '';
    const next =
      ext && !raw.toLowerCase().endsWith(ext.toLowerCase()) ? `${raw}${ext}` : raw;
    setTitle(next);
    setRenaming(false);
    if (onSave) onSave(next);
    else if (onRename) onRename(next);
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
          {isImage ? (
            <Image source={{ uri: file.uri }} style={styles.image} resizeMode="contain" />
          ) : isPdf ? (
            loading ? (
              <View style={styles.center}>
                <ActivityIndicator size="large" color="#FFFFFF" />
              </View>
            ) : error || !pdfHtml ? (
              <View style={styles.center}>
                <Ionicons name="alert-circle-outline" size={40} color="#94A3B8" />
                <Text style={styles.fallbackText}>{error || 'Could not preview PDF'}</Text>
              </View>
            ) : (
              <WebView source={{ html: pdfHtml }} style={styles.webview} originWhitelist={['*']} />
            )
          ) : isWord ? (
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
              <TouchableOpacity
                style={styles.wordSaveBtn}
                disabled={savingWord}
                onPress={async () => {
                  setSavingWord(true);
                  try {
                    const escaped = wordText
                      .split('\n')
                      .map((line) => `<p>${line}</p>`)
                      .join('\n');
                    const html = `<!DOCTYPE html><html><head><meta charset="utf-8" /></head><body>${escaped}</body></html>`;
                    await FileSystem.writeAsStringAsync(file.uri, html, {
                      encoding: FileSystem.EncodingType.UTF8,
                    });
                    Alert.alert('Saved', 'Word document updated.');
                  } catch (err: any) {
                    Alert.alert('Save Failed', err?.message || 'Could not save changes.');
                  } finally {
                    setSavingWord(false);
                  }
                }}
              >
                <Text style={styles.wordSaveText}>
                  {savingWord ? 'Saving...' : 'Save Changes'}
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.center}>
              <Ionicons name="document-text-outline" size={48} color="#94A3B8" />
              <Text style={styles.fallbackText}>{file.name}</Text>
            </View>
          )}
        </View>

        {/* Bottom Navbar: Add, Print, To Word / To PDF */}
        <View style={styles.bottomBar}>
          <TouchableOpacity
            style={styles.bottomItem}
            onPress={onAdd || (() => Alert.alert('Add', 'Select a file to add.'))}
          >
            <Ionicons name="add-circle-outline" size={22} color={colors.textMuted} />
            <Text style={styles.bottomLabel}>Add</Text>
          </TouchableOpacity>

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

          <TouchableOpacity
            style={styles.bottomItem}
            disabled={converting}
            onPress={async () => {
              if (onConvert) {
                onConvert(convertTarget);
                return;
              }
              if (convertTarget === 'WORD') {
                setConverting(true);
                try {
                  const wordFile = await convertPdfToWord(file);
                  Alert.alert('Converted to Word', `Saved as ${wordFile.name} in Files.`);
                } catch (err: any) {
                  Alert.alert('Conversion Failed', err?.message || 'Could not convert PDF to Word.');
                } finally {
                  setConverting(false);
                }
              } else {
                Alert.alert('To PDF', `Convert ${file.name} to PDF.`);
              }
            }}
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

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => {
                  setMenuOpen(false);
                  if (onReorder) onReorder();
                  else Alert.alert('Reorder', 'Reorder pages.');
                }}
              >
                <Ionicons name="swap-vertical-outline" size={18} color={colors.text} />
                <Text style={styles.menuText}>Reorder</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => {
                  setMenuOpen(false);
                  if (onMerge) onMerge();
                  else Alert.alert('Merge File', 'Select another file to merge.');
                }}
              >
                <Ionicons name="git-merge-outline" size={18} color={colors.text} />
                <Text style={styles.menuText}>Merge File</Text>
              </TouchableOpacity>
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
  wordSaveBtn: {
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
    color: '#CBD5E1',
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
