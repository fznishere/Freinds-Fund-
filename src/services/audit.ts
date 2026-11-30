import { collection, doc, serverTimestamp, type WriteBatch, type Transaction } from 'firebase/firestore';
import { COLLECTIONS } from '../constants/config';
import { requireDb } from '../firebase';

export function addAuditToBatch(batch: WriteBatch, actorEmail: string, action: string, details: Record<string, unknown>): void {
  const ref = doc(collection(requireDb(), COLLECTIONS.auditLog));
  batch.set(ref, { actorEmail, action, details, createdAt: serverTimestamp() });
}

export function addAuditToTransaction(transaction: Transaction, actorEmail: string, action: string, details: Record<string, unknown>): void {
  const ref = doc(collection(requireDb(), COLLECTIONS.auditLog));
  transaction.set(ref, { actorEmail, action, details, createdAt: serverTimestamp() });
}
