import { registerPlugin } from '@capacitor/core';

interface DeviceDiagnosticsNative {
  batteryOptimizationIgnored(): Promise<{ ignored: boolean }>;
  pushConfigured(): Promise<{ configured: boolean }>;
  openBatterySettings(): Promise<void>;
}

const NativeDiagnostics = registerPlugin<DeviceDiagnosticsNative>('DeviceDiagnostics');

export async function isBatteryOptimizationIgnored(): Promise<boolean | null> {
  try { return (await NativeDiagnostics.batteryOptimizationIgnored()).ignored; }
  catch { return null; }
}

/** True only when the APK contains google-services.json (FCM available). Never throws. */
export async function isPushConfigured(): Promise<boolean> {
  try { return (await NativeDiagnostics.pushConfigured()).configured === true; }
  catch { return false; }
}

export async function openBatteryOptimizationSettings(): Promise<void> {
  await NativeDiagnostics.openBatterySettings();
}
