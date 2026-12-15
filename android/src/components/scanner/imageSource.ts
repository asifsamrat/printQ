import * as FileSystem from 'expo-file-system/legacy';
import type { CameraView } from 'expo-camera';

type ManipulatorModule = typeof import('expo-image-manipulator');

// expo-image-manipulator is a native module: an older development build without it must still scan,
// just without live detection, so it is loaded defensively.
let manipulator: ManipulatorModule | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  manipulator = require('expo-image-manipulator') as ManipulatorModule;
} catch {
  manipulator = null;
}

/** True when frames can be downscaled natively, which live edge detection needs to be fast. */
export const canResizeNatively = Boolean(manipulator);

export interface PreparedImage {
  uri: string;
  base64: string;
  width: number;
  height: number;
}

async function renderScaled(
  source: Parameters<ManipulatorModule['ImageManipulator']['manipulate']>[0],
  width: number,
  height: number,
  maxDim: number,
  compress: number
): Promise<PreparedImage> {
  const m = manipulator!;
  const ctx = m.ImageManipulator.manipulate(source);
  try {
    const scale = width > 0 && height > 0 ? Math.min(1, maxDim / Math.max(width, height)) : 1;
    if (scale < 1) {
      ctx.resize(width >= height ? { width: Math.round(width * scale) } : { height: Math.round(height * scale) });
    }
    const ref = await ctx.renderAsync();
    try {
      const out = await ref.saveAsync({ base64: true, compress, format: m.SaveFormat.JPEG });
      return { uri: out.uri, base64: out.base64 ?? '', width: out.width, height: out.height };
    } finally {
      ref.release();
    }
  } finally {
    ctx.release();
  }
}

/**
 * Takes a photo and returns it as an upright JPEG no larger than maxDim on its longest side.
 * Live-preview frames pass a small maxDim and shutterSound=false.
 */
export async function captureFrame(
  camera: CameraView,
  maxDim: number,
  compress: number,
  shutterSound: boolean
): Promise<PreparedImage> {
  if (manipulator) {
    const pic = await camera.takePictureAsync({ pictureRef: true, shutterSound });
    try {
      return await renderScaled(pic, pic.width, pic.height, maxDim, compress);
    } finally {
      pic.release();
    }
  }
  const photo = await camera.takePictureAsync({ quality: compress, base64: true, shutterSound });
  const base64 =
    photo.base64 ||
    (await FileSystem.readAsStringAsync(photo.uri, { encoding: FileSystem.EncodingType.Base64 }));
  return { uri: photo.uri, base64, width: photo.width, height: photo.height };
}

/** Loads a gallery image (optionally downscaled) as base64 JPEG. */
export async function prepareFromUri(
  uri: string,
  width: number,
  height: number,
  maxDim: number,
  compress: number,
  fallbackBase64?: string | null
): Promise<PreparedImage> {
  if (manipulator) {
    return renderScaled(uri, width, height, maxDim, compress);
  }
  const base64 =
    fallbackBase64 ||
    (await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 }));
  return { uri, base64, width, height };
}

export async function readBase64(uri: string): Promise<string> {
  return FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
}

export async function writeBase64Jpeg(base64: string, prefix: string): Promise<string> {
  const dir = `${FileSystem.cacheDirectory}scan_pages/`;
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  const uri = `${dir}${prefix}_${Date.now()}_${Math.round(Math.random() * 1e6)}.jpg`;
  await FileSystem.writeAsStringAsync(uri, base64, { encoding: FileSystem.EncodingType.Base64 });
  return uri;
}
