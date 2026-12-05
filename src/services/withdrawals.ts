import { collection, doc, getDocs, query, runTransaction, serverTimestamp, where, writeBatch } from 'firebase/firestore';
import { COLLECTIONS } from '../constants/config';
import type { UserProfile, WithdrawalRequest } from '../types';
import { calculateMemberWithdrawableBalance } from '../lib/finance';
import { requireDb } from '../firebase';
import { listLoans } from './loans';
import { listTransactions } from './ledger';
import { addAuditToTransaction } from './audit';

const db = () => requireDb();
const decode = (id: string, data: Record<string, unknown>) => ({ id, ...data }) as WithdrawalRequest;

export async function getWithdrawalOverview(profile: UserProfile): Promise<{ balance: number; requests: WithdrawalRequest[] }> {
  const firestore = db();
  const [ledger, loans, requestRows] = await Promise.all([
    listTransactions(profile.email, false), listLoans(profile.email, false, profile.uid ?? undefined),
    getDocs(query(collection(firestore, COLLECTIONS.withdrawalRequests), where('memberUid', '==', profile.uid))),
  ]);
  const requests = requestRows.docs.map((row) => decode(row.id, row.data()));
  return { balance: calculateMemberWithdrawableBalance(ledger, requests, loans), requests };
}

export async function listWithdrawalRequests(isAdmin: boolean, uid = ''): Promise<WithdrawalRequest[]> {
  const ref = collection(db(), COLLECTIONS.withdrawalRequests);
  const snap = await getDocs(isAdmin ? ref : query(ref, where('memberUid', '==', uid)));
  return snap.docs.map((row) => decode(row.id, row.data())).sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
}

export async function createWithdrawalRequest(profile: UserProfile, input: {
  amount: number; payoutMethod: 'upi' | 'bank'; payoutName: string; payoutAddress: string; reason: string;
}): Promise<void> {
  if (!profile.uid || profile.role !== 'member' || profile.status !== 'active') throw new Error('Only an active member can request a withdrawal.');
  const { balance, requests } = await getWithdrawalOverview(profile);
  if (requests.some((row) => row.status === 'pending')) throw new Error('You already have a pending withdrawal request.');
  if (!Number.isFinite(input.amount) || input.amount <= 0 || input.amount > balance) throw new Error(`Enter an amount up to the available balance of ₹${balance}.`);
  const name = input.payoutName.trim(), address = input.payoutAddress.trim(), reason = input.reason.trim();
  if (name.length < 2 || name.length > 100 || address.length < 3 || address.length > 180 || reason.length < 4 || reason.length > 240) throw new Error('Check the payout name, account/UPI details, and reason.');
  if (input.payoutMethod === 'upi' && !/^[A-Za-z0-9._-]{2,100}@[A-Za-z0-9.-]{2,50}$/.test(address)) throw new Error('Enter a valid UPI ID.');
  const firestore = db(); const requestRef = doc(collection(firestore, COLLECTIONS.withdrawalRequests));
  const lockRef = doc(firestore, COLLECTIONS.withdrawalLocks, profile.uid);
  const eventRef = doc(firestore, COLLECTIONS.notifications, requestRef.id);
  const batch = writeBatch(firestore);
  batch.set(requestRef, {
    memberUid: profile.uid, memberEmail: profile.email, memberId: profile.memberId, memberName: profile.fullName,
    amount: input.amount, payoutMethod: input.payoutMethod, payoutName: name, payoutAddress: address, reason,
    status: 'pending', createdAt: serverTimestamp(), reviewedAt: null, reviewedBy: '', payoutReference: '', rejectReason: '',
  });
  batch.set(lockRef, { requestId: requestRef.id, memberUid: profile.uid, createdAt: serverTimestamp() });
  batch.set(eventRef, { type: 'withdrawal_requested', memberUid: profile.uid, memberEmail: profile.email, requestId: requestRef.id, status: 'pending', createdAt: serverTimestamp() });
  await batch.commit();
}

export async function reviewWithdrawalRequest(request: WithdrawalRequest, decision: 'approved' | 'rejected', adminEmail: string, referenceOrReason: string): Promise<void> {
  const note = referenceOrReason.trim();
  if (!note || note.length > 240) throw new Error('Enter a payout reference or rejection reason (1–240 characters).');
  if (decision === 'approved') {
    const profile: UserProfile = { id: request.memberEmail, email: request.memberEmail, uid: request.memberUid, memberId: request.memberId, fullName: request.memberName, phone: '', username: '', joinedAt: '', role: 'member', status: 'active' };
    const availableBeforeRequest = (await getWithdrawalOverview(profile)).balance + request.amount;
    if (request.amount > availableBeforeRequest) throw new Error('The member’s eligible balance has changed. Refresh the request before approving.');
  }
  const firestore = db(); const requestRef = doc(firestore, COLLECTIONS.withdrawalRequests, request.id);
  const lockRef = doc(firestore, COLLECTIONS.withdrawalLocks, request.memberUid);
  const ledgerRef = doc(firestore, COLLECTIONS.transactions, `withdrawal__${request.id}`);
  const notificationRef = doc(firestore, COLLECTIONS.notifications, `${request.id}_decision`);
  await runTransaction(firestore, async (tx) => {
    const [saved, lock] = await Promise.all([tx.get(requestRef), tx.get(lockRef)]);
    if (!saved.exists() || saved.data().status !== 'pending' || !lock.exists() || lock.data().requestId !== request.id) throw new Error('This request is no longer pending. Refresh the list.');
    if (decision === 'approved') {
      tx.set(ledgerRef, {
        memberEmail: request.memberEmail, memberId: request.memberId, memberName: request.memberName,
        type: 'withdrawal', amount: request.amount, date: new Date().toISOString().slice(0, 10),
        weekKey: '', note: `Withdrawal payout - ${note}`, reason: request.reason, loanId: '', deadlineKey: '',
        createdAt: serverTimestamp(), createdBy: adminEmail, withdrawalRequestId: request.id,
      });
    }
    tx.update(requestRef, { status: decision, reviewedAt: serverTimestamp(), reviewedBy: adminEmail, payoutReference: decision === 'approved' ? note : '', rejectReason: decision === 'rejected' ? note : '' });
    tx.delete(lockRef);
    tx.set(notificationRef, { type: 'withdrawal_decision', memberUid: request.memberUid, memberEmail: request.memberEmail, requestId: request.id, status: decision, createdAt: serverTimestamp() });
    addAuditToTransaction(tx, adminEmail, `withdrawal.${decision}`, { requestId: request.id, memberId: request.memberId, amount: request.amount, reference: decision === 'approved' ? note : '' });
  });
}
