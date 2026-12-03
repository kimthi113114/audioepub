import type { ReaderSettings } from '../types';

export type ThemeName = ReaderSettings['theme'];

export interface Palette {
  /** App / page background */
  page: string;
  /** Cards, bars, sheets */
  surface: string;
  /** Subtle fills (chips, placeholders, selected rows) */
  surfaceAlt: string;
  border: string;
  text: string;
  /** Long-form reading text (slightly softer than UI text) */
  reading: string;
  muted: string;
  primary: string;
  primarySoft: string;
  /** Text / icons placed on a `primary` background */
  onPrimary: string;
  /** Highlight of the sentence being spoken */
  highlight: string;
  highlightText?: string;
  /** Translucent bar background for overlays */
  bar: string;
  shadow: string;
}

export const PALETTES: Record<ThemeName, Palette> = {
  // Clean cool white, near-black ink, deep teal accent
  light: {
    page: '#f3f5f4',
    surface: '#ffffff',
    surfaceAlt: '#eaeeec',
    border: '#dde3e0',
    text: '#16201d',
    reading: '#1e2725',
    muted: '#5f6d69',
    primary: '#0f766e',
    primarySoft: 'rgba(15, 118, 110, 0.10)',
    onPrimary: '#ffffff',
    highlight: 'rgba(250, 204, 21, 0.42)',
    bar: 'rgba(255, 255, 255, 0.9)',
    shadow: '0 8px 28px rgba(22, 32, 29, 0.10)',
  },
  // Aged paper, dark-brown ink, burnt-orange accent
  sepia: {
    page: '#efe4cb',
    surface: '#f8efda',
    surfaceAlt: '#e7d9b9',
    border: '#d6c59d',
    text: '#382b1e',
    reading: '#433322',
    muted: '#7a674c',
    primary: '#a3471a',
    primarySoft: 'rgba(163, 71, 26, 0.12)',
    onPrimary: '#fff8ea',
    highlight: 'rgba(214, 138, 48, 0.36)',
    bar: 'rgba(248, 239, 218, 0.9)',
    shadow: '0 8px 28px rgba(86, 58, 22, 0.16)',
  },
  // Neutral charcoal (no blue cast), warm reading text, amber accent
  dark: {
    page: '#121213',
    surface: '#1b1b1e',
    surfaceAlt: '#26262a',
    border: '#35353b',
    text: '#ededee',
    reading: '#d9d5cc',
    muted: '#9c9ba4',
    primary: '#e8b46a',
    primarySoft: 'rgba(232, 180, 106, 0.14)',
    onPrimary: '#1b1b1e',
    highlight: 'rgba(232, 180, 106, 0.28)',
    highlightText: '#fff6e5',
    bar: 'rgba(27, 27, 30, 0.9)',
    shadow: '0 8px 28px rgba(0, 0, 0, 0.55)',
  },
};

export const getPalette = (theme: ThemeName): Palette => PALETTES[theme] ?? PALETTES.light;
