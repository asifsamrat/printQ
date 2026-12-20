import * as FileSystem from 'expo-file-system/legacy';

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

// Character code -> 6-bit value (-1 for invalid), so decoding is O(1) per character.
const BASE64_LOOKUP = (() => {
  const table = new Int16Array(128).fill(-1);
  for (let i = 0; i < BASE64_ALPHABET.length; i++) {
    table[BASE64_ALPHABET.charCodeAt(i)] = i;
  }
  return table;
})();

export function decodeBase64(value: string): Uint8Array {
  const input = value.replace(/\s/g, '').replace(/=+$/, '');
  const bytes = new Uint8Array(Math.floor((input.length * 3) / 4));
  let buffer = 0;
  let bitCount = 0;
  let offset = 0;

  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    const digit = code < 128 ? BASE64_LOOKUP[code] : -1;
    if (digit < 0) throw new Error('Invalid base64 data.');
    buffer = ((buffer << 6) | digit) & 0xffffff;
    bitCount += 6;
    if (bitCount >= 8) {
      bitCount -= 8;
      bytes[offset++] = (buffer >> bitCount) & 0xff;
    }
  }

  return offset === bytes.length ? bytes : bytes.slice(0, offset);
}

export function encodeBase64(bytes: Uint8Array): string {
  const parts: string[] = [];

  for (let i = 0; i < bytes.length; i += 3) {
    const first = bytes[i];
    const second = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const third = i + 2 < bytes.length ? bytes[i + 2] : 0;
    parts.push(
      BASE64_ALPHABET[first >> 2] +
        BASE64_ALPHABET[((first & 0x03) << 4) | (second >> 4)] +
        (i + 1 < bytes.length ? BASE64_ALPHABET[((second & 0x0f) << 2) | (third >> 6)] : '=') +
        (i + 2 < bytes.length ? BASE64_ALPHABET[third & 0x3f] : '=')
    );
  }

  return parts.join('');
}

/**
 * A file's bytes as base64. Local files are read natively (fast, no JS Blob copy); other URIs
 * (content://, http) go through fetch + FileReader, with the native reader as a fallback.
 */
export async function readUriAsBase64(uri: string): Promise<string> {
  if (uri.startsWith('file://')) {
    try {
      const local = await FileSystem.readAsStringAsync(uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      if (local) return local;
    } catch {
      // Fall back to fetch below.
    }
  }

  let fetched = '';
  try {
    const response = await fetch(uri);
    const blob = await response.blob();
    fetched = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = reader.result;
        if (typeof result !== 'string') {
          reject(new Error('Could not read file data.'));
          return;
        }
        resolve(result.split(',')[1] || '');
      };
      reader.onerror = () => reject(new Error('Could not read file data.'));
      reader.readAsDataURL(blob);
    });
  } catch {
    fetched = '';
  }

  if (fetched) return fetched;

  try {
    const nativeResult = await FileSystem.readAsStringAsync(uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    if (nativeResult) return nativeResult;
  } catch {
    // Fall through to the error below.
  }

  throw new Error('Could not read file data.');
}
