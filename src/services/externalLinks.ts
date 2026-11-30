import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';

export const EXTERNAL_LINKS = {
  help: 'https://wa.me/918873935618?text=Hi%2C%20I%20need%20help%20with%20FRIENDS%20FUND',
  insane: 'https://www.instagram.com/umbryx.faizz?xtok=ZG42cGk1bG9xbnBv',
  forsaken: 'https://www.instagram.com/x2s_aamir?srtk=MWkwNmJqYXlsNzY1dA==',
} as const;

export async function openExternalLink(url: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await Browser.open({ url });
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}
