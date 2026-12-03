import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.kimthi.audioepub',
  appName: 'AudioEpub',
  webDir: 'dist-static',
  ios: {
    contentInset: 'never',
  },
};

export default config;
