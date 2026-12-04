import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.kimthi.audioepub',
  appName: 'AudioEpub',
  webDir: 'dist-static',
  ios: {
    contentInset: 'never',
  },
  plugins: {
    // Manual live updates of the web bundle (Settings menu > Cap nhat ung dung). Nothing contacts Capgo's cloud:
    // no auto update, no stats; the bundle zip comes from this repo's GitHub Releases.
    CapacitorUpdater: {
      autoUpdate: false,
      statsUrl: '',
      appReadyTimeout: 15000, // a new bundle that never calls notifyAppReady() is rolled back
      resetWhenUpdate: true, // a newly installed IPA starts from its own bundled web build
      autoDeleteFailed: true,
      autoDeletePrevious: true,
    },
  },
};

export default config;
