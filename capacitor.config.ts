import type { CapacitorConfig } from '@capacitor/cli';
import { APP_CONFIG } from './src/constants/config';

const config: CapacitorConfig = {
  appId: APP_CONFIG.appId,
  appName: APP_CONFIG.name,
  webDir: 'dist',
};

export default config;
