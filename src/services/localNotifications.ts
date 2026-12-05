import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { PaymentClaimStatus } from '../types';

const ADMIN_CLAIM_NOTIFICATION_ID = 48101;
const MEMBER_STATUS_NOTIFICATION_ID = 48102;
const WEEKLY_REMINDER_NOTIFICATION_ID = 48103;
const ADMIN_REMINDER_BASE_ID = 48110;

export async function ensureNotificationPermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  let permission = await LocalNotifications.checkPermissions();
  if (permission.display !== 'granted') permission = await LocalNotifications.requestPermissions();
  return permission.display === 'granted';
}

export async function notifyAdminOfPendingClaims(count: number): Promise<void> {
  if (count <= 0 || !(await ensureNotificationPermission())) return;
  await LocalNotifications.schedule({ notifications: [{
    id: ADMIN_CLAIM_NOTIFICATION_ID,
    title: 'FRIENDS FUND · UPI payment request',
    body: `${count} new payment request${count === 1 ? '' : 's'} need Admin review.`,
    schedule: { at: new Date(Date.now() + 500) },
    extra: { route: '/upi-review' },
  }] });
}

export async function notifyMemberClaimStatus(status: PaymentClaimStatus, amount: number): Promise<void> {
  if (status === 'pending' || !(await ensureNotificationPermission())) return;
  await LocalNotifications.schedule({ notifications: [{
    id: MEMBER_STATUS_NOTIFICATION_ID,
    title: status === 'approved' ? 'UPI claim approved' : 'UPI claim needs attention',
    body: status === 'approved'
      ? `Your ${formatRupees(amount)} claim was approved by the Admin.`
      : 'Your UPI claim was rejected. Open FRIENDS FUND to read the Admin reason.',
    schedule: { at: new Date(Date.now() + 500) },
    extra: { route: '/pay' },
  }] });
}

export async function scheduleWeeklyReminder(weekday: number, hour: number, minute: number, amount: number): Promise<void> {
  if (!(await ensureNotificationPermission())) throw new Error('Allow notifications in Android settings to enable your weekly reminder.');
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

export type ReminderInterval = 1 | 3 | 5;
export async function scheduleAdminWeeklyReminders(interval: ReminderInterval, amount: number): Promise<void> {
  if (!(await ensureNotificationPermission())) throw new Error('Allow notifications in Android settings to enable reminder notifications.');
  await LocalNotifications.cancel({ notifications: Array.from({ length: 13 }, (_, i) => ({ id: ADMIN_REMINDER_BASE_ID + i })) });
  const hours = interval === 1 ? [9,10,11,12,13,14,15,16,17,18,19,20,21] : interval === 3 ? [9,12,15,18,21] : [9,14,19];
  await LocalNotifications.schedule({ notifications: hours.map((hour, index) => ({ id: ADMIN_REMINDER_BASE_ID + index, title: 'FRIENDS FUND · Weekly reminder', body: `Weekly contribution due: ${formatRupees(amount)}. Tap to pay`, schedule: { on: { weekday: 2, hour, minute: 0 }, repeats: true }, extra: { route: '/pay' } })) });
}
export async function cancelAdminWeeklyReminders(): Promise<void> { if (!Capacitor.isNativePlatform()) return; await LocalNotifications.cancel({ notifications: Array.from({ length: 13 }, (_, i) => ({ id: ADMIN_REMINDER_BASE_ID + i })) }); }
