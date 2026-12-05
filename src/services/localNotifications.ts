import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { PaymentClaimStatus } from '../types';

const ADMIN_CLAIM_NOTIFICATION_ID = 48101;
const MEMBER_STATUS_NOTIFICATION_ID = 48102;
const WEEKLY_REMINDER_NOTIFICATION_ID = 48103;

export function notificationCapabilities() {
  const native = Capacitor.isNativePlatform();
  const localAvailable = native && Capacitor.isPluginAvailable('LocalNotifications');
  const remotePushAvailable = native && Capacitor.isPluginAvailable('PushNotifications');
  return { native, localAvailable, remotePushAvailable };
}

export async function ensureNotificationPermission(): Promise<boolean> {
  if (!notificationCapabilities().localAvailable) return false;
  try {
    let permission = await LocalNotifications.checkPermissions();
    if (permission.display !== 'granted') permission = await LocalNotifications.requestPermissions();
    return permission.display === 'granted';
  } catch { return false; }
}

export async function notifyAdminOfPendingClaims(count: number): Promise<void> {
  if (count <= 0 || !(await ensureNotificationPermission())) return;
  try {
    await LocalNotifications.schedule({ notifications: [{
      id: ADMIN_CLAIM_NOTIFICATION_ID,
      title: 'FRIENDS FUND · UPI payment request',
      body: `${count} new payment request${count === 1 ? '' : 's'} need Admin review.`,
      schedule: { at: new Date(Date.now() + 500) },
      extra: { route: '/upi-review' },
    }] });
  } catch { /* In-app claim review remains available if local scheduling fails. */ }
}

export async function notifyMemberClaimStatus(status: PaymentClaimStatus, amount: number): Promise<void> {
  if (status === 'pending' || !(await ensureNotificationPermission())) return;
  try {
    await LocalNotifications.schedule({ notifications: [{
      id: MEMBER_STATUS_NOTIFICATION_ID,
      title: status === 'approved' ? 'UPI claim approved' : 'UPI claim needs attention',
      body: status === 'approved'
        ? `Your ${formatRupees(amount)} claim was approved by the Admin.`
        : 'Your UPI claim was rejected. Open FRIENDS FUND to read the Admin reason.',
      schedule: { at: new Date(Date.now() + 500) },
      extra: { route: '/pay' },
    }] });
  } catch { /* The claim status remains visible in the app. */ }
}

export async function scheduleWeeklyReminder(weekday: number, hour: number, minute: number, amount: number): Promise<void> {
  if (!(await ensureNotificationPermission())) throw new Error('Notifications are unavailable or permission was not granted. Check Android app settings and try again.');
  try {
    await LocalNotifications.cancel({ notifications: [{ id: WEEKLY_REMINDER_NOTIFICATION_ID }] });
    await LocalNotifications.schedule({ notifications: [{
      id: WEEKLY_REMINDER_NOTIFICATION_ID,
      title: 'FRIENDS FUND · Weekly reminder',
      body: `Weekly contribution due: ${formatRupees(amount)}. Tap to pay`,
      schedule: { on: { weekday, hour, minute }, repeats: true },
      extra: { route: '/pay' },
    }] });
  } catch { throw new Error('The weekly reminder could not be scheduled on this device. Check notification permissions and retry.'); }
}

export async function cancelWeeklyReminder(): Promise<void> {
  if (!Capacitor.isPluginAvailable('LocalNotifications')) return;
  try { await LocalNotifications.cancel({ notifications: [{ id: WEEKLY_REMINDER_NOTIFICATION_ID }] }); } catch { /* best effort */ }
}

function formatRupees(amount: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(amount);
}
