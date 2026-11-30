import { registerPlugin } from '@capacitor/core';

export interface InstalledUpiApp {
  label: string;
  packageName: string;
  icon: string;
}

export interface UpiLaunchResult {
  completed: boolean;
  Status?: string;
  txnId?: string;
  txnRef?: string;
  ApprovalRefNo?: string;
  responseCode?: string;
  data?: string;
}

interface UpiLauncherPlugin {
  getInstalledUpiApps(): Promise<{ apps: InstalledUpiApp[] }>;
  launch(options: { uri: string; packageName: string }): Promise<UpiLaunchResult>;
}

export const UpiLauncher = registerPlugin<UpiLauncherPlugin>('UpiLauncher', {
  web: () => Promise.resolve({
    getInstalledUpiApps: async () => ({ apps: [] }),
    launch: async ({ uri }: { uri: string; packageName: string }) => {
      window.location.assign(uri);
      return { completed: false };
    },
  }),
});
