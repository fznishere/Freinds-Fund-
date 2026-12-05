import { applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app';
import { getMessaging } from 'firebase-admin/messaging';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const app = getApps().length ? getApps()[0] : initializeApp({
  credential: serviceAccount ? cert(JSON.parse(serviceAccount)) : applicationDefault(),
  projectId: process.env.FIREBASE_PROJECT_ID,
});
const db = getFirestore(app);
const messaging = getMessaging(app);
const now = new Date();
const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
const get = (type) => parts.find((part) => part.type === type)?.value ?? '';
const weekday = get('weekday');
const hour = Number(get('hour'));
const minute = Number(get('minute'));
if (weekday !== 'Mon' || minute > 10 || hour < 9 || hour > 21) process.exit(0);
const reminderSnap = await db.doc('ff_settings/reminders').get();
const fundConfigSnap = await db.doc('ff_settings/config').get();
if (!reminderSnap.exists || reminderSnap.data().enabled !== true) process.exit(0);
const settings = reminderSnap.data();
const interval = Number(settings.intervalHours);
if (![1, 3, 5].includes(interval) || (hour - 9) % interval !== 0) process.exit(0);
const localDate = `${get('year')}-${get('month')}-${get('day')}`;
const slotKey = `${localDate}T${String(hour).padStart(2, '0')}:00`;
const jobRef = db.doc(`ff_pushJobs/weekly_${slotKey.replace(/[^A-Za-z0-9_-]/g, '_')}`);
const alreadySent = await db.runTransaction(async (tx) => {
  const prior = await tx.get(jobRef);
  if (prior.exists && prior.data().status === 'sent') return true;
  if (prior.exists && prior.data().status === 'sending' && (prior.data().leaseUntil?.toMillis?.() ?? 0) > Date.now()) return true;
  const claim = {
    kind: 'weekly', slotKey, status: 'sending', leaseUntil: new Date(Date.now() + 10 * 60_000),
    attempts: FieldValue.increment(1), updatedAt: FieldValue.serverTimestamp(),
  };
  if (prior.exists) tx.update(jobRef, claim);
  else tx.create(jobRef, { ...claim, createdAt: FieldValue.serverTimestamp() });
  return false;
});
if (alreadySent) process.exit(0);
try {
  const users = await db.collection('ff_users').get();
  const tokenDocs = users.docs.filter((user) => typeof user.data().fcmToken === 'string' && user.data().fcmToken.length > 0 && user.data().role === 'member' && user.data().status === 'active');
  const memberTokens = tokenDocs.map((user) => user.data().fcmToken);
  for (let start = 0; start < memberTokens.length; start += 500) {
    await messaging.subscribeToTopic(memberTokens.slice(start, start + 500), 'members');
  }
  let targetTokens = memberTokens;
  if (settings.skipPaid === true) {
    const weekKey = localDate;
    const paid = new Set();
    const paidSnap = await db.collection('ff_contributions').where('weekKey', '==', weekKey).get();
    paidSnap.docs.forEach((item) => paid.add(item.data().memberEmail));
    targetTokens = tokenDocs.filter((user) => !paid.has(user.data().email)).map((user) => user.data().fcmToken);
  }
  const message = {
    notification: { title: 'FRIENDS FUND', body: `Weekly contribution of ₹${Number(fundConfigSnap.data()?.WEEKLY_CONTRIBUTION ?? 50)} is due this week. Please pay the Admin.` },
    data: { route: '/contributions', eventId: `weekly:${slotKey}`, slotKey, notificationId: '48200' },
    android: { priority: 'high', collapseKey: `weekly-${slotKey}`, notification: { tag: `weekly-${slotKey}`, channelId: 'weekly-reminders' } },
  };
  let result;
  if (settings.skipPaid !== true && memberTokens.length) {
    result = await messaging.send({ ...message, topic: 'members' });
  } else if (targetTokens.length) {
    const sent = await messaging.sendEachForMulticast({ ...message, tokens: targetTokens });
    result = { messageId: `multicast:${sent.successCount}/${sent.failureCount}` };
  } else result = { messageId: 'no-active-member-tokens' };
  await jobRef.update({ status: 'sent', result: String(result.messageId ?? ''), leaseUntil: FieldValue.delete(), finishedAt: FieldValue.serverTimestamp() });
} catch (error) {
  await jobRef.update({ status: 'failed', leaseUntil: FieldValue.delete(), error: String(error).slice(0, 500), finishedAt: FieldValue.serverTimestamp() });
  throw error;
}
