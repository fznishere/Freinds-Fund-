import { useEffect, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import { ensureNotificationPermission, setNotificationPreference } from '../services/localNotifications';

export function NotificationPrompt({ enabled }: { enabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    try {
      if (localStorage.getItem('notifAsked') !== 'yes') setOpen(true);
    } catch { /* If local storage is unavailable, do not block app use. */ }
  }, [enabled]);

  const finish = async (allow: boolean) => {
    setBusy(true);
    try {
      let granted = false;
      if (allow) granted = await ensureNotificationPermission();
      await setNotificationPreference(Boolean(allow && granted));
      try { localStorage.setItem('notifAsked', 'yes'); } catch { /* Optional preference storage. */ }
      setOpen(false);
    } catch {
      await setNotificationPreference(false).catch(() => undefined);
      try { localStorage.setItem('notifAsked', 'yes'); } catch { /* Optional preference storage. */ }
      setOpen(false);
    } finally { setBusy(false); }
  };

  if (!open) return null;
  return <div className="dialog-backdrop notification-prompt-backdrop" role="presentation">
    <section className="dialog-card notification-prompt" role="dialog" aria-modal="true" aria-labelledby="notification-prompt-title">
      <span className="notification-prompt__icon"><Bell size={22} /></span>
      <p className="eyebrow">FRIENDS FUND ALERTS</p>
      <h2 id="notification-prompt-title">Stay Updated</h2>
      <p className="muted">Turn on notifications? You will get weekly reminders, payment approval, withdrawal updates, help requests and Admin chat messages.</p>
      <div className="dialog-actions">
        <button type="button" className="button button--gold" disabled={busy} onClick={() => void finish(true)}>{busy ? 'Checking…' : 'Allow Notifications'}</button>
        <button type="button" className="button button--quiet" disabled={busy} onClick={() => void finish(false)}><BellOff size={15} />Not Now</button>
      </div>
    </section>
  </div>;
}
