import { applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { FieldValue } from 'firebase-admin/firestore';
import { getFirestore } from 'firebase-admin/firestore';

const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const app = getApps().length ? getApps()[0] : initializeApp({ credential: serviceAccount ? cert(JSON.parse(serviceAccount)) : applicationDefault(), projectId: process.env.FIREBASE_PROJECT_ID });
const db = getFirestore(app);
const messaging = getMessaging(app);
const events = await db.collection('ff_notificationEvents').where('notified', '==', false).limit(100).get();
for (const event of events.docs) {
  const ref = event.ref;
  const claimed = await db.runTransaction(async (tx) => {
    const fresh = await tx.get(ref);
    if (!fresh.exists || fresh.data().notified === true) return false;
    const until = fresh.data().processingUntil?.toMillis?.() ?? 0;
    if (until > Date.now()) return false;
    tx.update(ref, { processingUntil: new Date(Date.now() + 4 * 60_000), attempts: FieldValue.increment(1) });
    return true;
  });
  if (!claimed) continue;
  try {
    const data = event.data();
    const users = data.recipientRole === 'admin'
      ? await db.collection('ff_users').where('role', '==', 'admin').where('status', '==', 'active').get()
      : await db.collection('ff_users').where('uid', '==', data.recipientUid).where('status', '==', 'active').get();
    const tokens = [...new Set(users.docs.map((user) => user.data().fcmToken).filter((token) => typeof token === 'string' && token.length > 0))];
    if (!tokens.length) { await ref.update({ processingUntil: FieldValue.delete(), lastError: 'No registered device token', notified: false }); continue; }
    let succeeded = false;
    for (let start = 0; start < tokens.length; start += 500) {
      const response = await messaging.sendEachForMulticast({
        tokens: tokens.slice(start, start + 500), notification: { title: String(data.title), body: String(data.body) },
        data: { eventId: event.id, route: String(data.route), notificationId: String(event.id) },
        android: { priority: 'high', collapseKey: `event-${event.id}`, notification: { tag: `event-${event.id}`, channelId: 'weekly-reminders' } },
      });
      succeeded ||= response.successCount > 0;
    }
    if (succeeded) await ref.update({ notified: true, notifiedAt: FieldValue.serverTimestamp(), processingUntil: FieldValue.delete(), lastError: FieldValue.delete() });
    else await ref.update({ processingUntil: FieldValue.delete(), lastError: 'FCM did not accept any device token' });
  } catch (error) {
    await ref.update({ processingUntil: FieldValue.delete(), lastError: String(error).slice(0, 500) });
    console.error(`Event ${event.id} failed:`, error);
  }
}
