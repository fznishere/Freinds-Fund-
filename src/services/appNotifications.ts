import { Capacitor } from '@capacitor/core';
import { PushNotifications, type PushNotificationSchema } from '@capacitor/push-notifications';
import { collection, doc, onSnapshot, query, serverTimestamp, updateDoc, where, type Unsubscribe } from 'firebase/firestore';
import { requireDb } from '../firebase';
import type { UserProfile } from '../types';
import { requestNotificationPermission, showLocalNotification } from './localNotifications';
import { isPushConfigured } from './deviceDiagnostics';

const seenIds = new Set<string>();
const STORAGE_KEY = 'friends-fund-notification-seen';
function hydrateSeen(): void {
  if (seenIds.size) return;
  try { (JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]') as string[]).forEach((id) => seenIds.add(id)); } catch { /* Ignore stale local state. */ }
}
function markSeen(id: string): boolean {
  hydrateSeen();
  if (!id || seenIds.has(id)) return false;
  seenIds.add(id);
  const values = Array.from(seenIds).slice(-200);
  seenIds.clear(); values.forEach((value) => seenIds.add(value));
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(values)); } catch { /* Private storage may be disabled. */ }
  return true;
}
function localId(key: string): number {
  let hash = 2166136261;
  for (const char of key) { hash ^= char.charCodeAt(0); hash = Math.imul(hash, 16777619); }
  return 49000 + (hash >>> 0) % 100000000;
}

export async function enablePushNotifications(profile: UserProfile): Promise<{ granted: boolean; tokenSaved: boolean }> {
  // This function must NEVER throw or close the app, whatever the device or build state is.
  try {
    if (!Capacitor.isNativePlatform() || !profile.email) return { granted: false, tokenSaved: false };
    // 1) Ask for the Android notification permission through the local-notification plugin.
    //    This does not touch Firebase, so it is safe even when the APK has no google-services.json.
    const granted = await requestNotificationPermission();
    if (!granted) return { granted: false, tokenSaved: false };
    // 2) Register for FCM only when this APK was built with google-services.json.
    //    Without it PushNotifications.register() crashes the whole app at native level.
    if (!(await isPushConfigured())) return { granted: true, tokenSaved: false };
    let registration: Promise<Awaited<ReturnType<typeof PushNotifications.addListener>>> | null = null;
    let failure: Promise<Awaited<ReturnType<typeof PushNotifications.addListener>>> | null = null;
    const tokenPromise = new Promise<string>((resolve, reject) => {
      let done = false;
      const finish = (fn: () => void) => { if (done) return; done = true; window.clearTimeout(timeout); void registration?.then((listener) => listener.remove()); void failure?.then((listener) => listener.remove()); fn(); };
      const timeout = window.setTimeout(() => finish(() => reject(new Error('FCM registration timed out.'))), 15000);
      registration = PushNotifications.addListener('registration', ({ value }) => finish(() => resolve(value)));
      failure = PushNotifications.addListener('registrationError', () => finish(() => reject(new Error('FCM registration failed.'))));
      void PushNotifications.register().catch((error) => finish(() => reject(error instanceof Error ? error : new Error('FCM registration failed.'))));
    });
    try {
      const token = await tokenPromise;
      await updateDoc(doc(requireDb(), 'ff_users', profile.email), { fcmToken: token, fcmTokenUpdatedAt: serverTimestamp() });
      return { granted: true, tokenSaved: true };
    } catch { return { granted: true, tokenSaved: false }; }
  } catch { return { granted: false, tokenSaved: false }; }
}

export async function getPushPermission(): Promise<string> {
  if (!Capacitor.isNativePlatform()) return 'not-applicable';
  try { return (await PushNotifications.checkPermissions()).receive; } catch { return 'unknown'; }
}

export function watchNotificationEvents(profile: UserProfile, onError: (error: Error) => void): Unsubscribe {
  if (!Capacitor.isNativePlatform() || !profile.uid) return () => undefined;
  const events = collection(requireDb(), 'ff_notificationEvents');
  const source = profile.role === 'admin' ? query(events, where('recipientRole', '==', 'admin')) : query(events, where('recipientUid', '==', profile.uid));
  let firstSnapshot = true;
  return onSnapshot(source, (snapshot) => {
    if (firstSnapshot) { firstSnapshot = false; return; }
    snapshot.docChanges().filter((change) => change.type === 'added').forEach(({ doc: item }) => {
      const data = item.data();
      if (!markSeen(item.id)) return;
      void showLocalNotification({ id: localId(item.id), title: String(data.title || 'FRIENDS FUND'), body: String(data.body || 'You have an update.'), route: String(data.route || '/dashboard'), tag: `event-${item.id}` }).catch(() => undefined);
    });
  }, onError);
}

export async function attachPushActionHandlers(): Promise<() => void> {
  if (!Capacitor.isNativePlatform()) return () => undefined;
  const received = await PushNotifications.addListener('pushNotificationReceived', (notification: PushNotificationSchema) => {
    const eventId = String(notification.data?.eventId || '');
    if (eventId && !markSeen(eventId)) return;
    const route = String(notification.data?.route || '/dashboard');
    const id = eventId ? localId(eventId) : localId(`${notification.title}-${notification.body}`);
    void showLocalNotification({ id, title: notification.title || 'FRIENDS FUND', body: notification.body || 'You have an update.', route, ...(eventId ? { tag: `event-${eventId}` } : {}) }).catch(() => undefined);
  });
  const action = await PushNotifications.addListener('pushNotificationActionPerformed', ({ notification }) => {
    const route = String(notification.data?.route || '/dashboard');
    if (route.startsWith('/')) window.location.hash = `#${route}`;
  });
  return () => { void received.remove(); void action.remove(); };
}
