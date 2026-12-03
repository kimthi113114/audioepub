import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import ePub, { type Book as EpubBook, type Rendition } from 'epubjs';
import { Button, Drawer, Typography, Space, Input, message } from 'antd';
import {
  UnorderedListOutlined,
  LeftOutlined,
  RightOutlined,
  BookOutlined,
  AimOutlined,
  CustomerServiceOutlined,
} from '@ant-design/icons';
import type { Book, Chapter } from '../types';
import { useSettingsStore } from '../store/useSettingsStore';
import { splitTextIntoSentences } from '../utils/epubHelper';
import { db, type BookWithResume } from '../db';
import { PALETTES, getPalette } from '../theme/palettes';

const { Text } = Typography;

export interface ChapterControls {
  nextChapter: () => boolean;
  getFirstVisibleSentence?: () => number;
  prevChapter: () => void;
  currentChapterIndex: number;
  totalChapters: number;
  getNextChapterSentences?: (count?: number) => Promise<string[]>;
}

interface ReaderViewProps {
  book: Book;
  currentSentenceIndex: number;
  onSentencesReady: (sentences: string[], keepIndex?: number) => void;
  onChapterChanged?: (title: string, index: number, total: number) => void;
  onChapterNavigation?: () => void;
  onChapterNavigationFailed?: () => void;
  /** Tap on text: sentence index, or null when tapping blank area */
  onSentenceTap?: (index: number | null) => void;
  onSentenceLongPress?: (index: number) => void;
  /** Double tap on a sentence while listening: jump there */
  onSentenceDoubleTap?: (index: number) => void;
  onStartListen?: (startIndex: number) => void;
  chromeVisible: boolean;
  playerActive: boolean;
  registerChapterControls?: (controls: ChapterControls) => void;
}

const ReaderViewImpl: React.FC<ReaderViewProps> = ({
  book,
  currentSentenceIndex,
  onSentencesReady,
  onChapterChanged,
  onChapterNavigation,
  onChapterNavigationFailed,
  onSentenceTap,
  onSentenceLongPress,
  onSentenceDoubleTap,
  onStartListen,
  chromeVisible,
  playerActive,
  registerChapterControls,
}) => {
  const { theme, fontSize, readingWidth, paddingX, paddingTop, paddingBottom, lineHeight, fontFamily, textAlign, readingMode, autoScroll, highlightSentence } =
    useSettingsStore();

  const viewerRef = useRef<HTMLDivElement>(null);
  const epubBookRef = useRef<EpubBook | null>(null);
  const renditionRef = useRef<Rendition | null>(null);

  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [currentChapterIndex, setCurrentChapterIndex] = useState<number>(0);
  const [currentChapterTitle, setCurrentChapterTitle] = useState<string>('Đang mở sách...');
  const [isTocOpen, setIsTocOpen] = useState<boolean>(false);
  const [tocSearch, setTocSearch] = useState<string>('');

  // Latest callbacks, read from iframe listeners that are bound once per render of a chapter
  const tapRef = useRef(onSentenceTap);
  const longPressRef = useRef(onSentenceLongPress);
  const doubleTapRef = useRef(onSentenceDoubleTap);
  const playerActiveRef = useRef(playerActive);
  const lastTapRef = useRef<{ t: number; timer: number } | null>(null);

  // While listening a single tap toggles the UI after a short wait; a second tap jumps to that sentence.
  const dispatchTap = useCallback((idx: number | null) => {
    if (!playerActiveRef.current || idx === null) {
      tapRef.current?.(idx);
      return;
    }
    const prev = lastTapRef.current;
    if (prev && Date.now() - prev.t < 320) {
      window.clearTimeout(prev.timer);
      lastTapRef.current = null;
      doubleTapRef.current?.(idx);
      return;
    }
    const timer = window.setTimeout(() => {
      lastTapRef.current = null;
      tapRef.current?.(idx);
    }, 320);
    lastTapRef.current = { t: Date.now(), timer };
  }, []);
  const readingModeRef = useRef(readingMode);
  // Events inside an iframe do not bubble to this wrapper. Handle its exposed
  // margins separately, without placing an overlay in the native scroll path.
  const surfaceTouchRef = useRef<{ x: number; y: number; at: number; moved: boolean } | null>(null);
  const surfaceTouchEndedAtRef = useRef(0);
  // On touch devices the chapter iframe ignores pointer events (see index.css): WebKit never runs listeners
  // that the parent registers on a sandboxed (no allow-scripts) epub.js iframe, so taps are resolved here
  // and the sentence under the finger is found with sentenceAtPoint.
  const surfacePressRef = useRef<{ timer?: number; long: boolean }>({ long: false });
  const clearSurfacePress = () => {
    window.clearTimeout(surfacePressRef.current.timer);
    surfacePressRef.current.timer = undefined;
  };
  const tapScrollSurface = (target: EventTarget | null, clientX?: number, clientY?: number) => {
    if (readingModeRef.current !== 'continuous') return;
    const element = target as HTMLElement | null;
    if (element?.closest('a, button, input, select, textarea, [role="button"]')) return;
    const frameDoc = viewerRef.current?.querySelector('iframe')?.contentDocument;
    if (window.getSelection()?.toString() || frameDoc?.getSelection()?.toString()) return;
    dispatchTap(clientX === undefined || clientY === undefined ? null : sentenceAtPointRef.current(clientX, clientY));
  };
  const sentenceIdxRef = useRef(currentSentenceIndex);
  const keepSentenceRef = useRef<number | null>(null);
  // Sentence that was on screen right before a re-layout; the page holding it is restored afterwards
  const pageAnchorRef = useRef<number | null>(null);
  const scrollToCurrentRef = useRef<(force: boolean, index?: number, animate?: boolean) => void>(() => {});
  // Resume point: current chapter href + sentence index, written to IndexedDB (debounced)
  const currentHrefRef = useRef<string | null>(null);
  const resumeScrollRef = useRef<number | null>(null);
  const pendingResumeRef = useRef<{ href: string; sentence: number } | null>(null);
  const saveTimerRef = useRef<number | undefined>(undefined);

  const flushResume = useCallback(() => {
    window.clearTimeout(saveTimerRef.current);
    const pending = pendingResumeRef.current;
    pendingResumeRef.current = null;
    if (!pending || !book.id) return;
    db.books
      .update(book.id, { resumeHref: pending.href, resumeSentence: pending.sentence, lastReadAt: new Date() })
      .catch(() => {});
  }, [book.id]);

  const saveResume = useCallback(
    (sentence: number) => {
      const href = currentHrefRef.current;
      if (!href || !book.id) return;
      pendingResumeRef.current = { href, sentence };
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(flushResume, 400);
    },
    [book.id, flushResume]
  );
  const [renderTick, setRenderTick] = useState<number>(0);
  useEffect(() => {
    tapRef.current = onSentenceTap;
    longPressRef.current = onSentenceLongPress;
    doubleTapRef.current = onSentenceDoubleTap;
    playerActiveRef.current = playerActive;
    readingModeRef.current = readingMode;
    sentenceIdxRef.current = currentSentenceIndex;
  });

  const pal = getPalette(theme);
  const barBg = pal.bar;

  // References to rendered sentence elements for DOM highlighting
  const currentSentenceElementsRef = useRef<HTMLElement[]>([]);

  // Helper to remove accents for Vietnamese search
  const normalizeStr = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();

  // Filtered chapters for TOC search
  const filteredChapters = useMemo(() => {
    const all = chapters.map((c, idx) => ({ c, idx }));
    if (!tocSearch.trim()) return all;
    const q = normalizeStr(tocSearch.trim());
    return all.filter(({ c, idx }) => `${idx + 1}`.includes(q) || normalizeStr(c.label).includes(q));
  }, [chapters, tocSearch]);

  // Virtualized TOC: only rows in view are mounted (books can have thousands of chapters)
  const TOC_ROW_H = 44;
  const tocListRef = useRef<HTMLDivElement | null>(null);
  const [tocScrollTop, setTocScrollTop] = useState<number>(0);
  const [tocListH, setTocListH] = useState<number>(400);

  const scrollTocToCurrent = useCallback(() => {
    const el = tocListRef.current;
    if (!el) return;
    el.scrollTop = Math.max(0, currentChapterIndex * TOC_ROW_H - el.clientHeight / 2);
  }, [currentChapterIndex]);

  useEffect(() => {
    if (!isTocOpen) return;
    const t = window.setTimeout(() => {
      const el = tocListRef.current;
      if (el) setTocListH(el.clientHeight);
      scrollTocToCurrent();
    }, 350);
    return () => window.clearTimeout(t);
  }, [isTocOpen, scrollTocToCurrent]);

  // Headless extraction of all sentences in a chapter (zero DOM mount, works 100% when tab is hidden in background)
  const extractChapterSentencesHeadless = useCallback(async (chapterHref: string): Promise<string[]> => {
    try {
      if (!epubBookRef.current || !chapterHref) return [];
      const section = (epubBookRef.current as any).spine?.get(chapterHref);
      if (!section) return [];

      const doc = await section.load((epubBookRef.current as any).load.bind(epubBookRef.current));
      if (!doc) return [];

      const blocks = doc.querySelectorAll ? doc.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, blockquote') : [];
      const sentences: string[] = [];
      // Match DOM extraction block by block; headings without punctuation must not
      // merge into the next paragraph when Safari returns from the background.
      blocks.forEach((block: any) => {
        if (!block.querySelector?.('p, h1, h2, h3, h4, h5, h6, li, blockquote')) {
          sentences.push(...splitTextIntoSentences(block.textContent || ''));
        }
      });
      if (!sentences.length) {
        sentences.push(...splitTextIntoSentences(doc.body?.textContent || (doc as any).textContent || ''));
      }

      try {
        section.unload();
      } catch {}

      return sentences;
    } catch (err) {
      console.warn('[ReaderView] Could not extract chapter sentences headless:', err);
      return [];
    }
  }, []);

  // Pending DOM chapter to render when tab returns to visible (Background Transition Safe)
  const pendingDomHrefRef = useRef<string | null>(null);

  const navigationVersionRef = useRef(0);
  const navigationTargetRef = useRef<string | null>(null);
  const selectedChapterRef = useRef(0);

  // Every explicit chapter selection owns a fresh sentence/scroll position.
  const navigateToChapter = useCallback((index: number) => {
    const target = chapters[index];
    if (!target || !renditionRef.current) return false;
    onChapterNavigation?.();
    const version = ++navigationVersionRef.current;
    navigationTargetRef.current = target.href.split('#')[0];
    selectedChapterRef.current = index;
    setCurrentChapterIndex(index);
    currentSentenceElementsRef.current = [];
    keepSentenceRef.current = 0;
    pageAnchorRef.current = null;
    resumeScrollRef.current = null;
    sentenceIdxRef.current = 0;
    // Cancel the old chapter's debounced resume write before saving the new position.
    window.clearTimeout(saveTimerRef.current);
    pendingResumeRef.current = null;
    currentHrefRef.current = null;
    if (book.id) {
      db.books.update(book.id, {
        resumeHref: target.href, resumeSentence: 0, lastReadAt: new Date(),
      }).catch(() => {});
    }
    const label = target.label || `Chương ${index + 1}`;
    setCurrentChapterTitle(label);
    onChapterChanged?.(label, index, chapters.length);
    if (document.hidden) {
      pendingDomHrefRef.current = target.href;
      extractChapterSentencesHeadless(target.href).then((sents) => {
        if (version !== navigationVersionRef.current || pendingDomHrefRef.current !== target.href) return;
        if (!sents.length) {
          keepSentenceRef.current = null;
          currentHrefRef.current = target.href;
          onSentencesReady([], 0);
          return;
        }
        keepSentenceRef.current = null;
        currentHrefRef.current = target.href;
        onSentencesReady(sents, 0);
      });
    } else {
      pendingDomHrefRef.current = null;
      viewerRef.current?.scrollTo({ top: 0, behavior: 'instant' });
      renditionRef.current.display(target.href).catch(() => {
        if (version === navigationVersionRef.current) {
          onChapterNavigationFailed?.();
          message.error('Không thể mở chương. Vui lòng chọn lại chương.');
        }
      });
    }
    return true;
  }, [chapters, book.id, onChapterNavigation, onChapterNavigationFailed, onChapterChanged, extractChapterSentencesHeadless, onSentencesReady]);

  const handleNextChapter = useCallback(() => {
    return navigateToChapter(selectedChapterRef.current + 1);
  }, [navigateToChapter]);

  const handlePrevChapter = useCallback(() => {
    navigateToChapter(selectedChapterRef.current - 1);
  }, [navigateToChapter]);

  // Paginated mode: a transparent layer in the parent document owns taps / swipes / long-press.
  // (Touch events inside the epub iframe are unreliable on iOS Safari.)
  const gestureRef = useRef<{ x: number; y: number; t: number; idx: number | null; long: boolean; timer?: number } | null>(null);
  const lastGestureAtRef = useRef<number>(0);

  const sentenceAtPointRef = useRef<(x: number, y: number) => number | null>(() => null);
  const sentenceAtPoint = useCallback((clientX: number, clientY: number): number | null => {
    const frame = viewerRef.current?.querySelector('iframe');
    const doc = frame?.contentDocument;
    if (!frame || !doc) return null;
    const rect = frame.getBoundingClientRect();
    const el = doc.elementFromPoint(clientX - rect.left, clientY - rect.top) as HTMLElement | null;
    const hit = el?.closest?.('.tts-sentence') as HTMLElement | null;
    return hit ? Number(hit.dataset.ttsIdx) : null;
  }, []);
  sentenceAtPointRef.current = sentenceAtPoint;

  // Page-turn animation on the GPU: scrollLeft jumps instantly, then the (very wide) epub view is
  // translated back by the distance travelled and eased to 0 — both pages are already in that view,
  // so it reads as a slide. (CSS smooth scrolling runs on the main thread and stutters on phones.)
  const slideFrom = useCallback((deltaPx: number) => {
    const wrap = viewerRef.current?.querySelector('.epub-container') as HTMLElement | null;
    const view = wrap?.querySelector('.epub-view') as HTMLElement | null;
    if (!wrap || !view || !deltaPx) return;
    if (Math.abs(deltaPx) > wrap.clientWidth * 1.6) return; // chapter change: handled by the fade-in
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    view.style.willChange = 'transform';
    const anim = view.animate(
      [{ transform: `translate3d(${deltaPx}px, 0, 0)` }, { transform: 'translate3d(0, 0, 0)' }],
      { duration: 320, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
    anim.onfinish = anim.oncancel = () => {
      view.style.willChange = '';
    };
  }, []);

  const lastFlipRef = useRef<number>(0);
  const flipPage = useCallback(
    async (dir: 'next' | 'prev') => {
      const now = Date.now();
      if (now - lastFlipRef.current < 340) return;
      lastFlipRef.current = now;
      const wrap = viewerRef.current?.querySelector('.epub-container') as HTMLElement | null;
      const before = wrap?.scrollLeft ?? 0;
      await (dir === 'next' ? renditionRef.current?.next() : renditionRef.current?.prev());
      if (wrap) slideFrom(wrap.scrollLeft - before);
    },
    [slideFrom]
  );

  const applyTap = useCallback(
    (clientX: number, clientY: number) => {
      const wrap = viewerRef.current;
      if (!wrap) return;
      const ratio = (clientX - wrap.getBoundingClientRect().left) / (wrap.clientWidth || 1);
      if (ratio < 0.25) return void flipPage('prev');
      if (ratio > 0.75) return void flipPage('next');
      dispatchTap(sentenceAtPoint(clientX, clientY));
    },
    [sentenceAtPoint, dispatchTap, flipPage]
  );

  const onGestureStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    if (!t || e.touches.length !== 1) return;
    const idx = sentenceAtPoint(t.clientX, t.clientY);
    const g = { x: t.clientX, y: t.clientY, t: Date.now(), idx, long: false } as NonNullable<typeof gestureRef.current>;
    if (idx !== null) {
      g.timer = window.setTimeout(() => {
        g.long = true;
        longPressRef.current?.(idx);
      }, 550);
    }
    gestureRef.current = g;
  };

  const onGestureMove = (e: React.TouchEvent) => {
    const g = gestureRef.current;
    const t = e.touches[0];
    if (!g || !t) return;
    if (Math.abs(t.clientX - g.x) > 10 || Math.abs(t.clientY - g.y) > 10) window.clearTimeout(g.timer);
  };

  const onGestureEnd = (e: React.TouchEvent) => {
    const g = gestureRef.current;
    gestureRef.current = null;
    const t = e.changedTouches[0];
    if (!g || !t) return;
    window.clearTimeout(g.timer);
    lastGestureAtRef.current = Date.now();
    if (g.long) return;
    const dx = t.clientX - g.x;
    const dy = t.clientY - g.y;
    if (Math.abs(dx) >= 50 && Math.abs(dx) >= Math.abs(dy) * 1.5) {
      void flipPage(dx < 0 ? 'next' : 'prev');
    } else if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && Date.now() - g.t < 500) {
      applyTap(t.clientX, t.clientY);
    }
  };

  // First sentence whose top edge is on screen (used to start listening where the user is reading)
  const getFirstVisibleSentence = useCallback((): number => {
    const container = viewerRef.current;
    const iframe = container?.querySelector('iframe');
    if (!container || !iframe) return 0;
    const box = container.getBoundingClientRect();
    const frame = iframe.getBoundingClientRect();
    const elements = currentSentenceElementsRef.current;

    if (readingModeRef.current === 'paginated') {
      // The iframe spans every page side by side: the current page is the horizontal window of the wrapper.
      // First sentence with a line box that starts on this page (a sentence continuing from the previous
      // page counts, so reading starts at its beginning).
      for (let i = 0; i < elements.length; i++) {
        const rects = elements[i].getClientRects();
        for (let r = 0; r < rects.length; r++) {
          const left = rects[r].left + frame.left - box.left;
          if (left >= -2 && left < box.width - 8) return i;
        }
      }
      return 0;
    }

    for (let i = 0; i < elements.length; i++) {
      if (elements[i].getBoundingClientRect().top + frame.top >= box.top) return i;
    }
    return 0;
  }, []);

  // Headless extraction of the first N sentences of the next chapter for Lookahead zero-latency (Strict OOM Rule)
  const getNextChapterSentences = useCallback(async (count = 2): Promise<string[]> => {
    if (currentChapterIndex >= chapters.length - 1) return [];
    const nextIdx = currentChapterIndex + 1;
    const target = chapters[nextIdx];
    if (!target || !target.href) return [];
    const sents = await extractChapterSentencesHeadless(target.href);
    return sents.slice(0, count);
  }, [currentChapterIndex, chapters, extractChapterSentencesHeadless]);

  // Register chapter controls with parent (App.tsx)
  useEffect(() => {
    if (registerChapterControls) {
      registerChapterControls({
        nextChapter: handleNextChapter,
        prevChapter: handlePrevChapter,
        getFirstVisibleSentence,
        currentChapterIndex,
        totalChapters: chapters.length,
        getNextChapterSentences,
      });
    }
  }, [registerChapterControls, handleNextChapter, handlePrevChapter, getFirstVisibleSentence, currentChapterIndex, chapters.length, getNextChapterSentences]);

  // Tag individual sentences inside DOM for 1:1 TTS highlight & Click-to-speak
  const tagAndExtractSentences = useCallback((doc: Document): string[] => {
    currentSentenceElementsRef.current = [];
    const elements: HTMLElement[] = [];
    const allSentences: string[] = [];

    // Target content block elements
    const blocks = doc.querySelectorAll('p, h1, h2, h3, h4, h5, h6, li, blockquote');

    blocks.forEach((block) => {
      if (block.querySelector('p, h1, h2, h3, h4, h5, h6, li, blockquote')) return;

      const rawText = block.textContent || '';
      if (!rawText.trim()) return;

      const sentences = splitTextIntoSentences(rawText);
      if (sentences.length === 0) return;

      block.innerHTML = '';
      sentences.forEach((sentenceText) => {
        const span = doc.createElement('span');
        const sentenceIndex = allSentences.length;
        span.className = 'tts-sentence';
        span.dataset.ttsIdx = `${sentenceIndex}`;
        span.textContent = `${sentenceText} `;

        block.appendChild(span);
        elements.push(span);
        allSentences.push(sentenceText);
      });
    });

    currentSentenceElementsRef.current = elements;
    return allSentences;
  }, []);

  // 1. Initialize EPUB Book & Rendition (Strict Single Chapter Isolation)
  useEffect(() => {
    if (!viewerRef.current || !book.fileBlob) return;

    let isMounted = true;
    let epubBook: EpubBook | null = null;
    let rendition: Rendition | null = null;

    const initBook = async () => {
      try {
        const arrayBuffer = await book.fileBlob.arrayBuffer();
        epubBook = (ePub as any)(arrayBuffer);
        epubBookRef.current = epubBook;

        if (!epubBook) return;

        await (epubBook as any).ready;
        if (!isMounted) return;

        // Load TOC navigation
        const nav = await epubBook.loaded.navigation;
        let loadedChapters: Chapter[] = [];
        if (nav?.toc) {
          const flatToc = (items: any[]): Chapter[] =>
            items.map((it, idx) => ({
              id: it.id || `toc-${idx}`,
              href: it.href,
              label: it.label?.trim() || `Chương ${idx + 1}`,
              subitems: it.subitems ? flatToc(it.subitems) : undefined,
            }));
          loadedChapters = flatToc(nav.toc);
          setChapters(loadedChapters);
        }

        // Load cached locations or generate and save to IndexedDB
        if (book.locationsData) {
          try {
            epubBook.locations.load(book.locationsData);
          } catch (e) {
            console.warn('Locations load error:', e);
          }
        } else {
          epubBook.locations.generate(1024).then(() => {
            const saved = epubBook?.locations.save();
            if (book.id && saved) {
              db.books.update(book.id, { locationsData: saved });
            }
          });
        }

        // Initialize Rendition
        const container = viewerRef.current;
        if (!container) return;

        // Clear previous render
        container.innerHTML = '';

        // MANDATORY OOM PREVENT RULE: manager MUST be 'default' to prevent section accumulation
        rendition = epubBook.renderTo(container, {
          width: '100%',
          height: '100%',
          flow: readingModeRef.current === 'continuous' ? 'scrolled-doc' : 'paginated',
          manager: 'default',
          spread: 'none',
        });
        renditionRef.current = rendition;

        // Theme registration with safety check
        try {
          (['light', 'sepia', 'dark'] as const).forEach((name) => {
            const p = PALETTES[name];
            rendition?.themes.register(name, {
              body: {
                background: p.page,
                color: p.reading,
                'font-family': fontFamily,
                'font-size': `${fontSize}px`,
                'line-height': `${lineHeight}`,
                'text-align': textAlign || 'justify',
                hyphens: 'auto',
                '-webkit-hyphens': 'auto',
                padding: `${paddingTop}px ${paddingX}px ${paddingBottom}px`,
                'max-width': 'none',
                margin: '0 auto',
                cursor: 'pointer',
                'touch-action': 'manipulation',
                '-webkit-font-smoothing': 'antialiased',
              },
              '.tts-active-sentence': {
                'background-color': `${p.highlight} !important`,
                'border-radius': '6px',
                'box-decoration-break': 'clone',
                '-webkit-box-decoration-break': 'clone',
                padding: '1px 0',
                transition: 'background-color 0.25s ease',
                ...(p.highlightText ? { color: `${p.highlightText} !important` } : {}),
              },
              '.tts-sentence': {
                cursor: 'pointer',
                'touch-action': 'manipulation',
              },
              '::selection': { background: p.primarySoft },
            });
          });

          rendition.themes.select(theme);
        } catch (themeErr) {
          console.warn('Theme registration warning:', themeErr);
        }

        // Display at saved CFI or initial chapter
        // display() runs after the 'rendered' listener below is attached (see end of initBook)

        // Handle section/chapter rendered (Extract sentences of ONLY current chapter)
        rendition.on('rendered', (section: any, view: any) => {
          if (!isMounted || !view || !view.document) return;
          const targetHref = navigationTargetRef.current;
          if (targetHref && section?.href?.split('#')[0] !== targetHref) return;
          const resetToStart = !!targetHref && currentHrefRef.current !== section?.href;
          navigationTargetRef.current = null;

          // Teardown previous chapter sentence elements to release memory
          currentSentenceElementsRef.current = [];

          const doc = view.document;
          const extractedSentences = tagAndExtractSentences(doc);

          // A freshly rendered chapter scrolls programmatically; do not mistake that for the user
          lastAutoScrollAtRef.current = Date.now();
          // epub.js may render the same document again (resize); bind listeners once per document
          const docAny = doc as Document & { __ttsBound?: boolean };
          if (!docAny.__ttsBound) {
            docAny.__ttsBound = true;
            doc.addEventListener('scroll', () => onUserScrollRef.current(), { passive: true });

            // Tap / long-press handling inside the chapter iframe
            const sentenceOf = (target: EventTarget | null): number | null => {
              const el = (target as HTMLElement | null)?.closest?.('.tts-sentence') as HTMLElement | null;
              return el ? Number(el.dataset.ttsIdx) : null;
            };
            let pressTimer: number | undefined;
            let longPressed = false;
            const clearPress = () => {
              if (pressTimer !== undefined) window.clearTimeout(pressTimer);
              pressTimer = undefined;
            };
            doc.addEventListener('touchstart', (e: TouchEvent) => {
              longPressed = false;
              const idx = sentenceOf(e.target);
              if (idx === null) return;
              pressTimer = window.setTimeout(() => {
                longPressed = true;
                longPressRef.current?.(idx);
              }, 550);
            }, { passive: true });
            doc.addEventListener('touchmove', clearPress, { passive: true });
            doc.addEventListener('touchend', clearPress, { passive: true });
            doc.addEventListener('touchcancel', clearPress, { passive: true });

            // iOS Safari zooms on double tap: swallow the second tap's default action
            let lastTouchEnd = 0;
            doc.addEventListener('touchend', (e: TouchEvent) => {
              const now = Date.now();
              if (now - lastTouchEnd < 320 && e.cancelable) e.preventDefault();
              lastTouchEnd = now;
            }, { passive: false });

            // Horizontal swipe flips pages in paginated mode (left = next, right = previous)
            let swipeStart: { x: number; y: number } | null = null;
            doc.addEventListener('touchstart', (e: TouchEvent) => {
              const t = e.touches[0];
              swipeStart = t ? { x: t.clientX, y: t.clientY } : null;
            }, { passive: true });
            doc.addEventListener('touchend', (e: TouchEvent) => {
              const start = swipeStart;
              swipeStart = null;
              const t = e.changedTouches[0];
              if (!start || !t || readingModeRef.current !== 'paginated' || !renditionRef.current) return;
              const dx = t.clientX - start.x;
              const dy = t.clientY - start.y;
              if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
              longPressed = true; // swallow the synthetic click
              if (dx < 0) renditionRef.current.next();
              else renditionRef.current.prev();
            }, { passive: true });
            doc.addEventListener('keydown', (e: KeyboardEvent) => {
              if (readingModeRef.current !== 'paginated' || !renditionRef.current) return;
              if (e.key === 'ArrowRight') renditionRef.current.next();
              if (e.key === 'ArrowLeft') renditionRef.current.prev();
            });
            const handleTap = (clientX: number, target: EventTarget | null) => {
              if (doc.getSelection()?.toString()) return;
              if (readingModeRef.current === 'paginated' && renditionRef.current) {
                // In paginated flow the iframe spans every page; convert to coordinates of the visible page
                const wrap = viewerRef.current;
                const frame = wrap?.querySelector('iframe');
                if (wrap && frame) {
                  const x = clientX + frame.getBoundingClientRect().left - wrap.getBoundingClientRect().left;
                  const ratio = x / (wrap.clientWidth || 1);
                  if (ratio < 0.25) return void renditionRef.current.prev();
                  if (ratio > 0.75) return void renditionRef.current.next();
                }
              }
              dispatchTap(sentenceOf(target));
            };

            // iOS Safari only fires click on "clickable" elements, so also detect taps from touch events
            let touchTap: { x: number; y: number; t: number; moved: boolean } | null = null;
            let lastTouchTapAt = 0;
            doc.addEventListener('touchstart', (e: TouchEvent) => {
              const t = e.touches[0];
              touchTap = e.touches.length === 1 && t ? { x: t.clientX, y: t.clientY, t: Date.now(), moved: false } : null;
            }, { passive: true });
            doc.addEventListener('touchmove', (e: TouchEvent) => {
              const t = e.touches[0];
              if (touchTap && (!t || e.touches.length !== 1 ||
                Math.abs(t.clientX - touchTap.x) > 10 || Math.abs(t.clientY - touchTap.y) > 10)) touchTap.moved = true;
            }, { passive: true });
            doc.addEventListener('touchcancel', () => {
              touchTap = null;
              lastTouchTapAt = Date.now();
            }, { passive: true });
            doc.addEventListener('touchend', (e: TouchEvent) => {
              const start = touchTap;
              touchTap = null;
              lastTouchTapAt = Date.now(); // suppress synthetic clicks even after a rejected gesture
              const t = e.changedTouches[0];
              if (!start || !t || start.moved || longPressed || e.touches.length) return;
              if (Math.abs(t.clientX - start.x) > 10 || Math.abs(t.clientY - start.y) > 10) return;
              if (Date.now() - start.t > 500) return;
              handleTap(t.clientX, e.target);
            }, { passive: true });

            doc.addEventListener('click', (e: MouseEvent) => {
              if (Date.now() - lastTouchTapAt < 700) return; // already handled via touch
              if (longPressed) {
                longPressed = false;
                return;
              }
              handleTap(e.clientX, e.target);
            });
          }

          // Same chapter rendered again (resize, mini-player docking, rotation): keep the spoken sentence
          const sameChapter = !!section?.href && currentHrefRef.current === section.href;
          if (section?.href) currentHrefRef.current = section.href;
          if (!sameChapter && readingModeRef.current === 'paginated') {
            viewerRef.current?.animate(
              [
                { opacity: 0, transform: 'translateX(28px)' },
                { opacity: 1, transform: 'translateX(0)' },
              ],
              { duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
            );
          }
          const keepIndex = keepSentenceRef.current ?? (sameChapter ? sentenceIdxRef.current : undefined);
          keepSentenceRef.current = null;
          // Rendering the current chapter again only refreshes DOM references.
          // Replacing the live TTS list here can invalidate its current audio or
          // a pending sentence gap using an older React sentence index.
          if (!sameChapter) onSentencesReady(extractedSentences, keepIndex);
          setRenderTick((t) => t + 1);
          const anchor = pageAnchorRef.current;
          pageAnchorRef.current = null;
          if (resetToStart) {
            // Apply after epub.js finishes its own layout/scroll, including nested scrollers.
            const version = navigationVersionRef.current;
            window.setTimeout(() => {
              if (isMounted && version === navigationVersionRef.current) {
                scrollToCurrentRef.current(true, 0, false);
              }
            }, 60);
          } else if (anchor !== null && sameChapter) {
            window.setTimeout(() => scrollToCurrentRef.current(true, anchor, false), 60);
          }

          // Identify matching chapter index
          const foundIdx = loadedChapters.findIndex(
            (c) => section?.href && (section.href.includes(c.href) || c.href.includes(section.href))
          );
          const effectiveIdx = foundIdx !== -1 ? foundIdx : (section?.index ?? 0);
          selectedChapterRef.current = effectiveIdx;
          setCurrentChapterIndex(effectiveIdx);

          const label =
            (foundIdx !== -1 && loadedChapters[foundIdx]?.label) ||
            `Chương ${effectiveIdx + 1}`;
          setCurrentChapterTitle(label);

          if (onChapterChanged) {
            onChapterChanged(label, effectiveIdx, loadedChapters.length);
          }
        });

        // Track reading location & progress
        rendition.on('relocated', (location: any) => {
          if (!location || !location.start) return;
          const cfi = location.start.cfi;
          let progress = book.progressPercent || 0;

          if (epubBook && epubBook.locations && (epubBook.locations as any).total) {
            progress = Math.min(100, Math.round(epubBook.locations.percentageFromCfi(cfi) * 100));
          }

          if (book.id) {
            db.books.update(book.id, {
              currentCfi: cfi,
              progressPercent: progress,
              lastReadAt: new Date(),
            });
          }
        });
        const startDisplay = async () => {
          const resume = book as BookWithResume;
          if (resume.resumeHref && typeof resume.resumeSentence === 'number') {
            keepSentenceRef.current = resume.resumeSentence;
            resumeScrollRef.current = resume.resumeSentence;
            try {
              await renditionRef.current?.display(resume.resumeHref);
            } catch {
              keepSentenceRef.current = null;
              resumeScrollRef.current = null;
              await renditionRef.current?.display(book.currentCfi || undefined);
            }
          } else {
            await renditionRef.current?.display(book.currentCfi || undefined);
          }
        };
        await startDisplay();
      } catch (err) {
        console.error('Error rendering book:', err);
        message.error('Lỗi khi nạp sách. Vui lòng thử lại!');
      }
    };

    initBook();

    return () => {
      isMounted = false;
      navigationVersionRef.current++;
      currentSentenceElementsRef.current = [];
      if (rendition) {
        try {
          rendition.destroy();
        } catch (_e) {}
      }
      if (epubBook) {
        try {
          epubBook.destroy();
        } catch (_e) {}
      }
    };
  }, [book]);

  // Switch scroll/page mode on the live rendition (no re-init); keep chapter position and active sentence
  const appliedModeRef = useRef(readingMode);
  useEffect(() => {
    if (appliedModeRef.current === readingMode) return;
    appliedModeRef.current = readingMode;
    const rendition = renditionRef.current;
    if (!rendition) return;
    const cfi = (rendition.currentLocation() as any)?.start?.cfi as string | undefined;
    keepSentenceRef.current = sentenceIdxRef.current;
    rendition.flow(readingMode === 'continuous' ? 'scrolled-doc' : 'paginated');
    rendition.display(cfi || undefined);
  }, [readingMode]);

  // Auto-follow: stays on while the user does not scroll by hand; a manual scroll pauses it
  const [autoFollow, setAutoFollow] = useState<boolean>(true);
  const lastAutoScrollAtRef = useRef<number>(0);

  // Bring the active sentence into the comfortable band of the *visible* area (minus mini-player)
  const scrollToCurrent = useCallback(
    (force: boolean, index: number = currentSentenceIndex, animate: boolean = true) => {
      const container = viewerRef.current;
      const iframe = container?.querySelector('iframe');
      const target = currentSentenceElementsRef.current[index];
      if (!container || !iframe || !target) return;

      if (readingModeRef.current === 'paginated') {
        // The iframe spans every page; flip to the page that holds the active sentence
        const wrap = (container.querySelector('.epub-container') as HTMLElement | null) || container;
        const docLeft = target.getBoundingClientRect().left;
        const viewLeft = docLeft + iframe.getBoundingClientRect().left - wrap.getBoundingClientRect().left;
        if (!force && viewLeft >= 0 && viewLeft < wrap.clientWidth) return;
        const delta = (renditionRef.current as any)?.manager?.layout?.delta || wrap.clientWidth;
        lastAutoScrollAtRef.current = Date.now();
        const beforeLeft = wrap.scrollLeft;
        wrap.scrollTo({ left: Math.floor(docLeft / delta) * delta, behavior: 'auto' });
        if (animate) slideFrom(wrap.scrollLeft - beforeLeft);
        return;
      }

      // The scroller is either our wrapper (tall iframe) or the chapter document inside the iframe
      const doc = iframe.contentDocument;
      const innerScroller = doc?.scrollingElement as HTMLElement | null | undefined;
      // epub.js scrolled flow scrolls one of the wrappers; otherwise the chapter document itself scrolls
      let scroller: HTMLElement | null | undefined = null;
      for (let el: HTMLElement | null = iframe.parentElement; el; el = el.parentElement) {
        if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) {
          scroller = el;
          break;
        }
        if (el === container) break;
      }
      scroller = scroller || innerScroller;
      if (!scroller) return;

      const containerRect = container.getBoundingClientRect();
      const visibleH = Math.max(120, container.clientHeight);
      const elTop = target.getBoundingClientRect().top + iframe.getBoundingClientRect().top - containerRect.top;
      const inBand = elTop >= visibleH * 0.1 && elTop <= visibleH * 0.65;
      if (inBand && !force) return;

      lastAutoScrollAtRef.current = Date.now();
      scroller.scrollTo({ top: Math.max(0, scroller.scrollTop + elTop - visibleH * 0.38), behavior: 'auto' });
    },
    [currentSentenceIndex, slideFrom]
  );

  // Highlight active sentence & follow it (skipped while the page is hidden / screen locked)
  useEffect(() => {
    if (typeof document !== 'undefined' && document.hidden) return;
    const iframe = viewerRef.current?.querySelector('iframe');
    const doc = iframe?.contentDocument || iframe?.contentWindow?.document;
    if (!doc) return;

    doc.querySelectorAll('.tts-active-sentence').forEach((el) => {
      el.classList.remove('tts-active-sentence');
    });

    const target = currentSentenceElementsRef.current[currentSentenceIndex];
    if (!target) return;
    if (resumeScrollRef.current !== null && resumeScrollRef.current === currentSentenceIndex) {
      resumeScrollRef.current = null;
      scrollToCurrent(true);
      return;
    }
    if (highlightSentence && playerActive) target.classList.add('tts-active-sentence');
    if (autoScroll && autoFollow && playerActive) scrollToCurrent(false);
  }, [currentSentenceIndex, highlightSentence, autoScroll, autoFollow, playerActive, scrollToCurrent, renderTick]);

  // While listening, remember the spoken sentence; while reading, remember the first visible one
  useEffect(() => {
    if (playerActive) saveResume(currentSentenceIndex);
  }, [playerActive, currentSentenceIndex, saveResume]);

  useEffect(() => {
    const container = viewerRef.current;
    if (!container) return;
    let timer: number | undefined;
    const onScroll = () => {
      if (playerActiveRef.current) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => saveResume(getFirstVisibleSentence()), 500);
    };
    container.addEventListener('scroll', onScroll, { passive: true, capture: true });
    const onHide = () => flushResume();
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      container.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onHide);
      window.clearTimeout(timer);
      flushResume();
    };
  }, [saveResume, flushResume, getFirstVisibleSentence]);

  // Resync highlight/scroll and render pending background chapter once tab becomes visible again
  useEffect(() => {
    const onVisible = () => {
      if (!document.hidden) {
        if (pendingDomHrefRef.current && renditionRef.current) {
          const hrefToRender = pendingDomHrefRef.current;
          pendingDomHrefRef.current = null;
          viewerRef.current?.scrollTo({ top: 0, behavior: 'instant' });
          renditionRef.current.display(hrefToRender);
        } else {
          setRenderTick((t) => t + 1);
        }
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  const getFirstVisibleSentenceRef = useRef<() => number>(() => 0);
  useEffect(() => {
    getFirstVisibleSentenceRef.current = getFirstVisibleSentence;
    scrollToCurrentRef.current = scrollToCurrent;
  });

  // Re-layout the book when its box changes (mini-player docks, iOS toolbar collapses, rotation)
  useEffect(() => {
    const el = viewerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let timer: number | undefined;
    let last = `${el.clientWidth}x${el.clientHeight}`;
    const ro = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const size = `${el.clientWidth}x${el.clientHeight}`;
        if (size === last) return;
        last = size;
        try {
          pageAnchorRef.current = playerActiveRef.current ? sentenceIdxRef.current : getFirstVisibleSentenceRef.current();
          renditionRef.current?.resize(el.clientWidth, el.clientHeight);
        } catch {}
      }, 150);
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
      window.clearTimeout(timer);
    };
  }, []);

  // Manual scroll while listening pauses auto-follow (wrapper scroll + scroll inside the chapter iframe)
  const onUserScrollRef = useRef<() => void>(() => {});
  useEffect(() => {
    onUserScrollRef.current = () => {
      if (Date.now() - lastAutoScrollAtRef.current < 600) return;
      setAutoFollow(false);
    };
  });
  useEffect(() => {
    const container = viewerRef.current;
    if (!container) return;
    const onScroll = () => onUserScrollRef.current();
    // capture: scroll events do not bubble, but epub.js scrolls an inner wrapper
    container.addEventListener('scroll', onScroll, { passive: true, capture: true });
    return () => container.removeEventListener('scroll', onScroll, { capture: true });
  }, []);

  // Listening starts, or a new chapter is loaded: follow again
  useEffect(() => {
    setAutoFollow(true);
  }, [playerActive, currentChapterIndex]);

  // Update theme dynamically
  useEffect(() => {
    const rendition = renditionRef.current;
    if (!rendition) return;

    try {
      // epub.js never removes the style sheets of the themes it applied before, and equal-specificity
      // rules are won by whichever sheet sits last in <head>. Drop the other themes' sheets first,
      // otherwise going back to a theme that was used earlier keeps showing the newest one.
      (rendition.getContents() as unknown as Array<{ document?: Document }>).forEach((contents) => {
        (['light', 'sepia', 'dark'] as const)
          .filter((name) => name !== theme)
          .forEach((name) => contents.document?.getElementById(`epubjs-inserted-css-${name}`)?.remove());
      });
      rendition.themes.select(theme);
      rendition.themes.fontSize(`${fontSize}px`);
      rendition.themes.override('line-height', `${lineHeight}`);
      rendition.themes.override('font-family', fontFamily);
      rendition.themes.override('text-align', textAlign || 'justify');
      rendition.themes.override('padding', `${paddingTop}px ${paddingX}px ${paddingBottom}px`);
    } catch (_e) {}
  }, [theme, fontSize, lineHeight, fontFamily, textAlign, paddingX, paddingTop, paddingBottom]);

  // Navigation to a specific chapter from TOC
  const handleSelectChapter = (_href: string, index: number) => {
    navigateToChapter(index);
    setIsTocOpen(false);
  };

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Top chapter bar (overlay, shown with the chrome) */}
      <div
        className="reader-chapter-bar"
        style={{
          position: 'absolute',
          top: 'calc(56px + var(--sat, 0px))',
          left: 0,
          right: 0,
          zIndex: 40,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '8px 16px',
          background: barBg,
          backdropFilter: 'blur(20px)',
          WebkitBackdropFilter: 'blur(20px)',
          borderBottom: '1px solid var(--border)',
          gap: 12,
          transform: chromeVisible ? 'translateY(0)' : 'translateY(-200%)',
          opacity: chromeVisible ? 1 : 0,
          pointerEvents: chromeVisible ? 'auto' : 'none',
          transition: 'transform 0.25s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.25s ease',
          boxShadow: '0 4px 16px rgba(0, 0, 0, 0.04)',
        }}
      >
        <div
          style={{
            maxWidth: readingWidth,
            width: '100%',
            margin: '0 auto',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <Button
            type="text"
            size="middle"
            icon={<UnorderedListOutlined style={{ fontSize: 16 }} />}
            onClick={() => setIsTocOpen(true)}
            style={{ fontWeight: 500 }}
          >
            Mục lục
          </Button>
          <Text strong style={{ fontSize: 13, flex: 1, textAlign: 'center' }} ellipsis>
            {currentChapterTitle}
          </Text>
          <span
            style={{
              fontSize: 12,
              color: 'var(--primary)',
              background: 'var(--primary-soft)',
              padding: '2px 8px',
              borderRadius: 12,
              fontWeight: 600,
              flexShrink: 0,
            }}
          >
            {currentChapterIndex + 1}/{chapters.length || 1}
          </span>
        </div>
      </div>

      {/* Main EPUB container (Centered reading canvas on widescreen) */}
      <div
        style={{
          flex: 1,
          width: '100%',
          height: '100%',
          display: 'flex',
          justifyContent: 'center',
          position: 'relative',
          overflow: 'hidden',
          background: pal.page,
          // Start below the iPhone status bar so scrolling text never runs under the clock / battery
          paddingTop: 'var(--sat, 0px)',
          boxSizing: 'border-box',
        }}
      >
        <div
          ref={viewerRef}
          className={`epub-viewer-wrapper${readingMode === 'paginated' ? ' paged' : ''}`}
          onTouchStart={(e) => {
            const t = e.touches[0];
            surfaceTouchRef.current = e.touches.length === 1 && t
              ? { x: t.clientX, y: t.clientY, at: Date.now(), moved: false } : null;
            clearSurfacePress();
            surfacePressRef.current.long = false;
            if (readingModeRef.current === 'continuous' && e.touches.length === 1 && t) {
              const idx = sentenceAtPoint(t.clientX, t.clientY);
              if (idx !== null) {
                surfacePressRef.current.timer = window.setTimeout(() => {
                  surfacePressRef.current.long = true;
                  longPressRef.current?.(idx);
                }, 550);
              }
            }
          }}
          onTouchMove={(e) => {
            const start = surfaceTouchRef.current;
            const t = e.touches[0];
            if (start && (!t || e.touches.length !== 1 ||
              Math.abs(t.clientX - start.x) > 10 || Math.abs(t.clientY - start.y) > 10)) {
              start.moved = true;
              clearSurfacePress();
            }
          }}
          onTouchCancel={() => {
            clearSurfacePress();
            surfaceTouchRef.current = null;
            surfaceTouchEndedAtRef.current = Date.now();
          }}
          onTouchEnd={(e) => {
            const start = surfaceTouchRef.current;
            surfaceTouchRef.current = null;
            surfaceTouchEndedAtRef.current = Date.now();
            clearSurfacePress();
            if (surfacePressRef.current.long) return; // long press already handled
            const t = e.changedTouches[0];
            if (!start || !t || start.moved || e.touches.length || Date.now() - start.at > 500) return;
            tapScrollSurface(e.target, t.clientX, t.clientY);
          }}
          onClick={(e) => {
            if (Date.now() - surfaceTouchEndedAtRef.current < 700) return;
            tapScrollSurface(e.target, e.clientX, e.clientY);
          }}
          style={{
            flex: 1,
            width: '100%',
            maxWidth: readingWidth,
            height: '100%',
            position: 'relative',
          }}
        />

        {readingMode === 'paginated' && (
          <div
            aria-hidden="true"
            onTouchStart={onGestureStart}
            onTouchMove={onGestureMove}
            onTouchEnd={onGestureEnd}
            onClick={(e) => {
              if (Date.now() - lastGestureAtRef.current < 700) return;
              applyTap(e.clientX, e.clientY);
            }}
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: '50%',
              transform: 'translateX(-50%)',
              width: '100%',
              maxWidth: readingWidth,
              zIndex: 20,
              cursor: 'pointer',
              touchAction: 'none',
            }}
          />
        )}
      </div>

      {playerActive && !autoFollow && (
        <Button
          type="primary"
          shape="round"
          size="middle"
          icon={<AimOutlined />}
          onClick={() => {
            setAutoFollow(true);
            scrollToCurrent(true);
          }}
          style={{
            position: 'absolute',
            right: 16,
            bottom: 'calc(var(--sab, 0px) + 76px)',
            zIndex: 65,
            boxShadow: '0 6px 18px rgba(0,0,0,0.22)',
            backdropFilter: 'blur(10px)',
          }}
        >
          Về câu đang đọc
        </Button>
      )}

      {/* Reading progress hairline (always visible) */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          height: 3,
          width: `${chapters.length > 1 ? ((currentChapterIndex + 1) / chapters.length) * 100 : 0}%`,
          background: 'var(--primary)',
          zIndex: 30,
          transition: 'width 0.3s ease',
          pointerEvents: 'none',
        }}
      />

      {/* Floating Island Bottom bar (shown with chrome while not listening) */}
      <div
        style={{
          position: 'absolute',
          bottom: 'calc(var(--sab, 0px) + 20px)',
          left: '50%',
          transform:
            chromeVisible && !playerActive
              ? 'translateX(-50%) translateY(0)'
              : 'translateX(-50%) translateY(100px)',
          opacity: chromeVisible && !playerActive ? 1 : 0,
          pointerEvents: chromeVisible && !playerActive ? 'auto' : 'none',
          transition: 'transform 0.3s cubic-bezier(0.2, 0.9, 0.3, 1), opacity 0.25s ease',
          zIndex: 40,
          width: 'calc(100% - 32px)',
          maxWidth: 420,
          padding: '6px 10px',
          borderRadius: 36,
          background: barBg,
          backdropFilter: 'blur(24px)',
          WebkitBackdropFilter: 'blur(24px)',
          border: '1px solid var(--border)',
          boxShadow: '0 12px 32px rgba(0, 0, 0, 0.16), 0 2px 6px rgba(0, 0, 0, 0.08)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
        }}
      >
        <Button
          type="text"
          shape="circle"
          size="large"
          icon={<LeftOutlined />}
          disabled={currentChapterIndex <= 0}
          onClick={handlePrevChapter}
          aria-label="Chương trước"
          style={{ width: 44, height: 44 }}
        />
        <Button
          type="primary"
          size="large"
          icon={<CustomerServiceOutlined style={{ fontSize: 18 }} />}
          onClick={() => onStartListen?.(getFirstVisibleSentence())}
          style={{
            flex: 1,
            height: 44,
            borderRadius: 22,
            fontWeight: 600,
            fontSize: 15,
            boxShadow: '0 4px 14px var(--primary-soft)',
          }}
        >
          Nghe chương này
        </Button>
        <Button
          type="text"
          shape="circle"
          size="large"
          icon={<RightOutlined />}
          disabled={currentChapterIndex >= chapters.length - 1}
          onClick={handleNextChapter}
          aria-label="Chương sau"
          style={{ width: 44, height: 44 }}
        />
      </div>

      {/* Table of Contents drawer with fast search & virtualized list */}
      <Drawer
        title={
          <Space>
            <BookOutlined style={{ color: 'var(--primary)' }} />
            <span>Mục lục ({chapters.length} chương)</span>
          </Space>
        }
        placement={typeof window !== 'undefined' && window.innerWidth >= 992 ? 'right' : 'bottom'}
        onClose={() => {
          setIsTocOpen(false);
          setTocSearch('');
        }}
        open={isTocOpen}
        size={typeof window !== 'undefined' && window.innerWidth >= 992 ? 'default' : '90dvh'}
        width={420}
        destroyOnHidden
        styles={{
          body: { padding: '12px 16px', paddingBottom: 'calc(var(--sab, 0px) + 12px)', display: 'flex', flexDirection: 'column' },
        }}
      >
        <Input.Search
          placeholder="Tìm theo số (vd: 500) hoặc tên..."
          allowClear
          value={tocSearch}
          onChange={(e) => setTocSearch(e.target.value)}
          style={{ marginBottom: 10 }}
        />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexShrink: 0 }}>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {filteredChapters.length < chapters.length
              ? `Tìm thấy ${filteredChapters.length} / ${chapters.length} chương`
              : `Tổng cộng ${chapters.length} chương`}
          </Text>
          <Button
            type="link"
            size="small"
            icon={<AimOutlined />}
            onClick={() => {
              setTocSearch('');
              window.setTimeout(scrollTocToCurrent, 50);
            }}
            style={{ padding: 0, fontSize: 12 }}
          >
            Đang đọc ({currentChapterIndex + 1})
          </Button>
        </div>
        <div
          ref={tocListRef}
          onScroll={(e) => setTocScrollTop(e.currentTarget.scrollTop)}
          style={{ flex: 1, minHeight: 0, overflowY: 'auto', position: 'relative', WebkitOverflowScrolling: 'touch' }}
        >
          <div style={{ height: filteredChapters.length * TOC_ROW_H, position: 'relative' }}>
            {filteredChapters
              .slice(
                Math.max(0, Math.floor(tocScrollTop / TOC_ROW_H) - 6),
                Math.ceil((tocScrollTop + tocListH) / TOC_ROW_H) + 6
              )
              .map(({ c, idx }, k) => {
                const row = Math.max(0, Math.floor(tocScrollTop / TOC_ROW_H) - 6) + k;
                const isCurrent = idx === currentChapterIndex;
                return (
                  <div
                    key={c.id + idx}
                    onClick={() => handleSelectChapter(c.href, idx)}
                    style={{
                      position: 'absolute',
                      top: row * TOC_ROW_H,
                      left: 0,
                      right: 0,
                      height: TOC_ROW_H - 4,
                      display: 'flex',
                      alignItems: 'center',
                      padding: '0 12px',
                      borderRadius: 6,
                      cursor: 'pointer',
                      background: isCurrent ? 'var(--primary-soft)' : 'transparent',
                      border: isCurrent ? '1px solid var(--primary)' : '1px solid transparent',
                    }}
                  >
                    <Text strong={isCurrent} ellipsis style={{ color: isCurrent ? 'var(--primary)' : 'inherit', fontSize: 14 }}>
                      {`${idx + 1}. ${c.label}`}
                    </Text>
                  </div>
                );
              })}
          </div>
        </div>
      </Drawer>
    </div>
  );
};

export const ReaderView = React.memo(ReaderViewImpl);
