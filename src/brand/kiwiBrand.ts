/**
 * KiwiVocab Brand Configuration & Master SVG Geometry
 * Based on Kiwi Brand Kit (Hướng 4: Clean Ink Colored Ears — Holland Lop)
 */

export const KIWI_HEAD_VIEWBOX = '0 0 128 128';
export const KIWI_FULL_VIEWBOX = '0 0 160 160';

/** Head-only master paths (128x128) */
export const HEAD_LEFT_EAR =
  'M 38 39 C 26 44, 17 59, 13.5 77 C 11.5 87, 14.5 95, 21.5 95 C 27.5 95, 32 88, 34.5 76 C 36 68, 37.5 54, 38 39 Z';
export const HEAD_RIGHT_EAR =
  'M 90 39 C 102 44, 111 59, 114.5 77 C 116.5 87, 113.5 95, 106.5 95 C 100.5 95, 96 88, 93.5 76 C 92 68, 90.5 54, 90 39 Z';
export const HEAD_OUTLINE =
  'M 64 25 C 83 25, 94.5 36.5, 96.5 52 C 98.5 63, 102 70.5, 99.5 79.5 C 96 90, 82 95, 64 95 C 46 95, 32 90, 28.5 79.5 C 26 70.5, 29.5 63, 31.5 52 C 33.5 36.5, 45 25, 64 25 Z';

/** Clip overlays for Head (128x128) */
export const HEAD_LEFT_EAR_TIP =
  'M 6 77 Q 22 71, 40 77 L 40 102 L 6 102 Z';
export const HEAD_RIGHT_EAR_TIP =
  'M 88 77 Q 106 71, 122 77 L 122 102 L 88 102 Z';
export const HEAD_CHIN_SHADE =
  'M 24 80 C 36 90.5, 50 92, 64 92 C 78 92, 92 90.5, 104 80 L 104 99 L 24 99 Z';

export type KiwiCoreExpression = 'default' | 'happy' | 'thinking' | 'calm';

export interface KiwiColorway {
  earTop: string;
  earTip: string;
  accent: string;
  primary: string;
  shade: string;
  soft: string;
}

export interface KiwiBrandConfig {
  appName: string;
  colorway: {
    light: KiwiColorway;
    dark: KiwiColorway;
  };
  defaultExpression: KiwiCoreExpression;
  stickerHalo?: boolean;
  accessories?: {
    forehead?: 'glasses';
    handheld?: 'flashcard';
    ambient?: 'sparkle' | 'dots';
  };
}

export const KIWI_VOCAB_BRAND: KiwiBrandConfig = {
  appName: 'KiwiVocab',
  colorway: {
    light: {
      earTop: '#DDD6FE',
      earTip: '#6D28D9',
      accent: '#A78BFA',
      primary: '#7C3AED',
      shade: '#EDE9FE',
      soft: '#F5F3FF',
    },
    dark: {
      earTop: '#C4B5FD',
      earTip: '#7C3AED',
      accent: '#C4B5FD',
      primary: '#8B5CF6',
      shade: '#CBD5E1',
      soft: '#2E1065',
    },
  },
  defaultExpression: 'default',
  stickerHalo: true,
  accessories: {
    forehead: 'glasses',
    handheld: 'flashcard',
    ambient: 'sparkle',
  },
};
