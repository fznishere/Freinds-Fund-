import { collection, doc, getDocs, query, runTransaction, serverTimestamp, where, type DocumentData } from 'firebase/firestore';
import { COLLECTIONS } from '../constants/config';
import type { UserProfile, WithdrawalMethod, WithdrawalRequest } from '../types';
import { requireDb } from '../firebase';
import { validateUpiId } from '../lib/upi';

const db = () => requireDb();
const fromDoc = (id: string, data: DocumentData): WithdrawalRequest => ({
  id, memberUid: String(data.memberUid ?? ''), memberEmail: String(data.memberEmail ?? ''), memberName: String(data.memberName ?? ''), memberId: String(data.memberId ?? ''),
  amount: Number(data.amount ?? 0), method: data.method === 'bank' ? 'bank' : 'upi', upiId: String(data.upiId ?? ''), accountNumber: String(data.accountNumber ?? ''),
  ifsc: String(data.ifsc ?? ''), accountHolderName: String(data.accountHolderName ?? ''), note: String(data.note ?? ''), status: data.status ?? 'pending',
  rejectionReason: String(data.rejectionReason ?? ''), payoutReference: String(data.payoutReference ?? ''), createdAt: data.createdAt, reviewedAt: data.reviewedAt, reviewedBy: String(data.reviewedBy ?? ''),
});

export interface WithdrawalInput { amount: number; method: WithdrawalMethod; upiId?: string; accountNumber?: string; confirmAccountNumber?: string; ifsc?: string; accountHolderName: string; note?: string; }
export function validateWithdrawalInput(input: WithdrawalInput, availableAmount: number): void {
  if (!Number.isFinite(input.amount) || input.amount <= 0 || Math.round(input.amount * 100) !== input.amount * 100) throw new Error('Enter a valid withdrawal amount.');
  if (input.amount > availableAmount) throw new Error(`Amount exceeds your available withdrawable balance of ₹${availableAmount.toLocaleString('en-IN')}.`);
  const holder = input.accountHolderName.trim();
  if (holder.length < 2 || holder.length > 100) throw new Error('Enter the account holder name.');
  if (input.note && input.note.trim().length > 240) throw new Error('Keep the note within 240 characters.');
  if (input.method === 'upi') {
    const upi = input.upiId?.trim().toLowerCase() ?? '';
    const upiError = validateUpiId(upi);
    if (upiError) throw new Error(upiError);
  } else {
    const account = input.accountNumber?.trim() ?? '';
    if (!/^\d{9,18}$/.test(account) || account !== (input.confirmAccountNumber ?? '').trim()) throw new Error('Enter matching account numbers (9–18 digits).');
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test((input.ifsc ?? '').trim().toUpperCase())) throw new Error('Enter a valid IFSC code.');
  }
}

export async function listWithdrawalRequests(memberUid: string, isAdmin: boolean): Promise<WithdrawalRequest[]> {
  const ref = collection(db(), COLLECTIONS.withdrawalRequests);
  const snap = await getDocs(isAdmin ? ref : query(ref, where('memberUid', '==', memberUid)));
  return snap.docs.map((item) => fromDoc(item.id, item.data())).sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
}

export async function createWithdrawalRequest(profile: UserProfile, input: WithdrawalInput, availableAmount: number): Promise<void> {
  if (!profile.uid || profile.role !== 'member' || profile.status !== 'active') throw new Error('Only an active member can request a withdrawal.');
  validateWithdrawalInput(input, availableAmount);
  const cleanMethod = input.method;
  const ref = doc(collection(db(), COLLECTIONS.withdrawalRequests));
  const adminNotification = doc(collection(db(), COLLECTIONS.adminNotifications));
  await runTransaction(db(), async (transaction) => {
    const existing = await getDocs(query(collection(db(), COLLECTIONS.withdrawalRequests), where('memberUid', '==', profile.uid), where('status', '==', 'pending')));
    if (!existing.empty) throw new Error('You already have one pending withdrawal request.');
    transaction.set(ref, {
      memberUid: profile.uid, memberEmail: profile.email, memberName: profile.fullName, memberId: profile.memberId, amount: input.amount, method: cleanMethod,
      upiId: cleanMethod === 'upi' ? input.upiId!.trim().toLowerCase() : '', accountNumber: cleanMethod === 'bank' ? input.accountNumber!.trim() : '',
      ifsc: cleanMethod === 'bank' ? input.ifsc!.trim().toUpperCase() : '', accountHolderName: input.accountHolderName.trim(), note: input.note?.trim() ?? '',
      status: 'pending', rejectionReason: '', payoutReference: '', createdAt: serverTimestamp(), reviewedAt: null, reviewedBy: '',
    });
    transaction.set(adminNotification, { title: 'Withdrawal Review', body: `${profile.fullName} requested a withdrawal of ₹${input.amount}.`, type: 'withdrawal_review', requestId: ref.id, isRead: false, createdAt: serverTimestamp() });
    transaction.set(doc(collection(db(), COLLECTIONS.notificationEvents)), { eventType: 'withdrawal_submitted', requestId: ref.id, memberUid: profile.uid, memberEmail: profile.email, createdAt: serverTimestamp() });
  });
}

export async function reviewWithdrawalRequest(requestId: string, status: 'approved' | 'rejected' | 'completed', adminEmail: string, rejectionReason = '', payoutReference = ''): Promise<void> {
  if (status === 'rejected' && (!rejectionReason.trim() || rejectionReason.trim().length > 240)) throw new Error('Enter a rejection reason (1–240 characters).');
  await runTransaction(db(), async (transaction) => {
    const requestRef = doc(db(), COLLECTIONS.withdrawalRequests, requestId);
    const requestSnap = await transaction.get(requestRef);
    if (!requestSnap.exists()) throw new Error('Withdrawal request not found.');
    const request = fromDoc(requestSnap.id, requestSnap.data());
    if (request.status !== 'pending') throw new Error('This withdrawal request has already been reviewed.');
    const ledgerRef = doc(db(), COLLECTIONS.withdrawalLedger, requestId);
    if (status === 'approved' || status === 'completed') {
      const ledgerSnap = await transaction.get(ledgerRef);
      if (ledgerSnap.exists()) throw new Error('A withdrawal ledger entry already exists for this request.');
      transaction.set(ledgerRef, { requestId, memberUid: request.memberUid, memberEmail: request.memberEmail, amount: request.amount, payoutReference: payoutReference.trim(), createdAt: serverTimestamp(), createdBy: adminEmail });
    }
    transaction.update(requestRef, { status, rejectionReason: status === 'rejected' ? rejectionReason.trim() : '', payoutReference: payoutReference.trim(), reviewedAt: serverTimestamp(), reviewedBy: adminEmail });
    transaction.set(doc(collection(db(), COLLECTIONS.notifications)), { memberUid: request.memberUid, memberEmail: request.memberEmail, type: `withdrawal_${status}`, requestId, title: status === 'rejected' ? 'Withdrawal rejected' : 'Withdrawal approved', body: status === 'rejected' ? `Your withdrawal was rejected: ${rejectionReason.trim()}` : `Your withdrawal of ₹${request.amount} was approved by the Admin.`, isRead: false, createdAt: serverTimestamp() });
  });
}
