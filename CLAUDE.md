# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev       # Vite dev server (also mounts the TTS API middleware + /onnx/ wasm fallback)
npm run build     # tsc -b && vite build  -> dist/
npm run lint      # oxlint src
node server.cjs   # Production server: serves dist/ + /api/tts on PORT (default 5173)
npm start         # Windows: run the Vite dev server hidden behind a system-tray icon (same as start.bat)
npm run build:static   # Static build -> dist-static/ (see below)

node --test scripts/test-tts-recovery.mjs   # unit tests for ttsRequest + LookaheadQueue (imports .ts directly; needs Node 24)
node scripts/qa-mobile-recovery.cjs         # CDP browser regression against a running dev server
```

There is no `npm test`; verification is `tsc -b`, `vite build`, `oxlint`, the scripts above, plus manual/CDP testing on mobile. The `scripts/qa-*.cjs` files drive a headless browser over the Chrome DevTools Protocol against `http://localhost:5173` (`QA_BASE_URL` overrides; `qa-mobile-recovery` also takes `QA_TAP_ONLY=1` / `QA_GAP_ONLY=1`); `qa-test-edge-tts` and `qa-desktop-modal` hard-code the Edge path and CDP port 9222. `ws` and `jszip` are used by these scripts but are only transitive dependencies.

**Tray launcher (Windows):** `scripts/start.cjs` -> `scripts/launch.ps1` -> `scripts/tray.ps1`. The tray script runs under Windows PowerShell 5.1 (keep it ASCII-only and 5.1-compatible — menu labels are unaccented Vietnamese for that reason), starts Vite on port 5173 if nothing is listening, runs `tailscale serve --bg 5173`, keeps a PID file at `node_modules/.tray.pid`, and opens the browser unless `--no-open-browser` is passed. `README.md` documents this flow for users. `npm install` runs `scripts/patch-piper.js`, which patches `node_modules/@mintplex-labs/piper-tts-web` (speakerId support, local `/onnx/` base instead of cdnjs) — re-run it if node_modules is reinstalled.

## Architecture

AudioEpub is a client-side React 19 + AntD + Zustand app for reading EPUBs and listening via TTS (Vietnamese-focused). Books/bookmarks persist in IndexedDB via Dexie (`src/db`), settings in `src/store/useSettingsStore.ts`.

**Multi-engine TTS** is the core complexity. `src/hooks/useTTS.ts` orchestrates all engines (`engineMode`: `edge | vieneu | neural (Piper) | system (Web Speech)`), with one service per engine in `src/services/`:
- `edgeTTSService` — MP3 from `/api/tts` (Microsoft Edge neural voices).
- `vieneuService` — VieNeu-TTS via `/api/tts`; the user picks Nano (24 kHz) or Turbo (48 kHz) in settings (`vieneuMode`); the worker loads one model at a time.
- `piperService` — Piper VITS in-browser via ONNX wasm served from `/onnx/`.
- `lookaheadQueue` — prefetches upcoming sentences (`prefetchSerial` = one synthesis at a time, in order, for slow engines) and revokes object URLs.

- `ttsRequest` — shared fetch wrapper with a timeout covering the whole body; throws `TTSConnectionError` for transient failures (network, timeout, 408/429/5xx, empty audio) so the caller keeps the sentence and retries instead of skipping it (phone on VPN/Tailscale reconnecting).

All `/api/tts` calls go through `utils/apiBase.ts` so a static deployment can point at a remote server / the Cloudflare Worker (`cloudflare/`, Edge voices only). `utils/serverStatus.ts` tracks whether `/api/tts` is reachable; the server-backed engine tabs (`edge`, `vieneu`) are hidden when it is not.

Feature specs and their acceptance criteria live in `docs/` (`SPEC_MOBILE_PLAYBACK_RECOVERY.md`, `SPEC_SENTENCE_GAPS.md`, `SPEC_AUDIO_EDGE_TTS_SEAMLESS_TRANSITION.md`, `BA_REDESIGN_READER_LISTEN.md`) — read the relevant one before changing playback recovery, sentence pauses or the reader/listen layout.

**Static build**: `npm run build:static` -> `dist-static/` (relative base, no onnx folder). It can hold the git repo that is published to GitHub Pages (`kimthi113114/audioepub`); the script keeps `dist-static/.git`. Without a server the app falls back to on-device voices.

**Server side** (`server/`): `ttsMiddleware.js` is a Connect-style middleware used by Vite in dev (`vite.config.ts`); `server.cjs` is a separate standalone prod server that duplicates the Edge-TTS part of `/api/tts` (keep in sync). `ttsMiddleware.js` also lazily spawns `server/tts_worker.py` (FastAPI, Python with torch/soundfile/fastapi/vieneu) for VieNeu. Kokoro was removed; asking the server for it returns 400, and settings saved with a Kokoro voice migrate to Edge when they load.

**Reader**: `src/utils/epubHelper.ts` + `components/ReaderView.tsx` (epub.js). Listening UI: `Player.tsx` (mini-player + full sheet; replaced PlayerBar), voice pickers (VoiceDrawer/VoiceModal), SleepTimerModal, StorageModal (cache manager), AudioLogModal (iOS lock-screen debugging), ReaderSettingsSheet. Theme colours come from `src/theme/palettes.ts` (CSS variables + AntD tokens + epub themes).

## Project rules (from AGENTS.md; UI/docs are in Vietnamese)

- **OOM prevention:** render only the single current chapter in the DOM; discard the old chapter's content before loading a new one. Never render the whole book.
- **TOC:** must have a search/filter box and be virtualized — books can have thousands of chapters.
- **iOS Safari first:** audio needs a touch-gesture unlock; pin each `SpeechSynthesisUtterance` on `window` to avoid Safari GC killing audio; use `100dvh` and safe-area padding; keep MediaSession/background audio alive.
- TTS must auto-advance to the next chapter at chapter end, support karaoke highlight/auto-scroll and a sleep timer with fade-out.
- Themes: Dark / Light / Sepia via AntD v5 tokens; target small phones (<390px).
