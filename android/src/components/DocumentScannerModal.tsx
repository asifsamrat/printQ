import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  LayoutChangeEvent,
  Modal,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { Ionicons } from '@expo/vector-icons';
import { colors, radii, spacing } from '../theme/theme';
import { buildPdfFromJpegUris } from '../utils/pdfBuilder';
import { PAGE_DETECTOR_HTML } from '../utils/pageDetectorHtml';
import { SavedLocalFile, saveLocalFile } from '../utils/savedFiles';
import {
  DEFAULT_ADJUSTMENTS,
  DEFAULT_SCAN_SETTINGS,
  QUALITY_PRESETS,
  ScanAdjustments,
  ScanFilter,
  ScanMode,
  ScanSettings,
  hasAdjustments,
  loadScanSettings,
  saveScanSettings,
} from '../utils/scanSettings';
import {
  FULL_CORNERS,
  Point,
  blendQuads,
  isValidQuad,
  maxCornerDelta,
  photoToPreview,
} from './scanner/geometry';
import { CropEditor, QuadLines } from './scanner/CropEditor';
import { AdjustSlider } from './scanner/AdjustSlider';
import { FILTER_OPTIONS } from './scanner/filters';
import {
  canResizeNatively,
  captureFrame,
  prepareFromUri,
  readBase64,
  writeBase64Jpeg,
} from './scanner/imageSource';

interface DocumentScannerModalProps {
  visible: boolean;
  onClose: () => void;
  onScanned: (savedFile: SavedLocalFile) => void;
}

type ScreenView = 'camera' | 'crop_edit' | 'filter_edit' | 'batch_review';

interface ScannedPage {
  id: string;
  uri: string; // final straightened + filtered page
  rawUri: string; // upright photo the page was cut from
  rawAspect: number;
  corners: Point[];
  autoCorners: Point[];
  filter: ScanFilter;
  rotation: number;
  adjust: ScanAdjustments;
  outAspect: number;
}

interface Draft {
  rawUri: string;
  aspect: number;
  corners: Point[];
  autoCorners: Point[];
  filter: ScanFilter;
  rotation: number;
  adjust: ScanAdjustments;
  warpedOriginalBase64?: string;
  filteredUri?: string;
  outAspect?: number;
}

interface LiveQuad {
  corners: Point[];
  aspect: number;
  stable: number;
  /** Auto-capture already fired for this page; waiting for the next one. */
  awaiting: boolean;
}

/** Live preview frames: longest side in px. Small keeps detection at several frames per second. */
const LIVE_FRAME_DIM = 480;
/** Consecutive steady detections before auto-capture fires. */
const STABLE_FRAMES = 4;
/** Max corner movement (fraction of the frame) between frames that still counts as "steady". */
const STABLE_DELTA = 0.018;
/** Minimum detection confidence for auto-capture. */
const AUTO_CAPTURE_CONFIDENCE = 0.8;

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function makeStamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function defaultDocName(): string {
  return `Scan_${makeStamp()}`;
}

function toPdfFileName(input: string): string {
  const clean = input
    .replace(/\.pdf$/i, '')
    .replace(/[\\/:*?"<>|]+/g, '')
    .trim();
  return `${clean || defaultDocName()}.pdf`;
}

export function DocumentScannerModal({ visible, onClose, onScanned }: DocumentScannerModalProps) {
  const cameraRef = useRef<CameraView | null>(null);
  const webViewRef = useRef<any>(null);
  const onCloseRef = useRef(onClose);
  const onScannedRef = useRef(onScanned);
  const [permission, requestPermission] = useCameraPermissions();

  const [settings, setSettings] = useState<ScanSettings>(DEFAULT_SCAN_SETTINGS);
  const [mode, setMode] = useState<ScanMode>('single');
  const [view, setView] = useState<ScreenView>('camera');
  const [cameraReady, setCameraReady] = useState(false);
  /** Bumped on every close so the next session mounts a fresh native camera view. */
  const [cameraSession, setCameraSession] = useState(0);
  const [cameraLayout, setCameraLayout] = useState({ w: 0, h: 0 });
  const [live, setLive] = useState<LiveQuad | null>(null);

  const [pages, setPages] = useState<ScannedPage[]>([]);
  const [editingBatchId, setEditingBatchId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editTab, setEditTab] = useState<'filters' | 'adjust'>('filters');
  const [docName, setDocName] = useState(defaultDocName);

  const [capturing, setCapturing] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [flashEffect, setFlashEffect] = useState(false);
  const [webViewReady, setWebViewReady] = useState(false);

  const cmdIdRef = useRef(1);
  const pendingCmdsRef = useRef<
    Map<number, { resolve: (val: any) => void; reject: (err: Error) => void }>
  >(new Map());
  const webViewReadyRef = useRef(false);

  // live detection bookkeeping
  const busyRef = useRef(false);
  const liveFrameRef = useRef<Promise<unknown> | null>(null);
  const smoothedRef = useRef<Point[] | null>(null);
  const liveAspectRef = useRef(0.5625);
  const stableRef = useRef(0);
  const missRef = useRef(0);
  const awaitingChangeRef = useRef(false);
  const lastCapturedQuadRef = useRef<Point[] | null>(null);

  const preset = QUALITY_PRESETS[settings.quality];

  // ------------------------------------------------------------------ lifecycle

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    loadScanSettings().then((s) => {
      if (!alive) return;
      setSettings(s);
      setMode(s.defaultMode);
      setDocName(defaultDocName());
    });
    return () => {
      alive = false;
    };
  }, [visible]);

  useEffect(() => {
    if (visible && permission && !permission.granted && permission.canAskAgain) {
      requestPermission();
    }
  }, [visible, permission, requestPermission]);

  /** Switches screens. The camera unmounts off the camera screen, so its "ready" flag resets too. */
  const showView = (next: ScreenView) => {
    if (next !== 'camera') setCameraReady(false);
    setView(next);
  };

  const updateSettings = useCallback((next: ScanSettings) => {
    setSettings(next);
    saveScanSettings(next);
  }, []);

  const resetLive = () => {
    smoothedRef.current = null;
    stableRef.current = 0;
    missRef.current = 0;
    setLive(null);
  };

  const resetAndClose = useCallback(() => {
    setView('camera');
    setPages([]);
    setDraft(null);
    setEditingBatchId(null);
    setCapturing(false);
    setProcessing(false);
    setBusyLabel(null);
    setSaving(false);
    setFlashEffect(false);
    setWebViewReady(false); // the engine WebView unmounts with the modal and reloads next time
    setCameraReady(false);
    setCameraLayout({ w: 0, h: 0 });
    setCameraSession((s) => s + 1);
    busyRef.current = false;
    awaitingChangeRef.current = false;
    lastCapturedQuadRef.current = null;
    smoothedRef.current = null;
    stableRef.current = 0;
    setLive(null);
    onCloseRef.current();
  }, []);

  // ------------------------------------------------------------------ canvas engine bridge

  const sendCanvasCommand = useCallback((payload: Record<string, any>, timeoutMs = 12000): Promise<any> => {
    return new Promise((resolve, reject) => {
      if (!webViewRef.current || !webViewReadyRef.current) {
        reject(new Error('Image engine is still starting. Please try again.'));
        return;
      }
      const id = cmdIdRef.current++;
      const timer = setTimeout(() => {
        pendingCmdsRef.current.delete(id);
        reject(new Error('Image processing timed out'));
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
      webViewRef.current.injectJavaScript(
        `window.handleScannerCommand(${JSON.stringify({ ...payload, id })}); true;`
      );
    });
  }, []);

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
      if (msg.type === 'error') pending.reject(new Error(msg.message || 'Image engine error'));
      else pending.resolve(msg);
    } catch {
      // ignore malformed messages
    }
  }, []);

  const detectCorners = async (base64: string, refine: boolean, timeoutMs = 8000) => {
    try {
      const det = await sendCanvasCommand({ type: 'detect', base64, refine }, timeoutMs);
      if (det?.detected && Array.isArray(det.corners) && det.corners.length === 4) {
        return { corners: det.corners as Point[], confidence: Number(det.confidence) || 0 };
      }
    } catch {
      // treated as "not found"
    }
    return null;
  };

  /** Straightens + filters a page from its raw photo. */
  const renderPage = async (
    rawUri: string,
    corners: Point[],
    filter: ScanFilter,
    rotation: number,
    adjust: ScanAdjustments
  ) => {
    const base64 = await readBase64(rawUri);
    const res = await sendCanvasCommand(
      {
        type: 'warp',
        base64,
        corners,
        filter,
        rotation,
        adjust,
        maxOutDim: preset.pageDim,
        jpegQuality: preset.jpeg,
      },
      25000
    );
    const uri = await writeBase64Jpeg(res.base64, `page_${filter}`);
    return { uri, outAspect: res.width && res.height ? res.width / res.height : 0.72 };
  };

  // ------------------------------------------------------------------ live edge detection

  const liveEnabled =
    visible &&
    view === 'camera' &&
    canResizeNatively &&
    webViewReady &&
    cameraReady &&
    Boolean(permission?.granted) &&
    !busyLabel;

  const handleCaptureRef = useRef<(trigger: 'manual' | 'auto') => void>(() => {});
  const autoCaptureRef = useRef(settings.autoCapture);

  const onLiveDetection = (result: { corners: Point[]; confidence: number } | null, aspect: number) => {
    liveAspectRef.current = aspect;
    if (!result) {
      missRef.current += 1;
      stableRef.current = 0;
      if (missRef.current >= 2) {
        smoothedRef.current = null;
        awaitingChangeRef.current = false; // page left the frame: ready for the next one
        setLive(null);
      }
      return;
    }
    missRef.current = 0;
    const prev = smoothedRef.current;
    const delta = maxCornerDelta(prev, result.corners);
    // Adaptive smoothing: damp sub-pixel jitter while the page is still, follow real movement at once.
    const follow = Math.min(1, Math.max(0.35, delta / 0.04));
    const smoothed = prev && delta < 0.12 ? blendQuads(prev, result.corners, follow) : result.corners;
    smoothedRef.current = smoothed;
    stableRef.current = delta < STABLE_DELTA ? stableRef.current + 1 : 0;

    if (
      awaitingChangeRef.current &&
      maxCornerDelta(lastCapturedQuadRef.current, result.corners) > 0.1
    ) {
      awaitingChangeRef.current = false;
    }

    setLive({ corners: smoothed, aspect, stable: stableRef.current, awaiting: awaitingChangeRef.current });

    if (
      autoCaptureRef.current &&
      !awaitingChangeRef.current &&
      !busyRef.current &&
      stableRef.current >= STABLE_FRAMES &&
      result.confidence >= AUTO_CAPTURE_CONFIDENCE
    ) {
      stableRef.current = 0;
      handleCaptureRef.current('auto');
    }
  };
  const onLiveDetectionRef = useRef(onLiveDetection);

  useEffect(() => {
    if (!liveEnabled) return;
    let cancelled = false;
    (async () => {
      while (!cancelled) {
        const cam = cameraRef.current;
        if (!cam || busyRef.current) {
          await sleep(150);
          continue;
        }
        try {
          const framePromise = captureFrame(cam, LIVE_FRAME_DIM, 0.6, false);
          liveFrameRef.current = framePromise;
          const frame = await framePromise;
          liveFrameRef.current = null;
          if (cancelled || busyRef.current) continue;
          // refine: re-fit each side on the full frame for pixel-accurate live corners
          const det = await detectCorners(frame.base64, true, 2500);
          if (cancelled) break;
          onLiveDetectionRef.current(det, frame.width / frame.height);
        } catch {
          liveFrameRef.current = null;
          await sleep(400);
        }
        await sleep(40);
      }
    })();
    return () => {
      cancelled = true;
      smoothedRef.current = null;
      stableRef.current = 0;
      missRef.current = 0;
      setLive(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveEnabled]);

  // ------------------------------------------------------------------ capture & import

  const triggerShutterFlash = () => {
    setFlashEffect(true);
    setTimeout(() => setFlashEffect(false), 120);
  };

  const addBatchPage = async (rawUri: string, rawAspect: number, corners: Point[], detected: boolean) => {
    const filter = settings.defaultFilter;
    let uri = rawUri;
    let outAspect = rawAspect;
    try {
      const r = await renderPage(rawUri, corners, filter, 0, DEFAULT_ADJUSTMENTS);
      uri = r.uri;
      outAspect = r.outAspect;
    } catch {
      // keep the raw photo if processing fails
    }
    setPages((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.round(Math.random() * 1e6)}`,
        uri,
        rawUri,
        rawAspect,
        corners,
        autoCorners: detected ? corners : FULL_CORNERS,
        filter,
        rotation: 0,
        adjust: DEFAULT_ADJUSTMENTS,
        outAspect,
      },
    ]);
  };

  /** Straightens + enhances a draft page and opens the result screen. */
  const processDraft = async (base: Draft) => {
    const base64 = await readBase64(base.rawUri);
    const orig = await sendCanvasCommand(
      {
        type: 'warp',
        base64,
        corners: base.corners,
        filter: 'original',
        rotation: base.rotation,
        maxOutDim: preset.pageDim,
        jpegQuality: 0.95,
      },
      25000
    );
    const warpedOriginalBase64 = orig.base64 as string;
    let display = warpedOriginalBase64;
    if (base.filter !== 'original' || hasAdjustments(base.adjust)) {
      const f = await sendCanvasCommand(
        {
          type: 'filter',
          base64: warpedOriginalBase64,
          filter: base.filter,
          rotation: 0,
          adjust: base.adjust,
          jpegQuality: preset.jpeg,
        },
        15000
      );
      display = f.base64;
    }
    const filteredUri = await writeBase64Jpeg(display, `scan_${base.filter}`);
    setDraft({ ...base, warpedOriginalBase64, filteredUri, outAspect: orig.width / orig.height });
    showView('filter_edit');
  };

  /**
   * Single scan: the page is cropped and enhanced right away and the finished result is shown.
   * Only when that fails (or no usable outline was found) does the manual crop screen open.
   */
  const openCapturedPage = async (rawUri: string, aspect: number, corners: Point[], detected: boolean) => {
    const base: Draft = {
      rawUri,
      aspect,
      corners,
      autoCorners: detected ? corners : FULL_CORNERS,
      filter: settings.defaultFilter,
      rotation: 0,
      adjust: DEFAULT_ADJUSTMENTS,
    };
    setEditingBatchId(null);
    setEditTab('filters');
    if (detected && isValidQuad(corners, aspect)) {
      setBusyLabel('Processing document...');
      try {
        await processDraft(base);
        return;
      } catch {
        // fall through to manual cropping
      } finally {
        setBusyLabel(null);
      }
    }
    setDraft(base);
    showView('crop_edit');
  };

  const handleCapture = async (trigger: 'manual' | 'auto') => {
    const cam = cameraRef.current;
    if (!cam || busyRef.current || saving) return;
    busyRef.current = true;
    setCapturing(true);
    const liveCorners = smoothedRef.current;
    try {
      // let an in-flight preview frame finish so the two captures don't collide
      if (liveFrameRef.current) await liveFrameRef.current.catch(() => undefined);
      triggerShutterFlash();
      const shot = await captureFrame(cam, preset.captureDim, 0.92, true);
      const aspect = shot.width && shot.height ? shot.width / shot.height : 0.75;

      const found = await detectCorners(shot.base64, true);
      const corners = found?.corners ?? liveCorners ?? FULL_CORNERS;
      const detected = Boolean(found || liveCorners);

      awaitingChangeRef.current = true;
      lastCapturedQuadRef.current = corners;
      stableRef.current = 0;

      if (mode === 'single') {
        await openCapturedPage(shot.uri, aspect, corners, detected);
      } else {
        await addBatchPage(shot.uri, aspect, corners, detected);
      }
    } catch (err: any) {
      if (trigger === 'manual') {
        Alert.alert('Capture failed', err?.message || 'Could not capture photo.');
      }
    } finally {
      busyRef.current = false;
      setCapturing(false);
    }
  };

  // Keep the latest props and handlers reachable from long-lived async loops and gesture callbacks.
  useLayoutEffect(() => {
    onCloseRef.current = onClose;
    onScannedRef.current = onScanned;
    webViewReadyRef.current = webViewReady;
    autoCaptureRef.current = settings.autoCapture;
    onLiveDetectionRef.current = onLiveDetection;
    handleCaptureRef.current = handleCapture;
  });

  const handleImportGallery = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: mode === 'batch',
      allowsEditing: false,
      quality: 1,
      base64: !canResizeNatively,
    });
    if (result.canceled || !result.assets?.length) return;

    busyRef.current = true;
    try {
      if (mode === 'single') {
        setBusyLabel('Finding page edges...');
        const asset = result.assets[0];
        const img = await prepareFromUri(asset.uri, asset.width, asset.height, preset.captureDim, 0.92, asset.base64);
        const found = await detectCorners(img.base64, true);
        await openCapturedPage(
          img.uri,
          img.width && img.height ? img.width / img.height : 0.75,
          found?.corners ?? FULL_CORNERS,
          Boolean(found)
        );
      } else {
        for (let i = 0; i < result.assets.length; i++) {
          setBusyLabel(`Processing page ${i + 1} of ${result.assets.length}...`);
          const a = result.assets[i];
          const img = await prepareFromUri(a.uri, a.width, a.height, preset.captureDim, 0.92, a.base64);
          const found = await detectCorners(img.base64, true);
          await addBatchPage(img.uri, img.width / img.height || 0.75, found?.corners ?? FULL_CORNERS, Boolean(found));
        }
      }
    } catch (err: any) {
      Alert.alert('Import failed', err?.message || 'Could not import the selected image.');
    } finally {
      busyRef.current = false;
      setBusyLabel(null);
    }
  };

  // ------------------------------------------------------------------ saving

  const savePagesAsPdf = async (uris: string[], firstPageAspect?: number) => {
    if (uris.length === 0) return;
    setSaving(true);
    try {
      const name = toPdfFileName(docName);
      const pdfUri = await buildPdfFromJpegUris(uris, name, {
        pageSize: settings.pageSize,
        firstPageAspect,
      });
      const saved = await saveLocalFile({
        uri: pdfUri,
        name,
        mimeType: 'application/pdf',
        previewUri: uris[0],
        previewUris: uris,
      });
      resetAndClose();
      onScannedRef.current(saved);
    } catch (err: any) {
      Alert.alert('Save failed', err?.message || 'Could not create the PDF from the scanned pages.');
    } finally {
      setSaving(false);
    }
  };

  // ------------------------------------------------------------------ crop & enhance

  const handleProceedToFilter = async () => {
    if (!draft || processing) return;
    if (!isValidQuad(draft.corners, draft.aspect)) {
      Alert.alert('Check the corners', 'The page outline crosses itself. Drag the corners onto the page corners.');
      return;
    }
    setProcessing(true);
    try {
      await processDraft(draft);
    } catch (err: any) {
      Alert.alert('Crop failed', err?.message || 'Could not straighten the page.');
    } finally {
      setProcessing(false);
    }
  };

  /** Re-renders the straightened page with a filter / adjustment combination. */
  const applyLook = async (filter: ScanFilter, adjust: ScanAdjustments) => {
    if (!draft?.warpedOriginalBase64) return;
    setProcessing(true);
    try {
      let out = draft.warpedOriginalBase64;
      if (filter !== 'original' || hasAdjustments(adjust)) {
        const res = await sendCanvasCommand(
          { type: 'filter', base64: draft.warpedOriginalBase64, filter, rotation: 0, adjust, jpegQuality: preset.jpeg },
          15000
        );
        out = res.base64;
      }
      const uri = await writeBase64Jpeg(out, `scan_${filter}`);
      setDraft((prev) => (prev ? { ...prev, filter, adjust, filteredUri: uri } : prev));
    } catch {
      // keep the current look
    } finally {
      setProcessing(false);
    }
  };

  const handleSelectFilter = (next: ScanFilter) => {
    if (!draft || processing || draft.filter === next) return;
    applyLook(next, draft.adjust);
  };

  const handleAdjustLive = (key: keyof ScanAdjustments, value: number) => {
    setDraft((prev) => (prev ? { ...prev, adjust: { ...prev.adjust, [key]: value } } : prev));
  };

  const handleAdjustDone = (key: keyof ScanAdjustments, value: number) => {
    if (!draft) return;
    applyLook(draft.filter, { ...draft.adjust, [key]: value });
  };

  const handleRotateInFilter = async () => {
    if (!draft?.warpedOriginalBase64 || processing) return;
    setProcessing(true);
    try {
      const rot = await sendCanvasCommand(
        { type: 'filter', base64: draft.warpedOriginalBase64, filter: 'original', rotation: 90, jpegQuality: 0.95 },
        15000
      );
      const newOrig = rot.base64 as string;
      let display = newOrig;
      if (draft.filter !== 'original' || hasAdjustments(draft.adjust)) {
        const f = await sendCanvasCommand(
          { type: 'filter', base64: newOrig, filter: draft.filter, rotation: 0, adjust: draft.adjust, jpegQuality: preset.jpeg },
          15000
        );
        display = f.base64;
      }
      const uri = await writeBase64Jpeg(display, 'scan_rot');
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              rotation: (prev.rotation + 90) % 360,
              warpedOriginalBase64: newOrig,
              filteredUri: uri,
              outAspect: rot.width / rot.height,
            }
          : prev
      );
    } catch {
      // ignore
    } finally {
      setProcessing(false);
    }
  };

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
                adjust: draft.adjust,
                outAspect: draft.outAspect ?? p.outAspect,
              }
            : p
        )
      );
      setEditingBatchId(null);
      setDraft(null);
      setView('batch_review');
      return;
    }
    await savePagesAsPdf([finalUri], draft.outAspect);
  };

  const leaveCrop = () => {
    if (editingBatchId) {
      setEditingBatchId(null);
      setDraft(null);
      setView('batch_review');
    } else {
      setDraft(null);
      resetLive();
      setView('camera');
    }
  };

  const fullFrameSelected = draft ? maxCornerDelta(draft.corners, FULL_CORNERS) < 0.02 : false;

  const handleToggleAllOrAuto = () => {
    setDraft((prev) => {
      if (!prev) return prev;
      return { ...prev, corners: fullFrameSelected ? prev.autoCorners : FULL_CORNERS };
    });
  };

  // ------------------------------------------------------------------ batch page management

  const openBatchPageEditor = (page: ScannedPage) => {
    setEditingBatchId(page.id);
    setEditTab('filters');
    setDraft({
      rawUri: page.rawUri,
      aspect: page.rawAspect,
      corners: page.corners,
      autoCorners: page.autoCorners,
      filter: page.filter,
      rotation: page.rotation,
      adjust: page.adjust,
    });
    setView('crop_edit');
  };

  const removePage = (id: string) => {
    setPages((prev) => {
      const next = prev.filter((p) => p.id !== id);
      if (next.length === 0) {
        resetLive();
        setView('camera');
      }
      return next;
    });
  };

  const movePage = (id: string, dir: -1 | 1) => {
    setPages((prev) => {
      const i = prev.findIndex((p) => p.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= prev.length) return prev;
      const next = prev.slice();
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  };

  const duplicatePage = (id: string) => {
    setPages((prev) => {
      const i = prev.findIndex((p) => p.id === id);
      if (i < 0) return prev;
      const copy = { ...prev[i], id: `${Date.now()}-${Math.round(Math.random() * 1e6)}` };
      const next = prev.slice();
      next.splice(i + 1, 0, copy);
      return next;
    });
  };

  const applyFilterToAll = async (filter: ScanFilter) => {
    if (busyRef.current || pages.length === 0) return;
    busyRef.current = true;
    const snapshot = pages;
    try {
      for (let i = 0; i < snapshot.length; i++) {
        setBusyLabel(`Applying ${FILTER_OPTIONS.find((f) => f.key === filter)?.label ?? filter} ${i + 1}/${snapshot.length}...`);
        const p = snapshot[i];
        const r = await renderPage(p.rawUri, p.corners, filter, p.rotation, p.adjust);
        setPages((prev) => prev.map((q) => (q.id === p.id ? { ...q, uri: r.uri, outAspect: r.outAspect, filter } : q)));
      }
    } catch (err: any) {
      Alert.alert('Filter failed', err?.message || 'Could not apply the filter to every page.');
    } finally {
      busyRef.current = false;
      setBusyLabel(null);
    }
  };

  // ------------------------------------------------------------------ render helpers

  const onCameraLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setCameraLayout({ w: width, h: height });
  };

  const latestBatchPage = pages.length > 0 ? pages[pages.length - 1] : null;
  const sharedFilter = pages.length > 0 && pages.every((p) => p.filter === pages[0].filter) ? pages[0].filter : null;

  let hint = 'Place the page inside the frame';
  let hintActive = false;
  if (canResizeNatively) {
    if (!live) hint = 'Looking for the document...';
    else if (settings.autoCapture && live.awaiting) hint = mode === 'batch' ? 'Captured. Next page...' : 'Captured';
    else if (settings.autoCapture) {
      hint = 'Hold steady...';
      hintActive = true;
    } else {
      hint = 'Document found. Tap the shutter';
      hintActive = true;
    }
  }
  if (mode === 'batch' && pages.length > 0) hint = `${pages.length} ${pages.length === 1 ? 'page' : 'pages'} · ${hint}`;

  const livePoints =
    live && cameraLayout.w > 0
      ? photoToPreview(live.corners, live.aspect, cameraLayout.w, cameraLayout.h, 'cover')
      : null;
  const stableProgress = live && settings.autoCapture ? Math.min(1, live.stable / STABLE_FRAMES) : 0;

  const nameField = (
    <View style={styles.nameRow}>
      <Ionicons name="document-text-outline" size={16} color="#9CA3AF" />
      <TextInput
        value={docName}
        onChangeText={setDocName}
        placeholder="File name"
        placeholderTextColor="#6B7280"
        style={styles.nameInput}
        maxLength={80}
        autoCorrect={false}
        selectTextOnFocus
        accessibilityLabel="PDF file name"
      />
      <Text style={styles.nameExt}>.pdf</Text>
    </View>
  );

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={resetAndClose}>
      <StatusBar barStyle="light-content" />
      <SafeAreaView style={styles.root}>
        {/* Hidden image engine */}
        <View style={styles.hiddenEngine} pointerEvents="none">
          <WebView
            ref={webViewRef}
            originWhitelist={['*']}
            source={{ html: PAGE_DETECTOR_HTML }}
            javaScriptEnabled
            onMessage={handleWebViewMessage}
          />
        </View>

        {/* ===================== 1. CAMERA ===================== */}
        {view === 'camera' && (
          <View style={styles.cameraContainer}>
            {!permission ? (
              <View style={styles.centerBox}>
                <ActivityIndicator size="large" color={colors.primary} />
              </View>
            ) : !permission.granted ? (
              <View style={styles.centerBox}>
                <Ionicons name="camera-outline" size={52} color="#9CA3AF" />
                <Text style={styles.permTitle}>Camera permission needed</Text>
                <Text style={styles.permDesc}>Allow camera access to scan documents.</Text>
                <TouchableOpacity style={styles.permBtn} onPress={requestPermission}>
                  <Text style={styles.permBtnText}>Allow camera</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.permCancel} onPress={handleImportGallery}>
                  <Text style={styles.permCancelText}>Import from gallery instead</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.permCancel} onPress={resetAndClose}>
                  <Text style={styles.permCancelText}>Close</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.absFill} onLayout={onCameraLayout}>
                {/*
                  No `ratio` prop: with one, Android letterboxes the preview (FIT_CENTER) and it shows up
                  shrunk. Without it the preview fills the screen and preview + photo share one aspect,
                  so the live outline maps with plain "cover" scaling. The key gives every scanner
                  session a fresh native camera view instead of reusing a stale one.
                */}
                <CameraView
                  key={`camera-${cameraSession}`}
                  ref={cameraRef}
                  style={styles.absFill}
                  facing="back"
                  animateShutter={false}
                  onCameraReady={() => setCameraReady(true)}
                />

                {/* page outline from live detection, or a framing guide */}
                {livePoints ? (
                  <View style={styles.absFill} pointerEvents="none">
                    <QuadLines points={livePoints} color={colors.primary} strokeWidth={3 + stableProgress * 2} />
                    {livePoints.map((p, i) => (
                      <View key={i} style={[styles.liveCorner, { left: p.x - 7, top: p.y - 7 }]} />
                    ))}
                  </View>
                ) : (
                  <View style={styles.overlayLayer} pointerEvents="none">
                    <View style={styles.frameBox}>
                      <View style={[styles.corner, styles.cornerTL]} />
                      <View style={[styles.corner, styles.cornerTR]} />
                      <View style={[styles.corner, styles.cornerBL]} />
                      <View style={[styles.corner, styles.cornerBR]} />
                    </View>
                  </View>
                )}

                {flashEffect && <View style={styles.shutterFlash} pointerEvents="none" />}

                {/* Top bar */}
                <View style={styles.topBar}>
                  <TouchableOpacity
                    style={styles.topIconBtn}
                    onPress={resetAndClose}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel="Close scanner"
                  >
                    <Ionicons name="close" size={24} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>

                <View style={styles.hintWrap} pointerEvents="none">
                  <View style={[styles.topHintPill, hintActive && styles.topHintPillActive]}>
                    <Ionicons name="scan-outline" size={14} color="#FFFFFF" />
                    <Text style={styles.topHintText}>{hint}</Text>
                  </View>
                  {stableProgress > 0 && (
                    <View style={styles.stableTrack}>
                      <View style={[styles.stableFill, { width: `${stableProgress * 100}%` }]} />
                    </View>
                  )}
                </View>

                {/* Bottom deck */}
                <View style={styles.bottomDeck}>
                  <View style={styles.deckTopRow}>
                    <View style={styles.modeTabsRow}>
                      {(['single', 'batch'] as ScanMode[]).map((m) => (
                        <TouchableOpacity
                          key={m}
                          style={[styles.modeTab, mode === m && styles.modeTabActive]}
                          onPress={() => setMode(m)}
                          accessibilityRole="tab"
                          accessibilityState={{ selected: mode === m }}
                        >
                          <Text style={[styles.modeTabText, mode === m && styles.modeTabTextActive]}>
                            {m === 'single' ? 'Single' : 'Batch'}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                    {canResizeNatively && (
                      <TouchableOpacity
                        style={[styles.autoCapturePill, settings.autoCapture && styles.autoCapturePillOn]}
                        onPress={() => updateSettings({ ...settings, autoCapture: !settings.autoCapture })}
                        accessibilityRole="switch"
                        accessibilityState={{ checked: settings.autoCapture }}
                        accessibilityLabel="Auto-capture"
                      >
                        <Ionicons name="timer-outline" size={14} color="#FFFFFF" />
                        <Text style={styles.autoCaptureText}>Auto {settings.autoCapture ? 'on' : 'off'}</Text>
                      </TouchableOpacity>
                    )}
                  </View>

                  <View style={styles.shutterRow}>
                    <View style={styles.sideSlot}>
                      {mode === 'batch' && latestBatchPage ? (
                        <TouchableOpacity style={styles.batchThumbBtn} onPress={() => showView('batch_review')}>
                          <Image source={{ uri: latestBatchPage.uri }} style={styles.batchThumbImg} />
                          <View style={styles.batchCountBadge}>
                            <Text style={styles.batchCountText}>{pages.length}</Text>
                          </View>
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity style={styles.galleryBtn} onPress={handleImportGallery}>
                          <Ionicons name="images-outline" size={22} color="#FFFFFF" />
                          <Text style={styles.sideBtnLabel}>Import</Text>
                        </TouchableOpacity>
                      )}
                    </View>

                    <TouchableOpacity
                      style={[styles.shutterOuter, hintActive && { borderColor: colors.primary }]}
                      onPress={() => handleCapture('manual')}
                      disabled={capturing || saving}
                      accessibilityRole="button"
                      accessibilityLabel="Capture page"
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
                        <TouchableOpacity style={styles.doneBtn} onPress={() => showView('batch_review')} disabled={saving}>
                          <Ionicons name="checkmark" size={20} color="#FFFFFF" />
                          <Text style={styles.doneBtnText}>Next</Text>
                        </TouchableOpacity>
                      ) : mode === 'batch' ? (
                        <TouchableOpacity style={styles.galleryBtn} onPress={handleImportGallery}>
                          <Ionicons name="images-outline" size={22} color="#FFFFFF" />
                          <Text style={styles.sideBtnLabel}>Import</Text>
                        </TouchableOpacity>
                      ) : (
                        <View style={styles.sidePlaceholder} />
                      )}
                    </View>
                  </View>
                </View>
              </View>
            )}
          </View>
        )}

        {/* ===================== 2. CROP ===================== */}
        {view === 'crop_edit' && draft && (
          <View style={styles.reviewRoot}>
            <View style={styles.reviewHeader}>
              <TouchableOpacity style={styles.topIconBtn} onPress={leaveCrop} accessibilityLabel="Back">
                <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
              </TouchableOpacity>
              <View style={styles.reviewHeaderCenter}>
                <Text style={styles.reviewTitle}>Adjust borders</Text>
                <Text style={styles.reviewSub}>Drag corners or edges · a magnifier helps you align</Text>
              </View>
              <TouchableOpacity style={styles.topIconBtn} onPress={resetAndClose} accessibilityLabel="Close scanner">
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            <View style={styles.cropArea}>
              <CropEditor
                imageUri={draft.rawUri}
                aspect={draft.aspect}
                corners={draft.corners}
                onChange={(c) => setDraft((prev) => (prev ? { ...prev, corners: c } : prev))}
              />
              {draft.rotation !== 0 && (
                <View style={styles.rotationBadge} pointerEvents="none">
                  <Ionicons name="refresh" size={12} color="#FFFFFF" />
                  <Text style={styles.rotationBadgeText}>Rotated {draft.rotation}°</Text>
                </View>
              )}
            </View>

            <View style={styles.camToolbar}>
              <TouchableOpacity style={styles.toolItem} onPress={leaveCrop}>
                <Ionicons name={editingBatchId ? 'arrow-undo-outline' : 'camera-reverse-outline'} size={20} color="#E5E7EB" />
                <Text style={styles.toolLabel}>{editingBatchId ? 'Back' : 'Retake'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.toolItem}
                onPress={() => setDraft((p) => (p ? { ...p, rotation: (p.rotation + 270) % 360 } : p))}
              >
                <Ionicons name="return-up-back" size={20} color="#E5E7EB" />
                <Text style={styles.toolLabel}>Left</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.toolItem}
                onPress={() => setDraft((p) => (p ? { ...p, rotation: (p.rotation + 90) % 360 } : p))}
              >
                <Ionicons name="return-up-forward" size={20} color="#E5E7EB" />
                <Text style={styles.toolLabel}>Right</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.toolItem} onPress={handleToggleAllOrAuto}>
                <Ionicons name={fullFrameSelected ? 'scan-outline' : 'expand-outline'} size={20} color="#E5E7EB" />
                <Text style={styles.toolLabel}>{fullFrameSelected ? 'Detect' : 'Full'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.nextArrowBtn, !isValidQuad(draft.corners, draft.aspect) && { opacity: 0.45 }]}
                onPress={handleProceedToFilter}
                disabled={processing}
                accessibilityLabel="Continue to enhance"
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

        {/* ===================== 3. ENHANCE ===================== */}
        {view === 'filter_edit' && draft && (
          <View style={styles.reviewRoot}>
            <View style={styles.reviewHeader}>
              <TouchableOpacity style={styles.topIconBtn} onPress={() => setView('crop_edit')} accessibilityLabel="Back to crop">
                <Ionicons name="crop-outline" size={20} color="#FFFFFF" />
              </TouchableOpacity>
              <View style={styles.reviewHeaderCenter}>
                <Text style={styles.reviewTitle}>Enhance</Text>
                <Text style={styles.reviewSub}>Pick a filter or fine-tune the page</Text>
              </View>
              <TouchableOpacity
                style={styles.topIconBtn}
                onPress={handleRotateInFilter}
                disabled={processing}
                accessibilityLabel="Rotate page"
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

            <View style={styles.filterDeck}>
              <View style={styles.editTabs}>
                {(['filters', 'adjust'] as const).map((t) => (
                  <TouchableOpacity
                    key={t}
                    style={[styles.editTab, editTab === t && styles.editTabActive]}
                    onPress={() => setEditTab(t)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: editTab === t }}
                  >
                    <Text style={[styles.editTabText, editTab === t && styles.editTabTextActive]}>
                      {t === 'filters' ? 'Filters' : 'Adjust'}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              {editTab === 'filters' ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterStrip}>
                  {FILTER_OPTIONS.map((f) => {
                    const active = draft.filter === f.key;
                    return (
                      <TouchableOpacity
                        key={f.key}
                        style={[styles.filterChip, active && styles.filterChipActive]}
                        onPress={() => handleSelectFilter(f.key)}
                        disabled={processing}
                      >
                        <Ionicons name={f.icon} size={18} color={active ? '#FFFFFF' : '#9CA3AF'} />
                        <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>{f.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              ) : (
                <View style={styles.adjustPanel}>
                  <AdjustSlider
                    label="Brightness"
                    value={draft.adjust.brightness}
                    min={-100}
                    max={100}
                    disabled={processing}
                    onChange={(v) => handleAdjustLive('brightness', v)}
                    onComplete={(v) => handleAdjustDone('brightness', v)}
                  />
                  <AdjustSlider
                    label="Contrast"
                    value={draft.adjust.contrast}
                    min={-100}
                    max={100}
                    disabled={processing}
                    onChange={(v) => handleAdjustLive('contrast', v)}
                    onComplete={(v) => handleAdjustDone('contrast', v)}
                  />
                  <AdjustSlider
                    label="Sharpness"
                    value={draft.adjust.sharpness}
                    min={0}
                    max={100}
                    disabled={processing}
                    onChange={(v) => handleAdjustLive('sharpness', v)}
                    onComplete={(v) => handleAdjustDone('sharpness', v)}
                  />
                  {hasAdjustments(draft.adjust) && (
                    <TouchableOpacity
                      style={styles.resetAdjustBtn}
                      onPress={() => applyLook(draft.filter, DEFAULT_ADJUSTMENTS)}
                      disabled={processing}
                    >
                      <Ionicons name="refresh" size={14} color="#D1D5DB" />
                      <Text style={styles.resetAdjustText}>Reset adjustments</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}

              {!editingBatchId && nameField}

              <View style={styles.filterActionsRow}>
                <TouchableOpacity style={styles.retakeBtn} onPress={() => setView('crop_edit')} disabled={saving || processing}>
                  <Ionicons name="crop" size={17} color="#FFFFFF" />
                  <Text style={styles.retakeBtnText}>Re-crop</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.savePdfBtn} onPress={handleConfirmFilteredPage} disabled={saving || processing}>
                  {saving ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <Ionicons name="checkmark-circle" size={18} color="#FFFFFF" />
                      <Text style={styles.savePdfBtnText}>{editingBatchId ? 'Update page' : 'Save PDF'}</Text>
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
                onPress={() => {
                  resetLive();
                  setView('camera');
                }}
                accessibilityLabel="Back to camera"
              >
                <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
              </TouchableOpacity>
              <View style={styles.reviewHeaderCenter}>
                <Text style={styles.reviewTitle}>
                  {pages.length} {pages.length === 1 ? 'page' : 'pages'}
                </Text>
                <Text style={styles.reviewSub}>Tap a page to crop or enhance it</Text>
              </View>
              <TouchableOpacity style={styles.topIconBtn} onPress={resetAndClose} accessibilityLabel="Close scanner">
                <Ionicons name="close" size={22} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            <FlatList
              data={pages}
              keyExtractor={(item) => item.id}
              numColumns={2}
              contentContainerStyle={styles.batchGrid}
              columnWrapperStyle={styles.batchGridRow}
              ListHeaderComponent={
                <View style={styles.batchHeaderBlock}>
                  <Text style={styles.batchSectionLabel}>Filter for all pages</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterStripTight}>
                    {FILTER_OPTIONS.map((f) => {
                      const active = sharedFilter === f.key;
                      return (
                        <TouchableOpacity
                          key={f.key}
                          style={[styles.filterChip, active && styles.filterChipActive]}
                          onPress={() => applyFilterToAll(f.key)}
                          disabled={Boolean(busyLabel)}
                        >
                          <Ionicons name={f.icon} size={16} color={active ? '#FFFFFF' : '#9CA3AF'} />
                          <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>{f.label}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                </View>
              }
              renderItem={({ item, index }) => (
                <View style={styles.gridCell}>
                  <TouchableOpacity
                    style={styles.gridCard}
                    onPress={() => openBatchPageEditor(item)}
                    activeOpacity={0.85}
                    accessibilityLabel={`Edit page ${index + 1}`}
                  >
                    <Image source={{ uri: item.uri }} style={styles.gridImg} resizeMode="contain" />
                    <View style={styles.gridPageBadge}>
                      <Text style={styles.gridPageBadgeText}>{index + 1}</Text>
                    </View>
                    <TouchableOpacity
                      style={styles.gridRemoveBtn}
                      onPress={() => removePage(item.id)}
                      hitSlop={6}
                      accessibilityLabel={`Delete page ${index + 1}`}
                    >
                      <Ionicons name="trash-outline" size={15} color="#FFFFFF" />
                    </TouchableOpacity>
                  </TouchableOpacity>
                  <View style={styles.gridActions}>
                    <TouchableOpacity
                      style={[styles.gridActionBtn, index === 0 && styles.gridActionDisabled]}
                      onPress={() => movePage(item.id, -1)}
                      disabled={index === 0}
                      accessibilityLabel={`Move page ${index + 1} earlier`}
                    >
                      <Ionicons name="chevron-back" size={16} color="#FFFFFF" />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.gridActionBtn}
                      onPress={() => duplicatePage(item.id)}
                      accessibilityLabel={`Duplicate page ${index + 1}`}
                    >
                      <Ionicons name="copy-outline" size={15} color="#FFFFFF" />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.gridActionBtn}
                      onPress={() => openBatchPageEditor(item)}
                      accessibilityLabel={`Crop page ${index + 1}`}
                    >
                      <Ionicons name="crop" size={15} color="#FFFFFF" />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.gridActionBtn, index === pages.length - 1 && styles.gridActionDisabled]}
                      onPress={() => movePage(item.id, 1)}
                      disabled={index === pages.length - 1}
                      accessibilityLabel={`Move page ${index + 1} later`}
                    >
                      <Ionicons name="chevron-forward" size={16} color="#FFFFFF" />
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            />

            <View style={styles.reviewFooterWrap}>
              {nameField}
              <View style={styles.reviewFooter}>
                <TouchableOpacity
                  style={styles.retakeBtn}
                  onPress={() => {
                    resetLive();
                    setView('camera');
                  }}
                  disabled={saving}
                >
                  <Ionicons name="camera-outline" size={18} color="#FFFFFF" />
                  <Text style={styles.retakeBtnText}>Add more</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.savePdfBtn, pages.length === 0 && { opacity: 0.5 }]}
                  onPress={() => savePagesAsPdf(pages.map((p) => p.uri), pages[0]?.outAspect)}
                  disabled={saving || pages.length === 0 || Boolean(busyLabel)}
                >
                  {saving ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <Ionicons name="document-text-outline" size={18} color="#FFFFFF" />
                      <Text style={styles.savePdfBtnText}>Save PDF ({pages.length})</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )}

        {(busyLabel || saving) && (
          <View style={styles.savingOverlay}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.savingText}>{busyLabel ?? 'Creating PDF...'}</Text>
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
  overlayLayer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    paddingBottom: 170,
    paddingTop: 96,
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
    borderColor: '#FFFFFF',
  },
  cornerTL: { top: -2, left: -2, borderTopWidth: 4, borderLeftWidth: 4, borderTopLeftRadius: 6 },
  cornerTR: { top: -2, right: -2, borderTopWidth: 4, borderRightWidth: 4, borderTopRightRadius: 6 },
  cornerBL: { bottom: -2, left: -2, borderBottomWidth: 4, borderLeftWidth: 4, borderBottomLeftRadius: 6 },
  cornerBR: { bottom: -2, right: -2, borderBottomWidth: 4, borderRightWidth: 4, borderBottomRightRadius: 6 },
  liveCorner: {
    position: 'absolute',
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: colors.primary,
    borderWidth: 2,
    borderColor: '#FFFFFF',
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
  hintWrap: {
    position: 'absolute',
    top: 62,
    left: 0,
    right: 0,
    alignItems: 'center',
    gap: 6,
  },
  topHintPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: radii.full,
    backgroundColor: 'rgba(0,0,0,0.58)',
  },
  topHintPillActive: {
    backgroundColor: colors.primary,
  },
  topHintText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  stableTrack: {
    width: 120,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.25)',
    overflow: 'hidden',
  },
  stableFill: {
    height: 4,
    backgroundColor: '#FFFFFF',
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
  deckTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginBottom: 16,
  },
  modeTabsRow: {
    flexDirection: 'row',
    backgroundColor: 'rgba(255,255,255,0.12)',
    borderRadius: radii.full,
    padding: 3,
    gap: 4,
  },
  modeTab: {
    paddingHorizontal: 20,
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
  autoCapturePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: radii.full,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  autoCapturePillOn: {
    backgroundColor: colors.primary,
  },
  autoCaptureText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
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
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 8,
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
    textAlign: 'center',
  },
  cropArea: {
    flex: 1,
    padding: 22,
  },
  rotationBadge: {
    position: 'absolute',
    bottom: 8,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.full,
    backgroundColor: 'rgba(0,0,0,0.65)',
  },
  rotationBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  reviewImageWrap: {
    flex: 1,
    padding: 18,
    justifyContent: 'center',
    alignItems: 'center',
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
    paddingTop: 10,
    paddingBottom: 22,
  },
  editTabs: {
    flexDirection: 'row',
    alignSelf: 'center',
    backgroundColor: '#1F2937',
    borderRadius: radii.full,
    padding: 3,
    marginBottom: 10,
  },
  editTab: {
    paddingHorizontal: 22,
    paddingVertical: 6,
    borderRadius: radii.full,
  },
  editTabActive: {
    backgroundColor: '#374151',
  },
  editTabText: {
    color: '#9CA3AF',
    fontSize: 12,
    fontWeight: '700',
  },
  editTabTextActive: {
    color: '#FFFFFF',
  },
  filterStrip: {
    paddingHorizontal: 14,
    gap: 10,
    paddingBottom: 12,
  },
  filterStripTight: {
    gap: 8,
    paddingBottom: 4,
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
  adjustPanel: {
    paddingBottom: 6,
  },
  resetAdjustBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'center',
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  resetAdjustText: {
    color: '#D1D5DB',
    fontSize: 12,
    fontWeight: '600',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginBottom: 10,
    paddingHorizontal: 12,
    borderRadius: radii.md,
    backgroundColor: '#1F2937',
  },
  nameInput: {
    flex: 1,
    color: '#FFFFFF',
    fontSize: 14,
    paddingVertical: 10,
  },
  nameExt: {
    color: '#6B7280',
    fontSize: 13,
    fontWeight: '600',
  },
  filterActionsRow: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 16,
  },
  reviewFooterWrap: {
    paddingTop: 12,
    backgroundColor: '#0B1220',
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
  },
  reviewFooter: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 24,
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
    gap: 14,
  },
  batchGridRow: {
    gap: 12,
  },
  batchHeaderBlock: {
    gap: 8,
    marginBottom: 4,
  },
  batchSectionLabel: {
    color: '#9CA3AF',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  gridCell: {
    flex: 1,
    maxWidth: '48.5%', // an odd last page keeps its column width instead of stretching
    gap: 6,
  },
  gridCard: {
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
    minWidth: 24,
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.72)',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  gridPageBadgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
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
  gridActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 4,
  },
  gridActionBtn: {
    flex: 1,
    height: 32,
    borderRadius: radii.sm,
    backgroundColor: '#1F2937',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridActionDisabled: {
    opacity: 0.35,
  },
});
