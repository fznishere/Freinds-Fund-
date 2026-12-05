import { doc, getDoc, onSnapshot, serverTimestamp, setDoc, type Unsubscribe } from 'firebase/firestore';
import { COLLECTIONS } from '../constants/config';
import { requireDb } from '../firebase';

export interface AdminReminderSettings {
  enabled: boolean;
  intervalHours: 1 | 3 | 5;
  startHour: 9;
  endHour: 21;
  weekday: 1;
  skipPaid: boolean;
  updatedAt?: unknown;
}

export const DEFAULT_ADMIN_REMINDERS: AdminReminderSettings = {
  enabled: false, intervalHours: 3, startHour: 9, endHour: 21, weekday: 1, skipPaid: false,
};
const reminderRef = () => doc(requireDb(), COLLECTIONS.settings, 'reminders');

export async function loadAdminReminders(): Promise<AdminReminderSettings> {
  const snap = await getDoc(reminderRef());
  return snap.exists() ? { ...DEFAULT_ADMIN_REMINDERS, ...snap.data() } as AdminReminderSettings : DEFAULT_ADMIN_REMINDERS;
}

export function subscribeAdminReminders(onValue: (value: AdminReminderSettings) => void, onError: (error: Error) => void): Unsubscribe {
  return onSnapshot(reminderRef(), (snap) => onValue(snap.exists() ? { ...DEFAULT_ADMIN_REMINDERS, ...snap.data() } as AdminReminderSettings : DEFAULT_ADMIN_REMINDERS), onError);
}

export async function saveAdminReminders(input: AdminReminderSettings): Promise<void> {
  if (![1, 3, 5].includes(input.intervalHours) || input.weekday !== 1 || input.startHour !== 9 || input.endHour !== 21) {
    throw new Error('Reminder settings are invalid.');
  }
  await setDoc(reminderRef(), { ...input, updatedAt: serverTimestamp() });
}

export function reminderTimes(intervalHours: 1 | 3 | 5): string[] {
  const times: string[] = [];
  for (let hour = 9; hour <= 21; hour += intervalHours) {
    times.push(new Date(2000, 0, 1, hour).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }));
  }
  return times;
}
