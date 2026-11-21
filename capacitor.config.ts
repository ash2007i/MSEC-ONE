import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.msgi.one',
  appName: 'MSGI One',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
};

export default config;