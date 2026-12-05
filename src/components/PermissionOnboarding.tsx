import { useState } from 'react';
import { AppLauncher } from '@capacitor/app-launcher';
import { Capacitor } from '@capacitor/core';
import { Camera } from '@capacitor/camera';
import { LocalNotifications } from '@capacitor/local-notifications';
import { Bell, Camera as CameraIcon, Clock3, Settings2 } from 'lucide-react';
import { AlertMessage, BrandLogo, Footer } from '../components';

type PermissionOnboardingProps = { onComplete: () => void };

export function PermissionOnboarding({ onComplete }: PermissionOnboardingProps) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const native = Capacitor.isNativePlatform();

  const request = async () => {
    setBusy(true); setMessage('');
    try {
      if (!native) { onComplete(); return; }
      try { await LocalNotifications.requestPermissions(); } catch { /* Denial must never block the app. */ }
      try { await Camera.requestPermissions({ permissions: ['camera'] }); } catch { /* Optional permission. */ }
      try {
        await AppLauncher.openUrl({ url: 'android.settings.REQUEST_SCHEDULE_EXACT_ALARM' });
      } catch {
        try { await AppLauncher.openUrl({ url: 'android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS' }); } catch { /* Optional device setting. */ }
      }
      setMessage('Permissions handled. You can change them later from Android Settings or Profile.');
      window.setTimeout(onComplete, 500);
    } finally { setBusy(false); }
  };

  return <main className="permission-flow page-container" aria-label="App permissions">
    <section className="permission-card panel">
      <BrandLogo compact />
      <p className="eyebrow">APP PERMISSIONS</p>
      <h1>Keep FRIENDS FUND ready</h1>
      <p className="muted">Allow these optional permissions one by one. Denying any of them will not block your account.</p>
      <div className="permission-list">
        <div><Bell size={18} /><span><strong>Notifications</strong><small>Payment updates and weekly reminders</small></span></div>
        <div><CameraIcon size={18} /><span><strong>Camera</strong><small>Send photos in private Admin chat</small></span></div>
        <div><Clock3 size={18} /><span><strong>Reminder settings</strong><small>Open Android settings for reliable reminders</small></span></div>
      </div>
      {message && <AlertMessage kind="success">{message}</AlertMessage>}
      <button className="button button--gold button--full" disabled={busy} onClick={() => void request()}><Settings2 size={17} />{busy ? 'Opening permissions…' : 'Allow and continue'}</button>
      <button className="button button--quiet button--full" disabled={busy} onClick={onComplete}>Not now</button>
    </section>
    <Footer />
  </main>;
}
