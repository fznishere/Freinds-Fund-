import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  where,
  type Transaction,
} from 'firebase/firestore';
import { COLLECTIONS } from '../constants/config';
import type { UserProfile, WithdrawalMethod, WithdrawalRequest, WithdrawalSetting } from '../types';
import { addAuditToTransaction } from './audit';
import { createNotificationEventRef, queueEventInTransaction } from './notificationEvents';
import { requireDb } from '../firebase';

const db = () => requireDb();
const fromDoc = <T,>(id: string, data: Record<string, unknown>): T => ({ id, ...data }) as T;
const settingRef = (uid: string) => doc(db(), COLLECTIONS.withdrawalSettings, uid);
const requestRef = (id: string) => doc(db(), COLLECTIONS.withdrawalRequests, id);
const cleanAmount = (value: number) => Math.round(value * 100) / 100;

export type WithdrawalFormInput = {
  amount: number;
  method: WithdrawalMethod;
  holderName: string;
  accountNumber?: string;
  confirmAccountNumber?: string;
  ifsc?: string;
  upiId?: string;
};

export function validateWithdrawalInput(input: WithdrawalFormInput, availableBalance: number): void {
  const amount = cleanAmount(Number(input.amount));
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter a withdrawal amount greater than zero.');
  if (amount > cleanAmount(availableBalance)) throw new Error('The withdrawal amount exceeds your available balance.');
  if (!input.holderName.trim() || input.holderName.trim().length > 100) throw new Error('Enter a valid account or UPI holder name.');
  if (input.method === 'bank') {
    const account = input.accountNumber?.trim() ?? '';
    if (!/^[0-9]{6,24}$/.test(account)) throw new Error('Enter a valid bank account number.');
    if (account !== (input.confirmAccountNumber ?? '').trim()) throw new Error('Bank account numbers do not match.');
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test((input.ifsc ?? '').trim().toUpperCase())) throw new Error('Enter a valid IFSC code.');
  } else if (!/^[a-z0-9][a-z0-9._-]{1,98}@[a-z0-9][a-z0-9.-]{1,48}$/.test((input.upiId ?? '').trim().toLowerCase())) {
    throw new Error('Enter a valid UPI ID.');
  }
}

export async function getWithdrawalSetting(uid: string): Promise<WithdrawalSetting | null> {
  const snap = await getDoc(settingRef(uid));
  return snap.exists() ? fromDoc<WithdrawalSetting>(snap.id, snap.data()) : null;
}

export async function listWithdrawalSettings(): Promise<WithdrawalSetting[]> {
  const snap = await getDocs(collection(db(), COLLECTIONS.withdrawalSettings));
  return snap.docs.map((item) => fromDoc<WithdrawalSetting>(item.id, item.data()));
}

export async function setMemberWithdrawableBalance(member: UserProfile, amount: number, reason: string, adminEmail: string): Promise<void> {
  const nextAmount = cleanAmount(Number(amount));
  const cleanReason = reason.trim();
  if (!Number.isFinite(nextAmount) || nextAmount < 0) throw new Error('Withdrawable balance cannot be negative.');
  if (!cleanReason || cleanReason.length > 240) throw new Error('Enter a reason of 1–240 characters for this adjustment.');
  if (!member.uid) throw new Error('This member has not activated an account yet.');
  await runTransaction(db(), async (transaction) => {
    const ref = settingRef(member.uid!);
    const current = await transaction.get(ref);
    const currentData = current.exists() ? current.data() : {};
    const reserved = cleanAmount(Number(currentData.reservedBalance ?? 0));
    transaction.set(ref, {
      memberUid: member.uid,
      memberEmail: member.email,
      memberId: member.memberId,
      availableBalance: nextAmount,
      reservedBalance: reserved,
      updatedAt: serverTimestamp(),
      updatedBy: adminEmail,
    });
    addAuditToTransaction(transaction, adminEmail, 'withdrawal.balance_adjusted', {
      memberUid: member.uid, memberId: member.memberId, memberEmail: member.email,
      previousBalance: cleanAmount(Number(currentData.availableBalance ?? 0)), nextBalance: nextAmount,
      reservedBalance: reserved, reason: cleanReason,
    });
  });
}

function queueMemberEvent(transaction: Transaction, request: WithdrawalRequest, type: string, title: string, body: string): void {
  const eventRef = createNotificationEventRef(db());
  queueEventInTransaction(transaction, eventRef, {
    type, title, body, route: '/withdrawals', recipientRole: 'member', recipientUid: request.memberUid,
    sourcePath: `${COLLECTIONS.withdrawalRequests}/${request.id}`, sourceId: request.id,
  });
}

export async function submitWithdrawalRequest(member: UserProfile, input: WithdrawalFormInput): Promise<string> {
  if (!member.uid) throw new Error('Your account is not linked to a member profile.');
  const amount = cleanAmount(Number(input.amount));
  const available = await getWithdrawalSetting(member.uid);
  validateWithdrawalInput(input, cleanAmount(Number(available?.availableBalance ?? 0)) - cleanAmount(Number(available?.reservedBalance ?? 0)));
  const ref = doc(collection(db(), COLLECTIONS.withdrawalRequests));
  await runTransaction(db(), async (transaction) => {
    const balanceRef = settingRef(member.uid!);
    const balanceSnap = await transaction.get(balanceRef);
    if (!balanceSnap.exists()) throw new Error('Your withdrawable balance has not been configured by the Admin.');
    const balance = balanceSnap.data();
    const availableBalance = cleanAmount(Number(balance.availableBalance ?? 0));
    const reservedBalance = cleanAmount(Number(balance.reservedBalance ?? 0));
    if (amount <= 0 || amount > availableBalance - reservedBalance) throw new Error('Your available balance changed. Refresh and try again.');
    const data: Omit<WithdrawalRequest, 'id'> = {
      memberUid: member.uid!, memberEmail: member.email, memberName: member.fullName, memberId: member.memberId,
      amount, method: input.method, holderName: input.holderName.trim(),
      ...(input.method === 'bank' ? { accountNumber: input.accountNumber!.trim(), ifsc: input.ifsc!.trim().toUpperCase() } : { upiId: input.upiId!.trim().toLowerCase() }),
      status: 'pending', reservedAmount: amount, createdAt: undefined,
    };
    transaction.update(balanceRef, { reservedBalance: reservedBalance + amount, updatedAt: serverTimestamp() });
    transaction.set(ref, { ...data, createdAt: serverTimestamp(), reviewedBy: '', reviewedAt: null, rejectionReason: '', paidAt: null, paidBy: '' });
    const adminEventRef = createNotificationEventRef(db());
    queueEventInTransaction(transaction, adminEventRef, {
      type: 'withdrawal_submitted', title: 'Withdrawal request', body: `${member.fullName} requested ₹${amount.toFixed(2)}.`,
      route: '/withdrawals', recipientRole: 'admin', recipientUid: '', sourcePath: `${COLLECTIONS.withdrawalRequests}/${ref.id}`, sourceId: ref.id,
    });
    addAuditToTransaction(transaction, member.email, 'withdrawal.requested', { requestId: ref.id, memberUid: member.uid, amount, method: input.method });
  });
  return ref.id;
}

export async function listWithdrawalRequests(memberUid: string, isAdmin: boolean): Promise<WithdrawalRequest[]> {
  const ref = collection(db(), COLLECTIONS.withdrawalRequests);
  const snap = await getDocs(isAdmin ? ref : query(ref, where('memberUid', '==', memberUid)));
  return snap.docs.map((item) => fromDoc<WithdrawalRequest>(item.id, item.data())).sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
}

async function transitionPendingRequest(requestId: string, adminEmail: string, action: 'approve' | 'reject', reason = ''): Promise<void> {
  await runTransaction(db(), async (transaction) => {
    const ref = requestRef(requestId);
    const snap = await transaction.get(ref);
    if (!snap.exists()) throw new Error('This withdrawal request no longer exists.');
    const request = snap.data() as unknown as WithdrawalRequest;
    if (request.status !== 'pending') throw new Error(`This request is already ${request.status}.`);
    const balanceRef = settingRef(request.memberUid);
    const balanceSnap = await transaction.get(balanceRef);
    if (!balanceSnap.exists()) throw new Error('The member withdrawal balance was not found.');
    const balance = balanceSnap.data();
    const amount = cleanAmount(Number(request.reservedAmount ?? request.amount));
    const reserved = cleanAmount(Number(balance.reservedBalance ?? 0));
    if (reserved < amount) throw new Error('Reserved balance is inconsistent; review this request manually.');
    if (action === 'approve' && cleanAmount(Number(balance.availableBalance ?? 0)) < amount) throw new Error('The member balance is insufficient for approval.');
    const nextStatus = action === 'approve' ? 'approved' : 'rejected';
    const update: Record<string, unknown> = { status: nextStatus, reviewedBy: adminEmail, reviewedAt: serverTimestamp(), rejectionReason: action === 'reject' ? reason.trim() : '' };
    transaction.update(ref, update);
    transaction.update(balanceRef, { reservedBalance: reserved - amount, ...(action === 'approve' ? { availableBalance: cleanAmount(Number(balance.availableBalance ?? 0)) - amount } : {}), updatedAt: serverTimestamp(), updatedBy: adminEmail });
    if (action === 'approve') transaction.set(doc(db(), COLLECTIONS.withdrawalTransactions, requestId), { requestId, memberUid: request.memberUid, memberEmail: request.memberEmail, amount, method: request.method, approvedBy: adminEmail, approvedAt: serverTimestamp(), createdAt: serverTimestamp() });
    queueMemberEvent(transaction, { ...request, id: requestId }, action === 'approve' ? 'withdrawal_approved' : 'withdrawal_rejected', action === 'approve' ? 'Withdrawal approved' : 'Withdrawal rejected', action === 'approve' ? `Your withdrawal request for ₹${amount.toFixed(2)} was approved. Admin payout is still pending.` : `Your withdrawal request was rejected.${reason.trim() ? ` Reason: ${reason.trim()}` : ''}`);
    addAuditToTransaction(transaction, adminEmail, `withdrawal.${action}d`, { requestId, memberUid: request.memberUid, amount, reason: reason.trim() });
  });
}

export const approveWithdrawal = (requestId: string, adminEmail: string) => transitionPendingRequest(requestId, adminEmail, 'approve');

export async function rejectWithdrawal(requestId: string, adminEmail: string, reason: string): Promise<void> {
  const cleanReason = reason.trim();
  if (cleanReason.length > 240) throw new Error('Keep the rejection reason under 240 characters.');
  await transitionPendingRequest(requestId, adminEmail, 'reject', cleanReason);
}

export async function cancelWithdrawal(requestId: string, member: UserProfile): Promise<void> {
  if (!member.uid) throw new Error('Your account is not linked.');
  await runTransaction(db(), async (transaction) => {
    const ref = requestRef(requestId);
    const snap = await transaction.get(ref);
    if (!snap.exists()) throw new Error('This withdrawal request no longer exists.');
    const request = snap.data() as unknown as WithdrawalRequest;
    if (request.memberUid !== member.uid || request.status !== 'pending') throw new Error('Only your pending requests can be cancelled.');
    const balanceRef = settingRef(member.uid);
    const balanceSnap = await transaction.get(balanceRef);
    const reserved = cleanAmount(Number(balanceSnap.data()?.reservedBalance ?? 0));
    const amount = cleanAmount(Number(request.reservedAmount ?? request.amount));
    if (reserved < amount) throw new Error('Reserved balance is inconsistent; contact the Admin.');
    transaction.update(ref, { status: 'cancelled', reviewedBy: member.email, reviewedAt: serverTimestamp(), rejectionReason: 'Cancelled by member.' });
    transaction.update(balanceRef, { reservedBalance: reserved - amount, updatedAt: serverTimestamp() });
    addAuditToTransaction(transaction, member.email, 'withdrawal.cancelled', { requestId, amount });
  });
}

export async function markWithdrawalPaid(requestId: string, adminEmail: string): Promise<void> {
  await runTransaction(db(), async (transaction) => {
    const ref = requestRef(requestId);
    const snap = await transaction.get(ref);
    if (!snap.exists()) throw new Error('This withdrawal request no longer exists.');
    const request = snap.data() as unknown as WithdrawalRequest;
    if (request.status !== 'approved') throw new Error('Only an approved request can be marked paid.');
    transaction.update(ref, { status: 'paid', paidAt: serverTimestamp(), paidBy: adminEmail });
    queueMemberEvent(transaction, { ...request, id: requestId }, 'withdrawal_paid', 'Withdrawal completed', `Your withdrawal of ₹${Number(request.amount).toFixed(2)} has been marked paid by the Admin.`);
    addAuditToTransaction(transaction, adminEmail, 'withdrawal.paid', { requestId, amount: request.amount, memberUid: request.memberUid });
  });
}
