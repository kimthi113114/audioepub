import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { ReaderSettings, TTSEngineType, TTSEngineMode, VieNeuMode } from '../types';

interface SettingsStore extends ReaderSettings {
  readingMode: 'continuous' | 'paginated';
  vieneuMode: VieNeuMode;
  setVieneuMode: (mode: VieNeuMode) => void;
  korvaVoice: string; // KorvaTTS (on device) voice id, e.g. 'khanh_vy'
  korvaSteps: number; // denoising steps 3..32: fewer = faster, lower quality
  setKorvaVoice: (voice: string) => void;
  setKorvaSteps: (steps: number) => void;
  engineMode: TTSEngineMode;
  ttsEngine: TTSEngineType;
  neuralSpeakerId: number;
  neuralModelDownloaded: boolean;
  setTheme: (theme: ReaderSettings['theme']) => void;
  setFontSize: (fontSize: number) => void;
  setReadingWidth: (readingWidth: number) => void;
  setPaddingX: (paddingX: number) => void;
  setPaddingTop: (paddingTop: number) => void;
  setPaddingBottom: (paddingBottom: number) => void;
  setLineHeight: (lineHeight: number) => void;
  setFontFamily: (fontFamily: string) => void;
  setTextAlign: (textAlign: 'left' | 'justify') => void;
  setSpeechRate: (speechRate: number) => void;
  setSentenceGapMs: (gap: ReaderSettings['sentenceGapMs']) => void;
  setSpeechPitch: (speechPitch: number) => void;
  setVolume: (volume: number) => void;
  setSelectedVoiceURI: (voiceURI: string) => void;
  setAutoScroll: (autoScroll: boolean) => void;
  setHighlightSentence: (highlight: boolean) => void;
  setReadingMode: (mode: 'continuous' | 'paginated') => void;
  setEngineMode: (mode: TTSEngineMode) => void;
  setTtsEngine: (engine: TTSEngineType) => void;
  setNeuralSpeakerId: (speakerId: number) => void;
  setNeuralModelDownloaded: (ready: boolean) => void;
  resetSettings: () => void;
}

const DEFAULT_READING_WIDTH = 780; // the text column width before the setting existed
const clampReadingWidth = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(1600, Math.max(480, value))
    : DEFAULT_READING_WIDTH;

export const PADDING_LIMITS = {
  paddingX: { min: 8, max: 64, def: 24 },
  paddingTop: { min: 0, max: 80, def: 24 },
  paddingBottom: { min: 16, max: 160, def: 64 },
} as const;
const clampPadding = (key: keyof typeof PADDING_LIMITS, value: unknown): number => {
  const { min, max, def } = PADDING_LIMITS[key];
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : def;
};

export const KORVA_STEPS_LIMITS = { min: 3, max: 32, def: 8 } as const;
const clampKorvaSteps = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(KORVA_STEPS_LIMITS.max, Math.max(KORVA_STEPS_LIMITS.min, Math.round(value)))
    : KORVA_STEPS_LIMITS.def;
export const DEFAULT_KORVA_VOICE = 'khanh_vy';

const defaultSettings: ReaderSettings & {
  readingMode: 'continuous' | 'paginated';
  vieneuMode: VieNeuMode;
  korvaVoice: string;
  korvaSteps: number;
  engineMode: TTSEngineMode;
  ttsEngine: TTSEngineType;
  neuralSpeakerId: number;
  neuralModelDownloaded: boolean;
} = {
  theme: 'light',
  fontSize: 18,
  readingWidth: DEFAULT_READING_WIDTH,
  paddingX: PADDING_LIMITS.paddingX.def,
  paddingTop: PADDING_LIMITS.paddingTop.def,
  paddingBottom: PADDING_LIMITS.paddingBottom.def,
  lineHeight: 1.8,
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  textAlign: 'justify',
  speechRate: 1.0,
  sentenceGapMs: 0,
  speechPitch: 1.0,
  volume: 1.0,
  selectedVoiceURI: 'vi-VN-HoaiMyNeural',
  autoScroll: true,
  highlightSentence: true,
  readingMode: 'continuous',
  vieneuMode: 'v3nano',
  korvaVoice: DEFAULT_KORVA_VOICE,
  korvaSteps: KORVA_STEPS_LIMITS.def,
  engineMode: 'edge',
  ttsEngine: 'edge',
  neuralSpeakerId: 0,
  neuralModelDownloaded: false,
};

export const useSettingsStore = create<SettingsStore>()(
  persist(
    (set) => ({
      ...defaultSettings,
      setTheme: (theme) => set({ theme }),
      setFontSize: (fontSize) => set({ fontSize }),
      setReadingWidth: (readingWidth) => set({ readingWidth: clampReadingWidth(readingWidth) }),
      setPaddingX: (v) => set({ paddingX: clampPadding('paddingX', v) }),
      setPaddingTop: (v) => set({ paddingTop: clampPadding('paddingTop', v) }),
      setPaddingBottom: (v) => set({ paddingBottom: clampPadding('paddingBottom', v) }),
      setLineHeight: (lineHeight) => set({ lineHeight }),
      setFontFamily: (fontFamily) => set({ fontFamily }),
      setTextAlign: (textAlign) => set({ textAlign }),
      setSpeechRate: (speechRate) => set({ speechRate }),
      setSentenceGapMs: (gap) => set({ sentenceGapMs: [0, 100, 200, 300].includes(gap) ? gap : 0 }),
      setSpeechPitch: (speechPitch) => set({ speechPitch }),
      setVolume: (volume) => set({ volume }),
      setSelectedVoiceURI: (selectedVoiceURI) => {
        if (selectedVoiceURI.startsWith('vieneu:')) {
          set({ selectedVoiceURI, engineMode: 'vieneu', ttsEngine: 'vieneu' });
        } else if (selectedVoiceURI.startsWith('korva:')) {
          set({ selectedVoiceURI, korvaVoice: selectedVoiceURI.slice('korva:'.length), engineMode: 'korva', ttsEngine: 'korva' });
        } else if (
          selectedVoiceURI === 'vi-VN-HoaiMyNeural' ||
          selectedVoiceURI === 'vi-VN-NamMinhNeural' ||
          selectedVoiceURI.endsWith('Neural') ||
          selectedVoiceURI.startsWith('vi-') ||
          selectedVoiceURI.startsWith('en-US') ||
          selectedVoiceURI.startsWith('zh-CN') ||
          selectedVoiceURI.startsWith('ja-JP')
        ) {
          set({ selectedVoiceURI, engineMode: 'edge', ttsEngine: 'edge' });
        } else if (selectedVoiceURI.startsWith('piper:')) {
          set({ selectedVoiceURI, engineMode: 'neural', ttsEngine: 'neural' });
        } else {
          set({ selectedVoiceURI, engineMode: 'system', ttsEngine: 'system' });
        }
      },
      setAutoScroll: (autoScroll) => set({ autoScroll }),
      setHighlightSentence: (highlightSentence) => set({ highlightSentence }),
      setReadingMode: (readingMode) => set({ readingMode }),
      setVieneuMode: (vieneuMode) => set({ vieneuMode }),
      setKorvaVoice: (korvaVoice) => set({ korvaVoice }),
      setKorvaSteps: (steps) => set({ korvaSteps: clampKorvaSteps(steps) }),
      setEngineMode: (engineMode) => {
        set({
          engineMode,
          ttsEngine: engineMode as TTSEngineType,
        });
      },
      setTtsEngine: (ttsEngine) => {
        const engineMode =
          ttsEngine === 'webspeech'
            ? 'system'
            : ttsEngine === 'neural_piper'
            ? 'neural'
            : (ttsEngine as any);
        set({ ttsEngine, engineMode });
      },
      setNeuralSpeakerId: (neuralSpeakerId) => set({ neuralSpeakerId }),
      setNeuralModelDownloaded: (neuralModelDownloaded) => set({ neuralModelDownloaded }),
      resetSettings: () => set(defaultSettings),
    }),
    {
      name: 'audioepub-settings-v2',
      merge: (persisted, current) => {
        const merged = { ...current, ...(persisted as Partial<SettingsStore> | undefined) };
        merged.readingWidth = clampReadingWidth(merged.readingWidth);
        merged.paddingX = clampPadding('paddingX', merged.paddingX);
        merged.paddingTop = clampPadding('paddingTop', merged.paddingTop);
        merged.paddingBottom = clampPadding('paddingBottom', merged.paddingBottom);
        merged.korvaSteps = clampKorvaSteps(merged.korvaSteps);
        if (typeof merged.korvaVoice !== 'string' || !merged.korvaVoice) merged.korvaVoice = DEFAULT_KORVA_VOICE;
        // Kokoro voices were removed: anyone who had one selected goes back to the default Edge voice
        const legacy = merged as { engineMode: string; ttsEngine: string };
        if (
          merged.selectedVoiceURI?.startsWith('kokoro:') ||
          legacy.engineMode === 'kokoro' ||
          legacy.ttsEngine === 'kokoro'
        ) {
          merged.selectedVoiceURI = 'vi-VN-HoaiMyNeural';
          merged.engineMode = 'edge';
          merged.ttsEngine = 'edge';
        }
        try {
          localStorage.removeItem('kokoro_model_downloaded');
        } catch {
          /* ignore */
        }
        return merged;
      },
    }
  )
);

