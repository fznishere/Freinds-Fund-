import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { PaymentClaimStatus } from '../types';

const ADMIN_CLAIM_NOTIFICATION_ID = 48101;
const MEMBER_STATUS_NOTIFICATION_ID = 48102;
const WEEKLY_REMINDER_NOTIFICATION_ID = 48103;
const NOTIFICATIONS_ENABLED_KEY = 'friends-fund-notifications-enabled';

export function isNotificationPreferenceEnabled(): boolean {
  try { return localStorage.getItem(NOTIFICATIONS_ENABLED_KEY) === 'yes'; }
  catch { return false; }
}

export async function setNotificationPreference(enabled: boolean): Promise<void> {
  try { localStorage.setItem(NOTIFICATIONS_ENABLED_KEY, enabled ? 'yes' : 'no'); } catch { /* Preference is device-local. */ }
  if (!enabled && Capacitor.isNativePlatform()) {
    await LocalNotifications.cancel({ notifications: [
      { id: ADMIN_CLAIM_NOTIFICATION_ID }, { id: MEMBER_STATUS_NOTIFICATION_ID }, { id: WEEKLY_REMINDER_NOTIFICATION_ID },
    ] }).catch(() => undefined);
  }
}

export async function ensureNotificationPermission(): Promise<boolean> {
  if (Capacitor.isNativePlatform()) {
    let permission = await LocalNotifications.checkPermissions();
    if (permission.display !== 'granted') permission = await LocalNotifications.requestPermissions();
    return permission.display === 'granted';
  }
  if (typeof Notification === 'undefined') return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  return (await Notification.requestPermission()) === 'granted';
}

export async function notifyAdminOfPendingClaims(count: number): Promise<void> {
  if (!isNotificationPreferenceEnabled() || count <= 0 || !(await ensureNotificationPermission())) return;
  await deliverNotification(ADMIN_CLAIM_NOTIFICATION_ID, 'FRIENDS FUND · UPI payment request', `${count} new payment request${count === 1 ? '' : 's'} need Admin review.`, '/upi-review');
}

export async function notifyMemberClaimStatus(status: PaymentClaimStatus, amount: number): Promise<void> {
  if (!isNotificationPreferenceEnabled() || status === 'pending' || !(await ensureNotificationPermission())) return;
  await deliverNotification(MEMBER_STATUS_NOTIFICATION_ID, status === 'approved' ? 'UPI claim approved' : 'UPI claim needs attention', status === 'approved'
    ? `Your ${formatRupees(amount)} claim was approved by the Admin.`
    : 'Your UPI claim was rejected. Open FRIENDS FUND to read the Admin reason.', '/pay');
}

export async function notifyMemberWithdrawalStatus(status: string, amount: number): Promise<void> {
  if (!isNotificationPreferenceEnabled() || status === 'PENDING' || !(await ensureNotificationPermission())) return;
  const title = status === 'APPROVED' ? 'Withdrawal approved' : status === 'PAID' ? 'Withdrawal paid' : 'Withdrawal update';
  const body = status === 'APPROVED'
    ? `Your ${formatRupees(amount)} withdrawal was approved. This does not yet mean it has been paid.`
    : status === 'PAID'
      ? `Your ${formatRupees(amount)} withdrawal has been marked paid.`
      : `Your ${formatRupees(amount)} withdrawal was ${status.toLowerCase()}. Open FRIENDS FUND for details.`;
  await deliverNotification(MEMBER_STATUS_NOTIFICATION_ID, title, body, '/withdrawals');
}

export async function scheduleWeeklyReminder(weekday: number, hour: number, minute: number, amount: number): Promise<void> {
  if (!isNotificationPreferenceEnabled()) { await cancelWeeklyReminder(); return; }
  if (!(await ensureNotificationPermission())) throw new Error('Allow notifications in Android settings to enable your weekly reminder.');
  if (!Capacitor.isNativePlatform()) throw new Error('Scheduled weekly reminders are available in the installed Android app. Browser notifications are available for updates while FRIENDS FUND is open.');
  await LocalNotifications.cancel({ notifications: [{ id: WEEKLY_REMINDER_NOTIFICATION_ID }] });
  await LocalNotifications.schedule({ notifications: [{
    id: WEEKLY_REMINDER_NOTIFICATION_ID,
    title: 'FRIENDS FUND · Weekly reminder',
    body: `Weekly contribution due: ${formatRupees(amount)}. Tap to pay`,
    schedule: { on: { weekday, hour, minute }, repeats: true },
    extra: { route: '/pay' },
  }] });
}

export async function cancelWeeklyReminder(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await LocalNotifications.cancel({ notifications: [{ id: WEEKLY_REMINDER_NOTIFICATION_ID }] });
}

function formatRupees(amount: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(amount);
}

async function deliverNotification(id: number, title: string, body: string, route: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await LocalNotifications.schedule({ notifications: [{ id, title, body, schedule: { at: new Date(Date.now() + 500) }, extra: { route } }] });
    return;
  }
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const notification = new Notification(title, { body, tag: `friends-fund-${id}` });
  notification.onclick = () => { window.focus(); window.location.hash = `#${route}`; notification.close(); };
}
