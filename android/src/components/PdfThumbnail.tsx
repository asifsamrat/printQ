import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme/theme';

function buildThumbHtml(base64Data: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <script src="https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js"></script>
  <style>
    body { margin: 0; padding: 0; overflow: hidden; background: #fff; }
    canvas { display: block; width: 100%; height: 100%; object-fit: cover; }
  </style>
</head>
<body>
  <canvas id="c"></canvas>
  <script>
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    const raw = atob('${base64Data}');
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    pdfjsLib.getDocument({ data: bytes }).promise.then(async (pdf) => {
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(String(pdf.numPages));
      }
      const page = await pdf.getPage(1);
      const viewport = page.getViewport({ scale: 0.4 });
      const canvas = document.getElementById('c');
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
    });
  </script>
</body>
</html>`;
}

export function PdfThumbnail({
  uri,
  onPageCount,
}: {
  uri: string;
  onPageCount?: (count: number) => void;
}) {
  const [html, setHtml] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(uri)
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
        if (!cancelled && base64) setHtml(buildThumbHtml(base64));
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [uri]);

  if (!html) {
    return <Ionicons name="document-text-outline" size={26} color={colors.textMuted} />;
  }

  return (
    <View style={styles.wrap} pointerEvents="none">
      <WebView
        source={{ html }}
        style={styles.webview}
        scrollEnabled={false}
        originWhitelist={['*']}
        onMessage={(e) => {
          const n = parseInt(e.nativeEvent.data, 10);
          if (!isNaN(n) && n > 0 && onPageCount) onPageCount(n);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    height: '100%',
  },
  webview: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
});
