import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  LayoutChangeEvent,
  Modal,
  NativeModules,
  PanResponder,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { CameraView, FlashMode, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { colors, radii, spacing } from '../theme/theme';
import { buildPdfFromJpegUris } from '../utils/pdfBuilder';
import { PAGE_DETECTOR_HTML } from '../utils/pageDetectorHtml';
import { SavedLocalFile, saveLocalFile } from '../utils/savedFiles';

interface DocumentScannerModalProps {
  visible: boolean;
  onClose: () => void;
  onScanned: (savedFile: SavedLocalFile) => void;
}

type ScanMode = 'single' | 'batch';
type ScreenView = 'camera' | 'crop_edit' | 'filter_edit' | 'batch_review';
type ScanFilter = 'original' | 'magic' | 'lighten' | 'bw' | 'gray';

interface Point {
  x: number; // normalized 0..1
  y: number; // normalized 0..1
}

interface ScannedPage {
  id: string;
  uri: string; // final cropped+filtered file URI
  rawUri: string;
  rawBase64: string;
  aspect: number;
  corners: Point[];
  autoCorners: Point[];
  filter: ScanFilter;
  rotation: number;
}

const FULL_CORNERS: Point[] = [
  { x: 0.02, y: 0.02 },
  { x: 0.98, y: 0.02 },
  { x: 0.98, y: 0.98 },
  { x: 0.02, y: 0.98 },
];

const DEFAULT_CORNERS: Point[] = [
  { x: 0.08, y: 0.1 },
  { x: 0.92, y: 0.1 },
  { x: 0.92, y: 0.9 },
  { x: 0.08, y: 0.9 },
];

const FILTERS: { key: ScanFilter; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'original', label: 'Original', icon: 'image-outline' },
  { key: 'magic', label: 'Magic Color', icon: 'sparkles' },
  { key: 'lighten', label: 'Lighten', icon: 'sunny-outline' },
  { key: 'bw', label: 'B&W', icon: 'contrast-outline' },
  { key: 'gray', label: 'Gray', icon: 'color-filter-outline' },
];

/** Renders a 4-sided polygon overlay (detected page edges) in pixel space. */
function QuadOverlay({
  corners,
  width,
  height,
  color = colors.primary,
  strokeWidth = 3,
}: {
  corners: Point[];
  width: number;
  height: number;
  color?: string;
  strokeWidth?: number;
}) {
  if (width <= 0 || height <= 0 || corners.length !== 4) return null;

  const pts = corners.map((c) => ({ x: c.x * width, y: c.y * height }));
  const edges: [typeof pts[0], typeof pts[0]][] = [
    [pts[0], pts[1]],
    [pts[1], pts[2]],
    [pts[2], pts[3]],
    [pts[3], pts[0]],
  ];

  return (
    <View style={styles.absFill} pointerEvents="none">
      {edges.map(([a, b], idx) => {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const length = Math.hypot(dx, dy);
        const angle = Math.atan2(dy, dx);
        const midX = (a.x + b.x) / 2;
        const midY = (a.y + b.y) / 2;
        return (
          <View
            key={idx}
            style={{
              position: 'absolute',
              left: midX - length / 2,
              top: midY - strokeWidth / 2,
              width: length,
              height: strokeWidth,
              backgroundColor: color,
              borderRadius: strokeWidth / 2,
              transform: [{ rotate: `${angle}rad` }],
            }}
          />
        );
      })}
      {pts.map((p, idx) => (
        <View
          key={`pt-${idx}`}
          style={{
            position: 'absolute',
            left: p.x - 6,
            top: p.y - 6,
            width: 12,
            height: 12,
            borderRadius: 6,
            backgroundColor: color,
            borderWidth: 2,
            borderColor: '#FFFFFF',
          }}
        />
      ))}
    </View>
  );
}

/** Draggable corner handle for fine-tuning detected page edges. */
function CornerHandle({
  point,
  boxWidth,
  boxHeight,
  onMove,
}: {
  point: Point;
  boxWidth: number;
  boxHeight: number;
  onMove: (next: Point) => void;
}) {
  const startRef = useRef<Point>(point);
  const latestPointRef = useRef<Point>(point);
  latestPointRef.current = point;

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          startRef.current = latestPointRef.current;
        },
        onPanResponderMove: (_, gesture) => {
          if (boxWidth <= 0 || boxHeight <= 0) return;
          const nx = Math.max(
            0.01,
            Math.min(0.99, startRef.current.x + gesture.dx / boxWidth)
          );
          const ny = Math.max(
            0.01,
            Math.min(0.99, startRef.current.y + gesture.dy / boxHeight)
          );
          onMove({ x: nx, y: ny });
        },
      }),
    [boxWidth, boxHeight, onMove]
  );

  return (
    <View
      {...panResponder.panHandlers}
      style={[
        styles.dragHandleTouch,
        {
          left: point.x * boxWidth - 22,
          top: point.y * boxHeight - 22,
        },
      ]}
    >
      <View style={styles.dragHandleDot} />
    </View>
  );
}

export function DocumentScannerModal({
  visible,
  onClose,
  onScanned,
}: DocumentScannerModalProps) {
  const cameraRef = useRef<CameraView | null>(null);
  const webViewRef = useRef<any>(null);
  const [permission, requestPermission] = useCameraPermissions();

  const [mode, setMode] = useState<ScanMode>('single');
  const [view, setView] = useState<ScreenView>('camera');
  const [flash, setFlash] = useState<FlashMode>('off');

  const [pages, setPages] = useState<ScannedPage[]>([]);
  const [editingBatchId, setEditingBatchId] = useState<string | null>(null);

  // Active draft being cropped / filtered (Single mode or editing a Batch page)
  const [draft, setDraft] = useState<{
    rawUri: string;
    rawBase64: string;
    aspect: number;
    corners: Point[];
    autoCorners: Point[];
    filter: ScanFilter;
    rotation: number;
    warpedOriginalBase64?: string;
    filteredUri?: string;
  } | null>(null);

  const [capturing, setCapturing] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [flashEffect, setFlashEffect] = useState(false);

  const [webViewReady, setWebViewReady] = useState(false);
  const [cropImgLayout, setCropImgLayout] = useState({ width: 0, height: 0 });
  const [nativeLaunched, setNativeLaunched] = useState(false);
  const [fallbackCamera, setFallbackCamera] = useState(false);

  const cmdIdRef = useRef(1);
  const pendingCmdsRef = useRef<
    Map<number, { resolve: (val: any) => void; reject: (err: Error) => void }>
  >(new Map());

  const hasExpoDocScanner = Boolean(
    CameraView.isDocumentScannerAvailable &&
    typeof CameraView.scanDocumentAsync === 'function'
  );
  const hasNativeMlKit = Boolean(NativeModules.PrintQDocumentScanner?.scanDocument);

  const makeStamp = () =>
    new Date()
      .toISOString()
      .replace(/[-:T.Z]/g, '')
      .slice(0, 14);

  const resetAndClose = useCallback(() => {
    setView('camera');
    setPages([]);
    setDraft(null);
    setEditingBatchId(null);
    setCapturing(false);
    setProcessing(false);
    setSaving(false);
    setFlashEffect(false);
    setNativeLaunched(false);
    setFallbackCamera(false);
    onClose();
  }, [onClose]);

  // Launch Google ML Kit Document Scanner (built into expo-camera SDK 58) immediately on open
  useEffect(() => {
    if (!visible) {
      setNativeLaunched(false);
      return;
    }
    if (!hasExpoDocScanner || nativeLaunched) return;

    let cancelled = false;
    setNativeLaunched(true);

    (async () => {
      try {
        const result = await CameraView.scanDocumentAsync({ requestPdf: true });
        if (cancelled) return;

        if (!result || (!result.pdfUri && (!result.pages || result.pages.length === 0))) {
          resetAndClose();
          return;
        }

        setSaving(true);
        const stamp = makeStamp();
        const pageCount = result.pages?.length || 1;
        const name =
          pageCount > 1 ? `BatchScan_${pageCount}p_${stamp}.pdf` : `Scan_${stamp}.pdf`;

        let finalPdfUri: string;
        if (result.pdfUri) {
          const dir = `${FileSystem.documentDirectory}scans/`;
          await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
          finalPdfUri = `${dir}${name}`;
          await FileSystem.copyAsync({ from: result.pdfUri, to: finalPdfUri });
        } else {
          finalPdfUri = await buildPdfFromJpegUris(result.pages, name);
        }

        const saved = await saveLocalFile({
          uri: finalPdfUri,
          name,
          mimeType: 'application/pdf',
        });
        if (!cancelled) {
          resetAndClose();
          onScanned(saved);
        }
      } catch {
        if (!cancelled) {
          setSaving(false);
          setFallbackCamera(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [visible, hasExpoDocScanner, nativeLaunched, resetAndClose, onScanned]);

  useEffect(() => {
    if (
      visible &&
      !hasExpoDocScanner &&
      permission &&
      !permission.granted &&
      permission.canAskAgain
    ) {
      requestPermission();
    }
  }, [visible, hasExpoDocScanner, permission, requestPermission]);

  const sendCanvasCommand = useCallback(
    (payload: Record<string, any>, timeoutMs = 10000): Promise<any> => {
      return new Promise((resolve, reject) => {
        if (!webViewRef.current || !webViewReady) {
          reject(new Error('Canvas engine not ready'));
          return;
        }
        const id = cmdIdRef.current++;
        const timer = setTimeout(() => {
          pendingCmdsRef.current.delete(id);
          reject(new Error('Canvas command timeout'));
        }, timeoutMs);

        pendingCmdsRef.current.set(id, {
          resolve: (val) => {
            clearTimeout(timer);
            resolve(val);
          },
          reject: (err) => {
            clearTimeout(timer);
            reject(err);
          },
        });

        const fullCmd = { ...payload, id };
        webViewRef.current.injectJavaScript(
          `window.handleScannerCommand(${JSON.stringify(fullCmd)}); true;`
        );
      });
    },
    [webViewReady]
  );

  const handleWebViewMessage = useCallback((event: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data);
      if (msg.type === 'ready') {
        setWebViewReady(true);
        return;
      }
      const pending = pendingCmdsRef.current.get(msg.id);
      if (!pending) return;
      pendingCmdsRef.current.delete(msg.id);
      if (msg.type === 'error') {
        pending.reject(new Error(msg.message || 'Canvas error'));
      } else {
        pending.resolve(msg);
      }
    } catch {
      // Ignore malformed messages
    }
  }, []);

  const writeBase64Jpeg = async (base64: string, prefix: string): Promise<string> => {
    const dir = `${FileSystem.cacheDirectory}scan_pages/`;
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
    const uri = `${dir}${prefix}_${Date.now()}.jpg`;
    await FileSystem.writeAsStringAsync(uri, base64, {
      encoding: FileSystem.EncodingType.Base64,
    });
    return uri;
  };

  const savePagesAsPdf = async (uris: string[], isBatch: boolean) => {
    if (uris.length === 0) return;
    setSaving(true);
    try {
      const stamp = makeStamp();
      const name =
        isBatch && uris.length > 1
          ? `BatchScan_${uris.length}p_${stamp}.pdf`
          : `Scan_${stamp}.pdf`;
      const pdfUri = await buildPdfFromJpegUris(uris, name);
      const saved = await saveLocalFile({
        uri: pdfUri,
        name,
        mimeType: 'application/pdf',
      });
      resetAndClose();
      onScanned(saved);
    } catch (err: any) {
      Alert.alert('Save Failed', err?.message || 'Could not generate PDF from scanned pages.');
    } finally {
      setSaving(false);
    }
  };

  const handleNativeAutoScan = async () => {
    const nativeScanner = NativeModules.PrintQDocumentScanner;
    if (!nativeScanner?.scanDocument) return;

    try {
      setSaving(true);
      const result = await nativeScanner.scanDocument(mode);
      const stamp = makeStamp();

      if (result?.pdfUri) {
        const pageCount = result.pdfPageCount || result.pageCount || 1;
        const name =
          mode === 'batch' && pageCount > 1
            ? `BatchScan_${pageCount}p_${stamp}.pdf`
            : `Scan_${stamp}.pdf`;
        const dir = `${FileSystem.documentDirectory}scans/`;
        await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
        const dest = `${dir}${name}`;
        await FileSystem.copyAsync({ from: result.pdfUri, to: dest });
        const saved = await saveLocalFile({
          uri: dest,
          name,
          mimeType: 'application/pdf',
        });
        resetAndClose();
        onScanned(saved);
        return;
      }

      if (Array.isArray(result?.pages) && result.pages.length > 0) {
        await savePagesAsPdf(result.pages, mode === 'batch');
      }
    } catch (err: any) {
      if (err?.code !== 'SCAN_CANCELLED') {
        Alert.alert('Scanner Error', err?.message || 'Auto-edge scanner unavailable.');
      }
    } finally {
      setSaving(false);
    }
  };

  const triggerShutterFlash = () => {
    setFlashEffect(true);
    setTimeout(() => setFlashEffect(false), 120);
  };

  const handleCapture = async () => {
    if (!cameraRef.current || capturing || saving) return;
    setCapturing(true);

    try {
      triggerShutterFlash();
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.88,
        base64: true,
        shutterSound: true,
      });
      if (!photo?.uri) return;

      const base64 =
        photo.base64 ||
        (await FileSystem.readAsStringAsync(photo.uri, {
          encoding: FileSystem.EncodingType.Base64,
        }));

      let detectedCorners: Point[] = DEFAULT_CORNERS;
      let aspect =
        photo.width && photo.height
          ? Math.min(photo.width, photo.height) / Math.max(photo.width, photo.height)
          : 0.75;

      if (webViewReady && base64) {
        try {
          const det = await sendCanvasCommand({ type: 'detect', base64 }, 5000);
          if (det?.imgWidth && det?.imgHeight) {
            aspect = det.imgWidth / det.imgHeight;
          }
          if (det?.detected && Array.isArray(det.corners) && det.corners.length === 4) {
            detectedCorners = det.corners;
          }
        } catch {
          // Keep default corners
        }
      }

      if (mode === 'single') {
        setEditingBatchId(null);
        setDraft({
          rawUri: photo.uri,
          rawBase64: base64,
          aspect,
          corners: detectedCorners,
          autoCorners: detectedCorners,
          filter: 'magic',
          rotation: 0,
        });
        setView('crop_edit');
      } else {
        // Batch mode: auto perspective-warp + Magic Color filter just like CamScanner
        let finalUri = photo.uri;
        if (webViewReady && base64) {
          try {
            const warped = await sendCanvasCommand(
              {
                type: 'warp',
                base64,
                corners: detectedCorners,
                filter: 'magic',
                rotation: 0,
              },
              9000
            );
            if (warped?.base64) {
              finalUri = await writeBase64Jpeg(warped.base64, 'batch_scan');
            }
          } catch {
            // Fall back to raw photo if warp fails
          }
        }
        setPages((prev) => [
          ...prev,
          {
            id: `${Date.now()}-${prev.length + 1}`,
            uri: finalUri,
            rawUri: photo.uri,
            rawBase64: base64,
            aspect,
            corners: detectedCorners,
            autoCorners: detectedCorners,
            filter: 'magic',
            rotation: 0,
          },
        ]);
      }
    } catch (err: any) {
      Alert.alert('Capture Failed', err?.message || 'Could not capture photo.');
    } finally {
      setCapturing(false);
    }
  };

  /** Step 1 -> Step 2: Perspective-warp the cropped quad and show CamScanner filter preview */
  const handleProceedToFilter = async () => {
    if (!draft || processing) return;
    setProcessing(true);
    try {
      // First warp to clean 'original' so switching filters in Step 2 is instant
      const origRes = await sendCanvasCommand(
        {
          type: 'warp',
          base64: draft.rawBase64,
          corners: draft.corners,
          filter: 'original',
          rotation: draft.rotation,
        },
        10000
      );
      const warpedOriginalBase64 = origRes.base64 as string;

      let displayBase64 = warpedOriginalBase64;
      if (draft.filter !== 'original') {
        const filtRes = await sendCanvasCommand(
          {
            type: 'filter',
            base64: warpedOriginalBase64,
            filter: draft.filter,
            rotation: 0,
          },
          8000
        );
        displayBase64 = filtRes.base64;
      }

      const filteredUri = await writeBase64Jpeg(displayBase64, `scan_${draft.filter}`);
      setDraft((prev) =>
        prev
          ? {
            ...prev,
            warpedOriginalBase64,
            filteredUri,
          }
          : prev
      );
      setView('filter_edit');
    } catch (err: any) {
      Alert.alert('Crop Failed', err?.message || 'Could not straighten scanned page.');
    } finally {
      setProcessing(false);
    }
  };

  /** Live-switch CamScanner filter on the straightened page */
  const handleSelectFilter = async (nextFilter: ScanFilter) => {
    if (!draft || !draft.warpedOriginalBase64 || processing) return;
    if (draft.filter === nextFilter) return;
    setProcessing(true);
    try {
      let outBase64 = draft.warpedOriginalBase64;
      if (nextFilter !== 'original') {
        const res = await sendCanvasCommand(
          {
            type: 'filter',
            base64: draft.warpedOriginalBase64,
            filter: nextFilter,
            rotation: 0,
          },
          8000
        );
        outBase64 = res.base64;
      }
      const nextUri = await writeBase64Jpeg(outBase64, `scan_${nextFilter}`);
      setDraft((prev) =>
        prev ? { ...prev, filter: nextFilter, filteredUri: nextUri } : prev
      );
    } catch {
      // Keep current filter
    } finally {
      setProcessing(false);
    }
  };

  /** Rotate in Filter view */
  const handleRotateInFilter = async () => {
    if (!draft || !draft.warpedOriginalBase64 || processing) return;
    setProcessing(true);
    try {
      const nextRot = (draft.rotation + 90) % 360;
      const rotOrig = await sendCanvasCommand(
        {
          type: 'filter',
          base64: draft.warpedOriginalBase64,
          filter: 'original',
          rotation: 90,
        },
        8000
      );
      const newOrigBase64 = rotOrig.base64 as string;
      let displayBase64 = newOrigBase64;
      if (draft.filter !== 'original') {
        const filt = await sendCanvasCommand(
          {
            type: 'filter',
            base64: newOrigBase64,
            filter: draft.filter,
            rotation: 0,
          },
          8000
        );
        displayBase64 = filt.base64;
      }
      const nextUri = await writeBase64Jpeg(displayBase64, `scan_rot`);
      setDraft((prev) =>
        prev
          ? {
            ...prev,
            rotation: nextRot,
            warpedOriginalBase64: newOrigBase64,
            filteredUri: nextUri,
          }
          : prev
      );
    } catch {
      // Ignore
    } finally {
      setProcessing(false);
    }
  };

  /** Finish Step 2: Save Single PDF OR update edited Batch page */
  const handleConfirmFilteredPage = async () => {
    if (!draft) return;
    const finalUri = draft.filteredUri || draft.rawUri;

    if (editingBatchId) {
      setPages((prev) =>
        prev.map((p) =>
          p.id === editingBatchId
            ? {
              ...p,
              uri: finalUri,
              corners: draft.corners,
              filter: draft.filter,
              rotation: draft.rotation,
            }
            : p
        )
      );
      setEditingBatchId(null);
      setDraft(null);
      setView('batch_review');
      return;
    }

    await savePagesAsPdf([finalUri], false);
  };

  const handleOpenBatchPageEditor = (page: ScannedPage) => {
    setEditingBatchId(page.id);
    setDraft({
      rawUri: page.rawUri,
      rawBase64: page.rawBase64,
      aspect: page.aspect,
      corners: page.corners,
      autoCorners: page.autoCorners,
      filter: page.filter,
      rotation: page.rotation,
    });
    setView('crop_edit');
  };

  const handleImportGallery = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: mode === 'batch',
      allowsEditing: false,
      quality: 0.9,
      base64: true,
    });
    if (result.canceled || !result.assets?.length) return;

    if (mode === 'single') {
      const asset = result.assets[0];
      const base64 =
        asset.base64 ||
        (await FileSystem.readAsStringAsync(asset.uri, {
          encoding: FileSystem.EncodingType.Base64,
        }));
      let corners = DEFAULT_CORNERS;
      if (webViewReady && base64) {
        try {
          const det = await sendCanvasCommand({ type: 'detect', base64 }, 4000);
          if (det?.detected && Array.isArray(det.corners) && det.corners.length === 4) {
            corners = det.corners;
          }
        } catch {
          // Keep defaults
        }
      }
      const aspect =
        asset.width && asset.height ? asset.width / asset.height : 0.75;
      setEditingBatchId(null);
      setDraft({
        rawUri: asset.uri,
        rawBase64: base64,
        aspect,
        corners,
        autoCorners: corners,
        filter: 'magic',
        rotation: 0,
      });
      setView('crop_edit');
    } else {
      const added: ScannedPage[] = [];
      for (let i = 0; i < result.assets.length; i++) {
        const a = result.assets[i];
        const b64 =
          a.base64 ||
          (await FileSystem.readAsStringAsync(a.uri, {
            encoding: FileSystem.EncodingType.Base64,
          }));
        added.push({
          id: `${Date.now()}-${i}`,
          uri: a.uri,
          rawUri: a.uri,
          rawBase64: b64,
          aspect: a.width && a.height ? a.width / a.height : 0.75,
          corners: FULL_CORNERS,
          autoCorners: DEFAULT_CORNERS,
          filter: 'original',
          rotation: 0,
        });
      }
      setPages((prev) => [...prev, ...added]);
    }
  };

  const cycleFlash = () => {
    setFlash((prev) => (prev === 'off' ? 'on' : prev === 'on' ? 'auto' : 'off'));
  };

  const flashIconName =
    flash === 'on' ? 'flash' : flash === 'auto' ? 'flash-outline' : 'flash-off-outline';

  const handleRemovePage = (id: string) => {
    setPages((prev) => {
      const next = prev.filter((p) => p.id !== id);
      if (next.length === 0) {
        setView('camera');
      }
      return next;
    });
  };

  const updateDraftCorner = useCallback((index: number, nextPt: Point) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const nextCorners = [...prev.corners];
      nextCorners[index] = nextPt;
      return { ...prev, corners: nextCorners };
    });
  }, []);

  const isFullSelected = useMemo(() => {
    if (!draft) return false;
    return (
      Math.abs(draft.corners[0].x - 0.02) < 0.02 &&
      Math.abs(draft.corners[0].y - 0.02) < 0.02 &&
      Math.abs(draft.corners[2].x - 0.98) < 0.02 &&
      Math.abs(draft.corners[2].y - 0.98) < 0.02
    );
  }, [draft]);

  const handleToggleAllOrAuto = () => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        corners: isFullSelected ? prev.autoCorners : FULL_CORNERS,
      };
    });
  };

  const handleCropImgLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setCropImgLayout({ width, height });
  };

  const latestBatchPage = pages.length > 0 ? pages[pages.length - 1] : null;

  if (hasExpoDocScanner && !fallbackCamera) {
    if (!visible || !saving) return null;
    return (
      <Modal visible transparent animationType="fade" onRequestClose={resetAndClose}>
        <View style={styles.savingOverlay}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={styles.savingText}>Saving scanned PDF...</Text>
        </View>
      </Modal>
    );
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={resetAndClose}
    >
      <StatusBar barStyle="light-content" />
      <SafeAreaView style={styles.root}>
        {/* Hidden headless HTML5 Canvas engine */}
        <View style={styles.hiddenEngine} pointerEvents="none">
          <WebView
            ref={webViewRef}
            originWhitelist={['*']}
            source={{ html: PAGE_DETECTOR_HTML }}
            javaScriptEnabled
            onMessage={handleWebViewMessage}
          />
        </View>

        {/* ===================== 1. LIVE CAMERA ===================== */}
        {view === 'camera' && (
          <View style={styles.cameraContainer}>
            {!permission ? (
              <View style={styles.centerBox}>
                <ActivityIndicator size="large" color={colors.primary} />
              </View>
            ) : !permission.granted ? (
              <View style={styles.centerBox}>
                <Ionicons name="camera-outline" size={52} color="#9CA3AF" />
                <Text style={styles.permTitle}>Camera Permission Needed</Text>
                <Text style={styles.permDesc}>
                  Allow camera access to scan documents in Single or Batch mode.
                </Text>
                <TouchableOpacity style={styles.permBtn} onPress={requestPermission}>
                  <Text style={styles.permBtnText}>Allow Camera</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.permCancel} onPress={resetAndClose}>
                  <Text style={styles.permCancelText}>Close</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <>
                <CameraView
                  ref={cameraRef}
                  style={styles.absFill}
                  facing="back"
                  flash={flash}
                  ratio="16:9"
                />

                {/* Clean CamScanner viewfinder frame */}
                <View style={styles.overlayLayer} pointerEvents="none">
                  <View style={styles.frameBox}>
                    <View style={[styles.corner, styles.cornerTL]} />
                    <View style={[styles.corner, styles.cornerTR]} />
                    <View style={[styles.corner, styles.cornerBL]} />
                    <View style={[styles.corner, styles.cornerBR]} />
                  </View>
                </View>

                {flashEffect && <View style={styles.shutterFlash} pointerEvents="none" />}

                {/* Top Camera Bar */}
                <View style={styles.topBar}>
                  <TouchableOpacity
                    style={styles.topIconBtn}
                    onPress={resetAndClose}
                    hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                    accessibilityRole="button"
                    accessibilityLabel="Close scanner"
                  >
                    <Ionicons name="close" size={24} color="#FFFFFF" />
                  </TouchableOpacity>

                  <View style={styles.topHintPill}>
                    <Ionicons name="scan-outline" size={14} color={colors.primary} />
                    <Text style={styles.topHintText}>
                      {mode === 'batch' && pages.length > 0
                        ? `${pages.length} ${pages.length === 1 ? 'page' : 'pages'} scanned`
                        : 'Place page inside frame'}
                    </Text>
                  </View>

                  <View style={styles.topRightRow}>
                    <TouchableOpacity
                      style={styles.topIconBtn}
                      onPress={cycleFlash}
                      hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                      accessibilityRole="button"
                      accessibilityLabel={`Toggle flash, currently ${flash}`}
                    >
                      <Ionicons
                        name={flashIconName}
                        size={20}
                        color={flash === 'off' ? '#FFFFFF' : '#FACC15'}
                      />
                    </TouchableOpacity>

                    {hasNativeMlKit && (
                      <TouchableOpacity
                        style={styles.autoEdgeBtn}
                        onPress={handleNativeAutoScan}
                        hitSlop={8}
                      >
                        <Text style={styles.autoEdgeText}>Auto</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>

                {/* Bottom CamScanner Control Deck */}
                <View style={styles.bottomDeck}>
                  {/* Side-by-side Single / Batch tabs directly above shutter */}
                  <View style={styles.modeTabsRow}>
                    <TouchableOpacity
                      style={[styles.modeTab, mode === 'single' && styles.modeTabActive]}
                      onPress={() => setMode('single')}
                      activeOpacity={0.8}
                      accessibilityRole="tab"
                      accessibilityLabel="Single page scan"
                      accessibilityState={{ selected: mode === 'single' }}
                    >
                      <Text
                        style={[
                          styles.modeTabText,
                          mode === 'single' && styles.modeTabTextActive,
                        ]}
                      >
                        Single
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.modeTab, mode === 'batch' && styles.modeTabActive]}
                      onPress={() => setMode('batch')}
                      activeOpacity={0.8}
                      accessibilityRole="tab"
                      accessibilityLabel="Batch multi-page scan"
                      accessibilityState={{ selected: mode === 'batch' }}
                    >
                      <Text
                        style={[
                          styles.modeTabText,
                          mode === 'batch' && styles.modeTabTextActive,
                        ]}
                      >
                        Batch
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {/* Shutter Row */}
                  <View style={styles.shutterRow}>
                    <View style={styles.sideSlot}>
                      {mode === 'batch' && latestBatchPage ? (
                        <TouchableOpacity
                          style={styles.batchThumbBtn}
                          onPress={() => setView('batch_review')}
                          activeOpacity={0.85}
                        >
                          <Image
                            source={{ uri: latestBatchPage.uri }}
                            style={styles.batchThumbImg}
                          />
                          <View style={styles.batchCountBadge}>
                            <Text style={styles.batchCountText}>{pages.length}</Text>
                          </View>
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity
                          style={styles.galleryBtn}
                          onPress={handleImportGallery}
                          activeOpacity={0.8}
                        >
                          <Ionicons name="images-outline" size={22} color="#FFFFFF" />
                          <Text style={styles.sideBtnLabel}>Import</Text>
                        </TouchableOpacity>
                      )}
                    </View>

                    <TouchableOpacity
                      style={styles.shutterOuter}
                      onPress={handleCapture}
                      disabled={capturing || saving}
                      activeOpacity={0.8}
                      accessibilityRole="button"
                      accessibilityLabel="Capture document page"
                      accessibilityState={{ disabled: capturing || saving, busy: capturing }}
                    >
                      <View style={styles.shutterInner}>
                        {capturing ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <Ionicons name="camera" size={26} color="#FFFFFF" />
                        )}
                      </View>
                    </TouchableOpacity>

                    <View style={styles.sideSlot}>
                      {mode === 'batch' && pages.length > 0 ? (
                        <TouchableOpacity
                          style={styles.doneBtn}
                          onPress={() => setView('batch_review')}
                          disabled={saving}
                          activeOpacity={0.85}
                        >
                          <Ionicons name="checkmark" size={22} color="#FFFFFF" />
                          <Text style={styles.doneBtnText}>Next</Text>
                        </TouchableOpacity>
                      ) : (
                        <View style={styles.sidePlaceholder} />
                      )}
                    </View>
                  </View>
                </View>

                {saving && (
                  <View style={styles.savingOverlay}>
                    <ActivityIndicator size="large" color={colors.primary} />
                    <Text style={styles.savingText}>Creating PDF...</Text>
                  </View>
                )}
              </>
            )}
          </View>
        )}

        {/* ===================== 2. CAMSCANNER CROP & ROTATE ===================== */}
        {view === 'crop_edit' && draft && (
          <View style={styles.reviewRoot}>
            <View style={styles.reviewHeader}>
              <TouchableOpacity
                style={styles.topIconBtn}
                onPress={() => {
                  if (editingBatchId) {
                    setEditingBatchId(null);
                    setDraft(null);
                    setView('batch_review');
                  } else {
                    setDraft(null);
                    setView('camera');
                  }
                }}
              >
                <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
              </TouchableOpacity>
              <View style={styles.reviewHeaderCenter}>
                <Text style={styles.reviewTitle}>Crop Document</Text>
                <Text style={styles.reviewSub}>Drag corners to align page edges</Text>
              </View>
              <TouchableOpacity
                style={styles.topIconBtn}
                onPress={resetAndClose}
              >
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            <View style={styles.reviewImageWrap}>
              <View
                style={[styles.cropBox, { aspectRatio: draft.aspect || 0.75 }]}
                onLayout={handleCropImgLayout}
              >
                <Image
                  source={{ uri: draft.rawUri }}
                  style={styles.cropImg}
                  resizeMode="stretch"
                />
                <QuadOverlay
                  corners={draft.corners}
                  width={cropImgLayout.width}
                  height={cropImgLayout.height}
                  color={colors.primary}
                  strokeWidth={2.5}
                />
                {cropImgLayout.width > 0 &&
                  draft.corners.map((pt, idx) => (
                    <CornerHandle
                      key={idx}
                      point={pt}
                      boxWidth={cropImgLayout.width}
                      boxHeight={cropImgLayout.height}
                      onMove={(next) => updateDraftCorner(idx, next)}
                    />
                  ))}
              </View>
            </View>

            {/* CamScanner Crop Toolbar */}
            <View style={styles.camToolbar}>
              <TouchableOpacity
                style={styles.toolItem}
                onPress={() => {
                  if (editingBatchId) {
                    setEditingBatchId(null);
                    setDraft(null);
                    setView('batch_review');
                  } else {
                    setDraft(null);
                    setView('camera');
                  }
                }}
              >
                <Ionicons name="refresh" size={20} color="#E5E7EB" />
                <Text style={styles.toolLabel}>
                  {editingBatchId ? 'Back' : 'Retake'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.toolItem}
                onPress={() =>
                  setDraft((prev) =>
                    prev ? { ...prev, rotation: (prev.rotation + 270) % 360 } : prev
                  )
                }
              >
                <Ionicons name="return-up-back" size={20} color="#E5E7EB" />
                <Text style={styles.toolLabel}>Left</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.toolItem}
                onPress={() =>
                  setDraft((prev) =>
                    prev ? { ...prev, rotation: (prev.rotation + 90) % 360 } : prev
                  )
                }
              >
                <Ionicons name="return-up-forward" size={20} color="#E5E7EB" />
                <Text style={styles.toolLabel}>Right</Text>
              </TouchableOpacity>

              <TouchableOpacity style={styles.toolItem} onPress={handleToggleAllOrAuto}>
                <Ionicons
                  name={isFullSelected ? 'contract-outline' : 'expand-outline'}
                  size={20}
                  color="#E5E7EB"
                />
                <Text style={styles.toolLabel}>{isFullSelected ? 'Auto' : 'All'}</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.nextArrowBtn}
                onPress={handleProceedToFilter}
                disabled={processing}
              >
                {processing ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Ionicons name="arrow-forward" size={22} color="#FFFFFF" />
                )}
              </TouchableOpacity>
            </View>
          </View>
        )}

        {/* ===================== 3. CAMSCANNER FILTER & ENHANCE ===================== */}
        {view === 'filter_edit' && draft && (
          <View style={styles.reviewRoot}>
            <View style={styles.reviewHeader}>
              <TouchableOpacity
                style={styles.topIconBtn}
                onPress={() => setView('crop_edit')}
              >
                <Ionicons name="crop-outline" size={20} color="#FFFFFF" />
              </TouchableOpacity>
              <View style={styles.reviewHeaderCenter}>
                <Text style={styles.reviewTitle}>Enhance Scan</Text>
                <Text style={styles.reviewSub}>Choose CamScanner filter</Text>
              </View>
              <TouchableOpacity
                style={styles.topIconBtn}
                onPress={handleRotateInFilter}
                disabled={processing}
              >
                <Ionicons name="refresh-outline" size={20} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            <View style={styles.reviewImageWrap}>
              <Image
                source={{ uri: draft.filteredUri || draft.rawUri }}
                style={styles.filteredPreviewImg}
                resizeMode="contain"
              />
              {processing && (
                <View style={styles.filterLoadingPill}>
                  <ActivityIndicator size="small" color="#FFFFFF" />
                  <Text style={styles.filterLoadingText}>Enhancing...</Text>
                </View>
              )}
            </View>

            {/* Horizontal CamScanner Filter Strip */}
            <View style={styles.filterDeck}>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.filterStrip}
              >
                {FILTERS.map((f) => {
                  const active = draft.filter === f.key;
                  return (
                    <TouchableOpacity
                      key={f.key}
                      style={[styles.filterChip, active && styles.filterChipActive]}
                      onPress={() => handleSelectFilter(f.key)}
                      disabled={processing}
                      activeOpacity={0.8}
                    >
                      <Ionicons
                        name={f.icon}
                        size={18}
                        color={active ? '#FFFFFF' : '#9CA3AF'}
                      />
                      <Text
                        style={[
                          styles.filterChipText,
                          active && styles.filterChipTextActive,
                        ]}
                      >
                        {f.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <View style={styles.filterActionsRow}>
                <TouchableOpacity
                  style={styles.retakeBtn}
                  onPress={() => setView('crop_edit')}
                  disabled={saving || processing}
                >
                  <Ionicons name="crop" size={17} color="#FFFFFF" />
                  <Text style={styles.retakeBtnText}>Re-Crop</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.savePdfBtn}
                  onPress={handleConfirmFilteredPage}
                  disabled={saving || processing}
                >
                  {saving ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <Ionicons name="checkmark-circle" size={18} color="#FFFFFF" />
                      <Text style={styles.savePdfBtnText}>
                        {editingBatchId ? 'Update Page' : 'Save PDF'}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}

        {/* ===================== 4. BATCH REVIEW ===================== */}
        {view === 'batch_review' && (
          <View style={styles.reviewRoot}>
            <View style={styles.reviewHeader}>
              <TouchableOpacity
                style={styles.topIconBtn}
                onPress={() => setView('camera')}
              >
                <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
              </TouchableOpacity>
              <View style={styles.reviewHeaderCenter}>
                <Text style={styles.reviewTitle}>
                  Batch Scan ({pages.length} {pages.length === 1 ? 'page' : 'pages'})
                </Text>
                <Text style={styles.reviewSub}>Tap any page to crop or change filter</Text>
              </View>
              <TouchableOpacity style={styles.topIconBtn} onPress={resetAndClose}>
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            <FlatList
              data={pages}
              keyExtractor={(item) => item.id}
              numColumns={2}
              contentContainerStyle={styles.batchGrid}
              columnWrapperStyle={styles.batchGridRow}
              renderItem={({ item, index }) => (
                <TouchableOpacity
                  style={styles.gridCard}
                  onPress={() => handleOpenBatchPageEditor(item)}
                  activeOpacity={0.85}
                >
                  <Image source={{ uri: item.uri }} style={styles.gridImg} />
                  <View style={styles.gridPageBadge}>
                    <Text style={styles.gridPageBadgeText}>Page {index + 1}</Text>
                  </View>
                  <View style={styles.gridEditBadge}>
                    <Ionicons name="crop" size={12} color="#FFFFFF" />
                  </View>
                  <TouchableOpacity
                    style={styles.gridRemoveBtn}
                    onPress={() => handleRemovePage(item.id)}
                  >
                    <Ionicons name="trash-outline" size={15} color="#FFFFFF" />
                  </TouchableOpacity>
                </TouchableOpacity>
              )}
            />

            <View style={styles.reviewFooter}>
              <TouchableOpacity
                style={styles.retakeBtn}
                onPress={() => setView('camera')}
                disabled={saving}
              >
                <Ionicons name="camera-outline" size={18} color="#FFFFFF" />
                <Text style={styles.retakeBtnText}>Add More</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.savePdfBtn, pages.length === 0 && { opacity: 0.5 }]}
                onPress={() =>
                  savePagesAsPdf(
                    pages.map((p) => p.uri),
                    true
                  )
                }
                disabled={saving || pages.length === 0}
              >
                {saving ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Ionicons name="document-text-outline" size={18} color="#FFFFFF" />
                    <Text style={styles.savePdfBtnText}>
                      Save PDF ({pages.length})
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  hiddenEngine: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
    left: -10,
    top: -10,
  },
  absFill: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  cameraContainer: {
    flex: 1,
    backgroundColor: '#000000',
  },
  cameraStage: {
    flex: 1,
  },
  cameraPreview: {
    flex: 1,
  },
  overlayLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    paddingBottom: 155,
    paddingTop: 72,
    paddingHorizontal: 24,
  },
  frameBox: {
    width: '100%',
    aspectRatio: 0.72,
    maxHeight: '100%',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: 'rgba(255,255,255,0.35)',
    borderRadius: 6,
  },
  corner: {
    position: 'absolute',
    width: 30,
    height: 30,
    borderColor: colors.primary,
  },
  cornerTL: {
    top: -2,
    left: -2,
    borderTopWidth: 4,
    borderLeftWidth: 4,
    borderTopLeftRadius: 6,
  },
  cornerTR: {
    top: -2,
    right: -2,
    borderTopWidth: 4,
    borderRightWidth: 4,
    borderTopRightRadius: 6,
  },
  cornerBL: {
    bottom: -2,
    left: -2,
    borderBottomWidth: 4,
    borderLeftWidth: 4,
    borderBottomLeftRadius: 6,
  },
  cornerBR: {
    bottom: -2,
    right: -2,
    borderBottomWidth: 4,
    borderRightWidth: 4,
    borderBottomRightRadius: 6,
  },
  shutterFlash: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(255,255,255,0.65)',
  },
  topBar: {
    position: 'absolute',
    top: 12,
    left: 14,
    right: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  topIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(0,0,0,0.52)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  topIconBtnActive: {
    backgroundColor: colors.primary,
  },
  topHintPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radii.full,
    backgroundColor: 'rgba(0,0,0,0.58)',
  },
  topHintPillDetected: {
    backgroundColor: colors.primary,
  },
  topHintText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  topRightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  autoEdgeBtn: {
    paddingHorizontal: 10,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  autoEdgeText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  bottomDeck: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingTop: 12,
    paddingBottom: 24,
    paddingHorizontal: 20,
  },
  modeTabsRow: {
    flexDirection: 'row',
    alignSelf: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: radii.full,
    padding: 3,
    marginBottom: 18,
    gap: 4,
  },
  modeTab: {
    paddingHorizontal: 22,
    paddingVertical: 7,
    borderRadius: radii.full,
  },
  modeTabActive: {
    backgroundColor: colors.primary,
  },
  modeTabText: {
    color: '#D1D5DB',
    fontSize: 13,
    fontWeight: '700',
  },
  modeTabTextActive: {
    color: '#FFFFFF',
  },
  shutterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sideSlot: {
    width: 82,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sidePlaceholder: {
    width: 54,
    height: 54,
  },
  galleryBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  sideBtnLabel: {
    color: '#E5E7EB',
    fontSize: 11,
    fontWeight: '600',
  },
  batchThumbBtn: {
    width: 54,
    height: 66,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    overflow: 'visible',
  },
  batchThumbImg: {
    width: '100%',
    height: '100%',
    borderRadius: 6,
  },
  batchCountBadge: {
    position: 'absolute',
    top: -8,
    right: -8,
    minWidth: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
    borderWidth: 2,
    borderColor: '#000000',
  },
  batchCountText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  shutterOuter: {
    width: 74,
    height: 74,
    borderRadius: 37,
    borderWidth: 4,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
  },
  shutterInner: {
    width: '100%',
    height: '100%',
    borderRadius: 31,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: colors.primary,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radii.full,
  },
  doneBtnText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  savingOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  savingText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '600',
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  permTitle: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '700',
    marginTop: 14,
  },
  permDesc: {
    color: '#9CA3AF',
    fontSize: 14,
    textAlign: 'center',
    marginTop: 8,
    marginBottom: 22,
  },
  permBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: radii.md,
  },
  permBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  permCancel: {
    marginTop: 14,
    padding: 8,
  },
  permCancelText: {
    color: '#9CA3AF',
    fontSize: 14,
  },
  reviewRoot: {
    flex: 1,
    backgroundColor: '#111827',
  },
  reviewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  reviewHeaderCenter: {
    alignItems: 'center',
  },
  reviewTitle: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
  },
  reviewSub: {
    color: '#9CA3AF',
    fontSize: 11,
    marginTop: 1,
  },
  reviewImageWrap: {
    flex: 1,
    padding: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cropBox: {
    maxWidth: '100%',
    maxHeight: '100%',
    width: '100%',
    overflow: 'visible',
  },
  cropImg: {
    width: '100%',
    height: '100%',
    borderRadius: 6,
  },
  filteredPreviewImg: {
    width: '100%',
    height: '100%',
    borderRadius: 6,
  },
  filterLoadingPill: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(0,0,0,0.72)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radii.full,
  },
  filterLoadingText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  dragHandleTouch: {
    position: 'absolute',
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dragHandleDot: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.primary,
    borderWidth: 3,
    borderColor: '#FFFFFF',
    elevation: 4,
  },
  camToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    paddingBottom: 22,
    backgroundColor: '#0B1220',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
  },
  toolItem: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    minWidth: 52,
  },
  toolLabel: {
    color: '#D1D5DB',
    fontSize: 11,
    fontWeight: '600',
  },
  nextArrowBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterDeck: {
    backgroundColor: '#0B1220',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
    paddingTop: 12,
    paddingBottom: 22,
  },
  filterStrip: {
    paddingHorizontal: 14,
    gap: 10,
    paddingBottom: 14,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radii.full,
    backgroundColor: '#1F2937',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  filterChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterChipText: {
    color: '#D1D5DB',
    fontSize: 12,
    fontWeight: '700',
  },
  filterChipTextActive: {
    color: '#FFFFFF',
  },
  filterActionsRow: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 16,
  },
  reviewFooter: {
    flexDirection: 'row',
    gap: 12,
    padding: 16,
    paddingBottom: 24,
    backgroundColor: '#0B1220',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
  },
  retakeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 13,
    borderRadius: radii.md,
    backgroundColor: '#1F2937',
  },
  retakeBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  savePdfBtn: {
    flex: 1.4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 13,
    borderRadius: radii.md,
    backgroundColor: colors.primary,
  },
  savePdfBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  batchGrid: {
    padding: spacing.lg,
    gap: 12,
  },
  batchGridRow: {
    gap: 12,
  },
  gridCard: {
    flex: 1,
    aspectRatio: 0.72,
    borderRadius: radii.md,
    overflow: 'hidden',
    backgroundColor: '#1F2937',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  gridImg: {
    width: '100%',
    height: '100%',
  },
  gridPageBadge: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    backgroundColor: 'rgba(0,0,0,0.72)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  gridPageBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  gridEditBadge: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridRemoveBtn: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(220,38,38,0.88)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
