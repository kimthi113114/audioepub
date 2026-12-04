import { useSyncExternalStore } from 'react';
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { isNewerVersion, nativeRevisionOf } from './versionCompare';

/**
 * Live updates of the web bundle inside the native iOS app (Capacitor + @capgo/capacitor-updater, manual mode).
 * CI publishes AudioEpub-web-<version>.zip and latest.json to this repo's GitHub Releases for every tag.
 * Native changes (Swift, Info.plist, icon, plugins) still need a new IPA: the manifest carries the native
 * revision a bundle needs, and the app refuses to install a bundle its shell cannot run.
 */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

export const UPDATE_MANIFEST_URL = 'https://github.com/kimthi113114/audioepub/releases/latest/download/latest.json';

export const isNativeApp = (): boolean => {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
};

export interface UpdateManifest {
  version: string;
  url: string;
  minNativeRevision?: number;
  notes?: string;
}

export type UpdateCheck =
  | { status: 'uptodate'; manifest: UpdateManifest }
  | { status: 'available'; manifest: UpdateManifest }
  | { status: 'needs-native'; manifest: UpdateManifest }
  | { status: 'error'; message: string };

/** Tiny external store so the menu can show a badge once a startup check finds a newer version. */
let availableVersion: string | null = null;
const listeners = new Set<() => void>();
const setAvailableVersion = (v: string | null) => {
  availableVersion = v;
  listeners.forEach((l) => l());
};
export const useAvailableUpdate = (): string | null =>
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => availableVersion
  );

export const checkForUpdate = async (): Promise<UpdateCheck> => {
  if (!isNativeApp()) return { status: 'error', message: 'Chỉ dùng được trong ứng dụng iOS.' };
  try {
    // Native HTTP: no CORS, follows GitHub's redirect to the release asset
    const res = await CapacitorHttp.get({
      url: `${UPDATE_MANIFEST_URL}?t=${Date.now()}`,
      headers: { 'Cache-Control': 'no-cache' },
      responseType: 'json',
      connectTimeout: 15000,
      readTimeout: 15000,
    });
    if (res.status !== 200) return { status: 'error', message: `Máy chủ cập nhật trả về mã ${res.status}.` };
    const data = (typeof res.data === 'string' ? JSON.parse(res.data) : res.data) as Partial<UpdateManifest>;
    if (!data?.version || !data?.url) return { status: 'error', message: 'Thông tin phiên bản không hợp lệ.' };
    const manifest: UpdateManifest = {
      version: String(data.version),
      url: String(data.url),
      minNativeRevision: Number(data.minNativeRevision) || 1,
      notes: data.notes ? String(data.notes) : undefined,
    };
    if (!isNewerVersion(manifest.version, APP_VERSION)) {
      setAvailableVersion(null);
      return { status: 'uptodate', manifest };
    }
    const builtin = await CapacitorUpdater.getBuiltinVersion();
    if (nativeRevisionOf(builtin.version) < (manifest.minNativeRevision ?? 1)) {
      return { status: 'needs-native', manifest };
    }
    setAvailableVersion(manifest.version);
    return { status: 'available', manifest };
  } catch (e) {
    return { status: 'error', message: e instanceof Error ? e.message : String(e) };
  }
};

/** Downloads the bundle and switches to it; the app reloads on success. */
export const installUpdate = async (
  manifest: UpdateManifest,
  onProgress?: (percent: number) => void
): Promise<void> => {
  const listener = await CapacitorUpdater.addListener('updaterEvent', (e) => {
    if (e.type === 'download') onProgress?.(e.data.percent);
  });
  try {
    const bundle = await CapacitorUpdater.download({ url: manifest.url, version: manifest.version });
    onProgress?.(100);
    await CapacitorUpdater.set(bundle);
  } finally {
    await listener.remove();
  }
};

/** Called on every launch: confirms the running bundle so the plugin does not roll it back. */
export const initAppUpdater = (): void => {
  if (!isNativeApp()) return;
  CapacitorUpdater.notifyAppReady().catch(() => {});
  // Silent check a few seconds after start, so the menu can show a badge without interrupting anything
  window.setTimeout(() => {
    checkForUpdate().catch(() => {});
  }, 4000);
};
