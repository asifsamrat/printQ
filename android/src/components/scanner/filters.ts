import { Ionicons } from '@expo/vector-icons';
import type { ScanFilter } from '../../utils/scanSettings';

export const FILTER_OPTIONS: { key: ScanFilter; label: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { key: 'original', label: 'Original', icon: 'image-outline' },
  { key: 'magic', label: 'Magic Color', icon: 'sparkles' },
  { key: 'lighten', label: 'Lighten', icon: 'sunny-outline' },
  { key: 'bw', label: 'B&W', icon: 'contrast-outline' },
  { key: 'gray', label: 'Gray', icon: 'color-filter-outline' },
];
