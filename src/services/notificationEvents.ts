import { collection, doc, type Firestore, type DocumentReference, type Transaction, type WriteBatch } from 'firebase/firestore';

export type NotificationEventInput = {
  type: string;
  title: string;
  body: string;
  route: string;
  recipientRole: 'admin' | 'member';
  recipientUid: string;
  sourcePath: string;
  sourceId: string;
};

export function createNotificationEventRef(db: Firestore): DocumentReference {
  return doc(collection(db, 'ff_notificationEvents'));
}

export function notificationEventData(input: NotificationEventInput) {
  return { ...input, notified: false, createdAt: new Date() };
}

export function queueEventInBatch(batch: WriteBatch, ref: DocumentReference, input: NotificationEventInput): void {
  batch.set(ref, notificationEventData(input));
}

export function queueEventInTransaction(transaction: Transaction, ref: DocumentReference, input: NotificationEventInput): void {
  transaction.set(ref, notificationEventData(input));
}
