import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as FileSystem from 'expo-file-system/legacy';
import { WebView } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing } from '../theme/theme';

interface FilePreviewModalProps {
  file: { uri: string; name: string; mimeType?: string } | null;
  onClose: () => void;
  onSave?: (newTitle: string) => void;
}

function buildPdfHtml(base64Data: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=3.0" />
  <script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>
  <style>
    body { margin: 0; padding: 8px; background: #f1f5f9; }
    canvas { display: block; width: 100%; height: auto; margin-bottom: 10px; background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,0.1); }
    #page-badge {
      position: fixed;
      top: 12px;
      right: 14px;
      background: rgba(15, 23, 42, 0.78);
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

export function FilePreviewModal({ file, onClose, onSave }: FilePreviewModalProps) {
  const [pdfHtml, setPdfHtml] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [title, setTitle] = useState(file?.name || '');

  useEffect(() => {
    setTitle(file?.name || '');
  }, [file]);

  const lower = file?.name.toLowerCase() || '';
  const mime = (file?.mimeType || '').toLowerCase();
  const isImage = mime.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/.test(lower);
  const isPdf = mime.includes('pdf') || lower.endsWith('.pdf');

  useEffect(() => {
    setPdfHtml(null);
    setError(null);
    if (!file || !isPdf) return;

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
          if (base64) {
            setPdfHtml(buildPdfHtml(base64));
          } else {
            setError('Empty PDF file');
          }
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

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          {onSave ? (
            <TextInput
              style={styles.titleInput}
              value={title}
              onChangeText={setTitle}
              placeholder="File title"
              placeholderTextColor={colors.textMuted}
            />
          ) : (
            <Text style={styles.title} numberOfLines={1}>
              {file.name}
            </Text>
          )}
          {onSave && (
            <TouchableOpacity
              style={styles.saveBtn}
              onPress={() => onSave(title.trim() || file.name)}
            >
              <Text style={styles.saveBtnText}>Save</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={onClose} hitSlop={8}>
            <Ionicons name="close" size={24} color={colors.text} />
          </TouchableOpacity>
        </View>

        {isImage ? (
          <Image source={{ uri: file.uri }} style={styles.image} resizeMode="contain" />
        ) : isPdf ? (
          loading ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={colors.primary} />
            </View>
          ) : error || !pdfHtml ? (
            <View style={styles.center}>
              <Ionicons name="alert-circle-outline" size={40} color={colors.textMuted} />
              <Text style={styles.fallbackText}>{error || 'Could not preview PDF'}</Text>
            </View>
          ) : (
            <WebView source={{ html: pdfHtml }} style={styles.webview} originWhitelist={['*']} />
          )
        ) : (
          <View style={styles.center}>
            <Ionicons name="document-text-outline" size={48} color={colors.textMuted} />
            <Text style={styles.fallbackText}>{file.name}</Text>
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: spacing.md,
  },
  title: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
  },
  titleInput: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: colors.text,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
  },
  saveBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: spacing.md,
    paddingVertical: 7,
    borderRadius: 8,
  },
  saveBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  image: {
    flex: 1,
    width: '100%',
  },
  webview: {
    flex: 1,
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
});
