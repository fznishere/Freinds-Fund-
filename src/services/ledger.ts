import {
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  type DocumentReference,
  type Transaction,
  type Unsubscribe,
  where,
} from 'firebase/firestore';
import { COLLECTIONS } from '../constants/config';
import type { FundSettings } from '../constants/config';
import type { ContributionRecord, LedgerTransaction, LoanRecord, PenaltyRecord, UserProfile } from '../types';
import { calculatePenalty, localDateKey } from '../lib/finance';
import { weeklyReversedMarkerId } from '../lib/upi';
import { addAuditToTransaction } from './audit';
import { createNotificationEventRef, queueEventInTransaction } from './notificationEvents';
import { requireDb } from '../firebase';

const db = () => requireDb();
const safeDate = (value: string) => new Date(`${value}T12:00:00`);
const fromDoc = <T,>(id: string, data: Record<string, unknown>): T => ({ id, ...data }) as T;

export async function listTransactions(email: string, isAdmin: boolean): Promise<LedgerTransaction[]> {
  const ref = collection(db(), COLLECTIONS.transactions);
  const snap = await getDocs(isAdmin ? ref : query(ref, where('memberEmail', '==', email)));
  return snap.docs.map((item) => fromDoc<LedgerTransaction>(item.id, item.data())).sort((a, b) => b.date.localeCompare(a.date));
}

export async function listContributions(email: string, isAdmin: boolean): Promise<ContributionRecord[]> {
  const ref = collection(db(), COLLECTIONS.contributions);
  const snap = await getDocs(isAdmin ? ref : query(ref, where('memberEmail', '==', email)));
  return snap.docs.map((item) => fromDoc<ContributionRecord>(item.id, item.data())).sort((a, b) => b.date.localeCompare(a.date));
}

export function subscribeMemberContributions(email: string, onRows: (rows: ContributionRecord[]) => void, onError: (error: Error) => void): Unsubscribe {
  const ref = collection(db(), COLLECTIONS.contributions);
  return onSnapshot(query(ref, where('memberEmail', '==', email)), (snapshot) => {
    onRows(snapshot.docs.map((item) => fromDoc<ContributionRecord>(item.id, item.data())));
  }, onError);
}

export async function listPenalties(email: string, isAdmin: boolean): Promise<PenaltyRecord[]> {
  const ref = collection(db(), COLLECTIONS.penalties);
  const snap = await getDocs(isAdmin ? ref : query(ref, where('memberEmail', '==', email)));
  return snap.docs.map((item) => fromDoc<PenaltyRecord>(item.id, item.data())).sort((a, b) => b.date.localeCompare(a.date));
}

export interface CashEntryInput {
  member: UserProfile;
  type: 'weekly' | 'repayment' | 'penalty';
  amount: number;
  date: string;
  note: string;
  weekKey?: string;
  loanId?: string;
  penaltyId?: string;
}

export function validateCashEntryInput(input: CashEntryInput, settings: FundSettings): void {
  if (!Number.isFinite(input.amount) || input.amount <= 0) throw new Error('Amount must be greater than zero.');
  if (!input.date || !Number.isFinite(safeDate(input.date).getTime())) throw new Error('Choose a valid date the cash was received.');
  if (input.date > localDateKey()) throw new Error('Cash entry date cannot be in the future.');
  if (input.type === 'weekly' && input.amount !== settings.WEEKLY_CONTRIBUTION) {
    throw new Error(`Weekly contribution must be ${settings.WEEKLY_CONTRIBUTION}.`);
  }
  if (input.type === 'weekly' && !input.weekKey) throw new Error('Select the contribution week.');
  if (input.type === 'repayment' && !input.loanId) throw new Error('Choose the active loan for this repayment.');
  if (input.type === 'penalty' && !input.penaltyId) throw new Error('Choose an assessed penalty to record cash against.');
}

export async function applyCashEntryToTransaction(
  transaction: Transaction,
  input: CashEntryInput,
  adminEmail: string,
  settings: FundSettings,
  transactionRef: DocumentReference,
  upi?: { utr: string; claimId?: string },
): Promise<void> {
  validateCashEntryInput(input, settings);
  const firestore = db();
  const contributionRef = input.type === 'weekly'
    ? doc(firestore, COLLECTIONS.contributions, `${input.member.memberId}__${input.weekKey}`)
    : null;
  const loanRef = input.type === 'repayment' && input.loanId ? doc(firestore, COLLECTIONS.loans, input.loanId) : null;
  const loanLockRefs = loanRef ? [
    ...(input.member.uid ? [doc(firestore, COLLECTIONS.loanLocks, input.member.uid)] : []),
    doc(firestore, COLLECTIONS.loanLocks, input.member.email),
  ] : [];
  const penaltyRef = input.type === 'penalty' && input.penaltyId ? doc(firestore, COLLECTIONS.penalties, input.penaltyId) : null;
  const savedDate = Timestamp.fromDate(safeDate(input.date));

  // Read every target before queuing any writes; this helper is shared by cash and UPI approval.
  const contributionSnap = contributionRef ? await transaction.get(contributionRef) : null;
  const loanSnap = loanRef ? await transaction.get(loanRef) : null;
  const loanLockSnaps = loanLockRefs.length ? await Promise.all(loanLockRefs.map((ref) => transaction.get(ref))) : [];
  const penaltySnap = penaltyRef ? await transaction.get(penaltyRef) : null;

  if (contributionSnap?.exists()) throw new Error('This member already has a contribution recorded for that week.');
  let newRemaining: number | null = null;
  if (loanRef) {
    if (!loanSnap?.exists()) throw new Error('The selected active loan was not found.');
    const loan = loanSnap.data() as unknown as LoanRecord;
    if ((loan.borrowerUid !== input.member.uid && loan.borrowerEmail !== input.member.email) || loan.status !== 'active') throw new Error('The selected active loan was not found.');
    const remaining = Number(loan.remainingAmount ?? loan.amount);
    if (input.amount > remaining) throw new Error(`Repayment cannot exceed the outstanding ${remaining}.`);
    newRemaining = remaining - input.amount;
  }
  if (penaltyRef) {
    if (!penaltySnap?.exists()) throw new Error('The assessed penalty was not found.');
    const penalty = penaltySnap.data();
    if (penalty.status === 'paid') throw new Error('This penalty has already been paid.');
    if (penalty.memberEmail !== input.member.email) throw new Error('This penalty belongs to a different member.');
    if (Number(penalty.amount) !== input.amount) throw new Error('Record the full assessed penalty amount.');
  }

  if (contributionRef) {
    transaction.set(contributionRef, {
      memberEmail: input.member.email, memberId: input.member.memberId, memberName: input.member.fullName,
      weekKey: input.weekKey, amount: input.amount, transactionId: transactionRef.id, date: input.date,
      settingsSnapshot: { WEEKLY_CONTRIBUTION: settings.WEEKLY_CONTRIBUTION }, createdAt: serverTimestamp(),
    });
  }
  if (loanRef && newRemaining !== null) {
    if (newRemaining === 0) loanLockSnaps.forEach((lock, index) => { if (lock.exists() && lock.data().loanId === input.loanId) transaction.delete(loanLockRefs[index]); });
    transaction.update(loanRef, {
      remainingAmount: newRemaining,
      status: newRemaining === 0 ? 'closed' : 'active',
      ...(newRemaining === 0 ? { closedAt: savedDate } : {}),
    });
  }
  if (penaltyRef) transaction.update(penaltyRef, { status: 'paid', paidAt: savedDate, transactionId: transactionRef.id });

  transaction.set(transactionRef, {
    memberEmail: input.member.email,
    memberId: input.member.memberId,
    memberName: input.member.fullName,
    type: input.type,
    amount: input.amount,
    date: input.date,
    weekKey: input.weekKey || '',
    note: upi ? `UPI UTR ${upi.utr}${input.note.trim() ? ` · ${input.note.trim()}` : ''}` : input.note.trim(),
    reason: '',
    loanId: input.loanId || '',
    deadlineKey: input.penaltyId || '',
    createdAt: serverTimestamp(),
    createdBy: adminEmail,
    ...(upi ? { method: 'upi', utr: upi.utr, claimId: upi.claimId ?? '' } : {}),
  });
}

export async function recordCashEntry(input: CashEntryInput, adminEmail: string, settings: FundSettings): Promise<string> {
  validateCashEntryInput(input, settings);
  const firestore = db();
  const transactionRef = doc(collection(firestore, COLLECTIONS.transactions));
  await runTransaction(firestore, async (transaction) => {
    await applyCashEntryToTransaction(transaction, input, adminEmail, settings, transactionRef);
    const auditAction = input.type === 'weekly' ? 'cash.weekly'
      : input.type === 'repayment' ? 'cash.repayment' : 'cash.penalty';
    addAuditToTransaction(transaction, adminEmail, auditAction, {
      memberId: input.member.memberId, type: input.type, amount: input.amount, date: input.date,
      weekKey: input.weekKey || '', loanId: input.loanId || '', penaltyId: input.penaltyId || '',
    });
  });
  return transactionRef.id;
}

export async function reverseWeeklyContribution(
  contribution: ContributionRecord,
  reason: string,
  adminEmail: string,
): Promise<string> {
  const cleanReason = reason.trim();
  if (!cleanReason) throw new Error('Enter a reason for marking this contribution unpaid.');
  if (cleanReason.length > 240) throw new Error('Keep the reversal reason under 240 characters.');
  const firestore = db();
  const contributionRef = doc(firestore, COLLECTIONS.contributions, contribution.id);
  const originalRef = doc(firestore, COLLECTIONS.transactions, contribution.transactionId);
  const lockRef = doc(firestore, COLLECTIONS.reversalLocks, contribution.transactionId);
  const reversedTargetRef = doc(firestore, COLLECTIONS.reversalLocks, weeklyReversedMarkerId(contribution.memberId, contribution.weekKey));
  const reversalRef = doc(collection(firestore, COLLECTIONS.transactions));
  await runTransaction(firestore, async (transaction) => {
    const [contributionSnap, originalSnap, lockSnap] = await Promise.all([
      transaction.get(contributionRef), transaction.get(originalRef), transaction.get(lockRef),
    ]);
    if (!contributionSnap.exists() || !originalSnap.exists()) throw new Error('The original weekly entry is no longer available. Refresh the list.');
    if (lockSnap.exists()) throw new Error('This weekly entry has already been reversed.');
    const original = originalSnap.data();
    if (original.type !== 'weekly' || original.memberEmail !== contribution.memberEmail
      || Number(original.amount) !== Number(contribution.amount)
      || (original.weekKey && original.weekKey !== contribution.weekKey)) {
      throw new Error('The selected entry does not match this member’s weekly contribution.');
    }
    const reversedTargetSnap = await transaction.get(reversedTargetRef);
    const date = localDateKey();
    transaction.set(lockRef, {
      originalTransactionId: originalSnap.id,
      reversalTransactionId: reversalRef.id,
      memberEmail: contribution.memberEmail,
      weekKey: contribution.weekKey,
      amount: contribution.amount,
      createdAt: serverTimestamp(),
    });
    if (!reversedTargetSnap.exists()) transaction.set(reversedTargetRef, {
      kind: 'weeklyTarget', memberId: contribution.memberId, weekKey: contribution.weekKey,
      memberEmail: contribution.memberEmail, originalTransactionId: originalSnap.id,
      reversalTransactionId: reversalRef.id, createdAt: serverTimestamp(),
    });
    transaction.set(reversalRef, {
      memberEmail: contribution.memberEmail,
      memberId: contribution.memberId,
      memberName: contribution.memberName,
      type: 'reversal',
      amount: contribution.amount,
      date,
      weekKey: contribution.weekKey,
      note: `Weekly contribution marked unpaid for week of ${contribution.weekKey}`,
      reason: cleanReason,
      reversalOf: originalSnap.id,
      createdAt: serverTimestamp(),
      createdBy: adminEmail,
    });
    transaction.delete(contributionRef);
    addAuditToTransaction(transaction, adminEmail, 'cash.weekly_reversed', {
      memberId: contribution.memberId, originalTransactionId: originalSnap.id,
      reversalTransactionId: reversalRef.id, amount: contribution.amount,
      weekKey: contribution.weekKey, reason: cleanReason,
    });
  });
  return reversalRef.id;
}

export async function applyLatePenalty(loan: LoanRecord, settings: FundSettings, adminEmail: string, now = new Date()): Promise<PenaltyRecord> {
  if (!loan.dueAt || loan.status !== 'active') throw new Error('Only a funded active loan has a penalty deadline.');
  const dueAt = loan.dueAt.toDate();
  if (dueAt.getTime() >= now.getTime()) throw new Error('This loan has not passed its deadline.');
  const deadlineKey = `${loan.id}__${loan.dueAt.toMillis()}`;
  const penaltyRef = doc(db(), COLLECTIONS.penalties, deadlineKey);
  const firestore = db();
  const memberQueries = [];
  if (loan.borrowerUid) memberQueries.push(getDocs(query(collection(firestore, COLLECTIONS.loans), where('borrowerUid', '==', loan.borrowerUid))));
  if (loan.borrowerEmail) memberQueries.push(getDocs(query(collection(firestore, COLLECTIONS.loans), where('borrowerEmail', '==', loan.borrowerEmail))));
  const memberLoanSnapshots = await Promise.all(memberQueries);
  const memberLoanDocs = new Map(memberLoanSnapshots.flatMap((snapshot) => snapshot.docs).map((item) => [item.id, item]));
  const priorMisses = Array.from(memberLoanDocs.values()).filter((item) => {
    const other = item.data();
    if (!(other.dueAt instanceof Timestamp) || !(other.fundedAt instanceof Timestamp)
      || other.dueAt.toMillis() >= loan.dueAt!.toMillis()) return false;
    if (other.closedAt instanceof Timestamp) return other.closedAt.toMillis() > other.dueAt.toMillis();
    return other.status === 'active' && other.dueAt.toMillis() < now.getTime();
  }).length;
  let memberEmail = loan.borrowerEmail ?? '';
  let memberId = loan.borrowerId ?? '';
  if ((!memberEmail || !memberId) && loan.borrowerUid) {
    const borrower = await getDocs(query(collection(firestore, COLLECTIONS.users), where('uid', '==', loan.borrowerUid)));
    if (!borrower.empty) { memberEmail = String(borrower.docs[0].data().email ?? ''); memberId = String(borrower.docs[0].data().memberId ?? ''); }
  }
  if (!memberEmail || !memberId) throw new Error('The borrower profile is unavailable for penalty recording.');
  const result = calculatePenalty(priorMisses, settings.PENALTY_FIRST, settings.PENALTY_STEP);
  const record: Omit<PenaltyRecord, 'id'> = {
    loanId: loan.id,
    deadlineKey,
    memberUid: loan.borrowerUid ?? '',
    memberEmail,
    memberId,
    amount: result.amount,
    delayNumber: result.delayNumber,
    reason: `This is the member’s ${result.delayNumber}${result.delayNumber === 1 ? 'st' : result.delayNumber === 2 ? 'nd' : result.delayNumber === 3 ? 'rd' : 'th'} delay`,
    date: localDateKey(now),
  };
  const eventRef = createNotificationEventRef(firestore);
  await runTransaction(db(), async (transaction) => {
    const existing = await transaction.get(penaltyRef);
    if (existing.exists()) throw new Error('This deadline has already been penalized.');
    transaction.set(penaltyRef, {
      ...record, status: 'due', createdAt: serverTimestamp(),
      settingsSnapshot: { PENALTY_FIRST: settings.PENALTY_FIRST, PENALTY_STEP: settings.PENALTY_STEP },
    });
    if (loan.borrowerUid) queueEventInTransaction(transaction, eventRef, {
      type: 'penalty_recorded', title: 'Penalty recorded', body: `A penalty of ${new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(result.amount)} was recorded.`,
      route: '/transactions', recipientRole: 'member', recipientUid: loan.borrowerUid,
      sourcePath: `ff_penalties/${deadlineKey}`, sourceId: deadlineKey,
    });
    addAuditToTransaction(transaction, adminEmail, 'penalty.applied', { loanId: loan.id, deadlineKey, amount: result.amount, delayNumber: result.delayNumber });
  });
  return { ...record, id: deadlineKey };
}

export async function getOutstandingPenalties(email: string): Promise<PenaltyRecord[]> {
  const penalties = await listPenalties(email, false);
  return penalties.filter((penalty) => (penalty as PenaltyRecord & { status?: string }).status !== 'paid');
}
