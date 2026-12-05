import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { PaymentClaimStatus } from '../types';
import { buildNextMondayReminderSlots, WEEKLY_REMINDER_FIRST_ID } from '../lib/reminderSchedule';

const ADMIN_CLAIM_NOTIFICATION_ID = 48101;
const MEMBER_STATUS_NOTIFICATION_ID = 48102;
const WEEKLY_REMINDER_NOTIFICATION_ID = 48103;
const WEEKLY_CHANNEL = 'weekly-reminders';
const WEEKLY_SLOT_COUNT = 13 * 4;
let exactAlarmPromptAttempted = false;

export async function ensureNotificationPermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try { return (await LocalNotifications.checkPermissions()).display === 'granted'; }
  catch { return false; }
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  let permission = await LocalNotifications.checkPermissions();
  if (permission.display !== 'granted') permission = await LocalNotifications.requestPermissions();
  return permission.display === 'granted';
}

export async function getExactAlarmPermission(): Promise<string> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return 'not-applicable';
  try { return (await LocalNotifications.checkExactNotificationSetting()).exact_alarm; }
  catch { return 'denied'; }
}

export async function requestExactAlarmPermission(): Promise<string> {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') return 'not-applicable';
  let state = await getExactAlarmPermission();
  if (state !== 'granted' && !exactAlarmPromptAttempted) {
    exactAlarmPromptAttempted = true;
    try { state = (await LocalNotifications.changeExactNotificationSetting()).exact_alarm; } catch { /* user can enable in Android settings */ }
  }
  return state;
}

async function ensureChannel(): Promise<void> {
  if (Capacitor.getPlatform() !== 'android') return;
  await LocalNotifications.createChannel({
    id: WEEKLY_CHANNEL, name: 'Weekly reminders', description: 'FRIENDS FUND weekly contribution reminders',
    importance: 5, sound: 'default', vibration: true,
  });
}

export async function showLocalNotification(input: { id: number; title: string; body: string; route: string; tag?: string }): Promise<void> {
  if (!(await ensureNotificationPermission())) return;
  await LocalNotifications.schedule({ notifications: [{
    id: input.id, title: input.title, body: input.body, schedule: { at: new Date(Date.now() + 200) },
    extra: { route: input.route }, channelId: WEEKLY_CHANNEL, ...(input.tag ? { tag: input.tag } : {}),
  }] });
}

export async function notifyAdminOfPendingClaims(count: number): Promise<void> {
  if (count <= 0) return;
  await showLocalNotification({ id: ADMIN_CLAIM_NOTIFICATION_ID, title: 'FRIENDS FUND · UPI payment request', body: `${count} new payment request${count === 1 ? '' : 's'} need Admin review.`, route: '/upi-review' });
}

export async function notifyMemberClaimStatus(status: PaymentClaimStatus, amount: number): Promise<void> {
  if (status === 'pending') return;
  await showLocalNotification({
    id: MEMBER_STATUS_NOTIFICATION_ID,
    title: status === 'approved' ? 'UPI claim approved' : 'UPI claim needs attention',
    body: status === 'approved' ? `Your ${formatRupees(amount)} claim was approved by the Admin.` : 'Your UPI claim was rejected. Open FRIENDS FUND to read the Admin reason.',
    route: '/pay',
  });
}

export async function scheduleWeeklyReminder(weekday: number, hour: number, minute: number, amount: number): Promise<void> {
  if (!(await ensureNotificationPermission())) throw new Error('Allow notifications in Android settings to enable your weekly reminder.');
  await LocalNotifications.cancel({ notifications: [{ id: WEEKLY_REMINDER_NOTIFICATION_ID }] });
  await LocalNotifications.schedule({ notifications: [{
    id: WEEKLY_REMINDER_NOTIFICATION_ID, title: 'FRIENDS FUND · Weekly reminder',
    body: `Weekly contribution due: ${formatRupees(amount)}. Tap to pay`,
    schedule: { on: { weekday, hour, minute }, repeats: true }, extra: { route: '/pay' }, channelId: WEEKLY_CHANNEL,
  }] });
}

export async function cancelWeeklyReminder(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await LocalNotifications.cancel({ notifications: [{ id: WEEKLY_REMINDER_NOTIFICATION_ID }] });
}

export async function scheduleAdminWeeklyReminders(intervalHours: 1 | 3 | 5, amount: number, skipCurrentLocalWeek = false): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  if (!(await ensureNotificationPermission())) throw new Error('Allow notifications in Android settings to enable weekly reminders.');
  const exact = await requestExactAlarmPermission();
  if (exact === 'denied') throw new Error('Enable exact alarms in Android settings to schedule weekly reminders reliably.');
  await ensureChannel();
  await cancelAdminWeeklyReminders();
  const slots = buildNextMondayReminderSlots(intervalHours, new Date(), 4, skipCurrentLocalWeek);
  if (!slots.length) return;
  await LocalNotifications.schedule({ notifications: slots.map((slot) => ({
    id: slot.id, title: 'FRIENDS FUND',
    body: `Weekly contribution of ${formatRupees(amount)} is due this week. Please pay the Admin.`,
    schedule: { at: slot.at, allowWhileIdle: true }, channelId: WEEKLY_CHANNEL,
    extra: { route: '/contributions', slotKey: localSlotKey(slot.at) },
    tag: `weekly-${localSlotKey(slot.at)}`,
  })) });
}

export async function cancelAdminWeeklyReminders(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await LocalNotifications.cancel({ notifications: Array.from({ length: WEEKLY_SLOT_COUNT }, (_, index) => ({ id: WEEKLY_REMINDER_FIRST_ID + index })) });
}

export async function getLocalNotificationDiagnostics(): Promise<{ permission: string; exactAlarm: string; scheduled: Array<{ id: number; at: Date }> }> {
  const permission = Capacitor.isNativePlatform() ? (await LocalNotifications.checkPermissions()).display : 'not-applicable';
  const exactAlarm = await getExactAlarmPermission();
  const pending = Capacitor.isNativePlatform() ? await LocalNotifications.getPending() : { notifications: [] };
  const scheduled = pending.notifications
    .filter((notification) => notification.id >= WEEKLY_REMINDER_FIRST_ID && notification.id < WEEKLY_REMINDER_FIRST_ID + WEEKLY_SLOT_COUNT)
    .map((notification) => ({ id: notification.id, at: new Date(notification.schedule?.at ?? 0) }))
    .filter((notification) => Number.isFinite(notification.at.getTime()))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  return { permission, exactAlarm, scheduled };
}

export async function sendTestNotification(delayMs = 200): Promise<void> {
  if (!(await ensureNotificationPermission())) throw new Error('Notification permission is not granted.');
  await LocalNotifications.schedule({ notifications: [{
    id: 48999, title: 'FRIENDS FUND test', body: 'Your local notification is working.',
    schedule: { at: new Date(Date.now() + delayMs) }, channelId: WEEKLY_CHANNEL, extra: { route: '/diagnostics' },
  }] });
}

function formatRupees(amount: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(amount);
}

function localSlotKey(value: Date): string {
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}T${pad(value.getHours())}:00`;
}
