import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  where,
} from 'firebase/firestore';
import { COLLECTIONS } from '../constants/config';
import type { FundSettings } from '../constants/config';
import type { LoanRecord, MemberDirectoryEntry, UserProfile } from '../types';
import { validateLoanInput } from '../lib/validation';
import { addAuditToTransaction } from './audit';
import { requireDb } from '../firebase';
import { createNotificationEventRef, queueEventInTransaction } from './notificationEvents';

const db = () => requireDb();
const fromDoc = (id: string, data: Record<string, unknown>): LoanRecord => ({ id, ...data }) as LoanRecord;

export function effectiveLoanStatus(loan: LoanRecord): 'pending_witnesses' | 'approved' | 'rejected' | 'active' | 'closed' {
  if (loan.status === 'active' || loan.status === 'closed') return loan.status;
  const witnessKeys = loan.witnessUids?.length ? loan.witnessUids : (loan.witnessEmails ?? []);
  const decisions = witnessKeys.map((key) => loan.witnessDecisions?.[key] ?? 'pending');
  if (decisions.includes('rejected')) return 'rejected';
  if (decisions.length && decisions.every((status) => status === 'approved')) return 'approved';
  return 'pending_witnesses';
}

export async function listLoans(email: string, isAdmin: boolean, uid?: string): Promise<LoanRecord[]> {
  const ref = collection(db(), COLLECTIONS.loans);
  if (isAdmin) {
    const all = await getDocs(ref);
    return all.docs.map((item) => fromDoc(item.id, item.data()));
  }
  const lookups = [
    getDocs(query(ref, where('borrowerEmail', '==', email))),
    getDocs(query(ref, where('witnessEmails', 'array-contains', email))),
  ];
  if (uid) lookups.push(
    getDocs(query(ref, where('borrowerUid', '==', uid))),
    getDocs(query(ref, where('witnessUids', 'array-contains', uid))),
  );
  const snapshots = await Promise.all(lookups);
  const unique = new Map<string, LoanRecord>();
  snapshots.flatMap((snapshot) => snapshot.docs).forEach((item) => unique.set(item.id, fromDoc(item.id, item.data())));
  return Array.from(unique.values());
}

export async function getLoan(id: string): Promise<LoanRecord | null> {
  const snap = await getDoc(doc(db(), COLLECTIONS.loans, id));
  return snap.exists() ? fromDoc(snap.id, snap.data()) : null;
}

export async function createLoanRequest(
  borrower: UserProfile,
  amount: number,
  reason: string,
  witnesses: MemberDirectoryEntry[],
  settings: FundSettings,
): Promise<void> {
  const validation = validateLoanInput(amount, reason, settings);
  if (validation) throw new Error(validation);
  if (witnesses.length !== settings.WITNESSES_REQUIRED) throw new Error(`Choose exactly ${settings.WITNESSES_REQUIRED} witnesses.`);
  if (!borrower.uid) throw new Error('Activate your member account before requesting a loan.');
  const unique = new Set(witnesses.map((person) => person.uid));
  if (unique.size !== witnesses.length || unique.has(borrower.uid)) throw new Error('Witnesses must be different active members and cannot include the borrower.');
  if (witnesses.some((person) => person.status !== 'active' || !person.uid)) throw new Error('Every witness must be an active member with a verified account.');
  const loansRef = collection(db(), COLLECTIONS.loans);
  const existing = await listLoans(borrower.email, false, borrower.uid);
  const hasOpen = existing.some((loan) => ['active', 'pending_witnesses'].includes(effectiveLoanStatus(loan)));
  if (hasOpen) throw new Error('You already have an active loan or a pending request.');
  const ref = doc(loansRef);
  const lockRef = doc(db(), COLLECTIONS.loanLocks, borrower.uid);
  const legacyLockRef = doc(db(), COLLECTIONS.loanLocks, borrower.email);
  const witnessList = witnesses.map((person) => ({ uid: person.uid, displayName: person.displayName, status: 'pending' as const }));
  const witnessUids = witnessList.map((person) => person.uid);
  await runTransaction(db(), async (transaction) => {
    const [lock, legacyLock] = await Promise.all([transaction.get(lockRef), transaction.get(legacyLockRef)]);
    if (lock.exists() || legacyLock.exists()) throw new Error('You already have an active loan or a pending request.');
    transaction.set(ref, {
      borrowerUid: borrower.uid,
      borrowerDisplayName: borrower.fullName.trim().split(/\s+/)[0],
      amount,
      reason: reason.trim(),
      status: 'pending_witnesses',
      witnesses: witnessList,
      witnessUids,
      witnessDecisions: Object.fromEntries(witnessUids.map((uid) => [uid, 'pending'])),
      requestedAt: serverTimestamp(),
      settingsSnapshot: { MAX_LOAN: settings.MAX_LOAN, WITNESSES_REQUIRED: settings.WITNESSES_REQUIRED },
    });
    transaction.set(lockRef, { borrowerUid: borrower.uid, loanId: ref.id, witnessUids, status: 'pending', createdAt: serverTimestamp() });
  });
}

export async function decideAsWitness(loan: LoanRecord, witnessUid: string, witnessEmail: string, decision: 'approved' | 'rejected'): Promise<void> {
  const useUid = Boolean(loan.witnessUids?.length);
  const witnessKey = useUid ? witnessUid : witnessEmail;
  if (!(loan.witnessUids?.includes(witnessUid) || loan.witnessEmails?.includes(witnessEmail))) throw new Error('You are not a witness for this request.');
  if ((loan.witnessDecisions?.[witnessKey] ?? 'pending') !== 'pending') throw new Error('You have already responded to this request.');
  const ref = doc(db(), COLLECTIONS.loans, loan.id);
  const lockRef = doc(db(), COLLECTIONS.loanLocks, loan.borrowerUid ?? loan.borrowerEmail ?? '');
  const lockLegacyRef = loan.borrowerEmail ? doc(db(), COLLECTIONS.loanLocks, loan.borrowerEmail) : lockRef;
  const eventRef = createNotificationEventRef(db());
  await runTransaction(db(), async (transaction) => {
    const snap = await transaction.get(ref);
    if (!snap.exists()) throw new Error('Loan request was not found.');
    const data = snap.data();
    const [lock, legacyLock] = await Promise.all([transaction.get(lockRef), transaction.get(lockLegacyRef)]);
    const decisions = (data.witnessDecisions ?? {}) as Record<string, string>;
    const assigned = useUid ? (data.witnessUids ?? []).includes(witnessUid) : (data.witnessEmails ?? []).includes(witnessEmail);
    if (data.status !== 'pending_witnesses' || !assigned || decisions[witnessKey] !== 'pending'
      || Object.values(decisions).includes('rejected')) {
      throw new Error('Your witness decision has already been recorded or this request has closed.');
    }
    const nextDecisions = { ...decisions, [witnessKey]: decision };
    transaction.update(ref, { witnessDecisions: nextDecisions });
    const allKeys = (useUid ? (data.witnessUids ?? []) : (data.witnessEmails ?? [])) as string[];
    const finalStatus = Object.values(nextDecisions).includes('rejected') ? 'rejected'
      : allKeys.length > 0 && allKeys.every((key) => nextDecisions[key] === 'approved') ? 'approved' : 'pending_witnesses';
    const borrowerUid = String(data.borrowerUid ?? '');
    if (finalStatus !== 'pending_witnesses' && borrowerUid) queueEventInTransaction(transaction, eventRef, {
      type: finalStatus === 'approved' ? 'loan_approved' : 'loan_rejected',
      title: finalStatus === 'approved' ? 'Loan request approved' : 'Loan request rejected',
      body: finalStatus === 'approved' ? 'All required witnesses approved your loan request.' : 'A required witness rejected your loan request.',
      route: '/loans', recipientRole: 'member', recipientUid: borrowerUid,
      sourcePath: `ff_loans/${loan.id}`, sourceId: loan.id,
    });
    const activeLock = lock.exists() ? lock : legacyLock;
    const activeRef = lock.exists() ? lockRef : lockLegacyRef;
    if (decision === 'rejected' && activeLock.exists() && activeLock.data().loanId === loan.id) transaction.delete(activeRef);
  });
}

export async function recordLoanHandover(
  loan: LoanRecord,
  date: string,
  adminEmail: string,
  settings: FundSettings,
): Promise<void> {
  if (!date) throw new Error('Choose the date the cash was handed over.');
  const funded = new Date(`${date}T12:00:00`);
  if (!Number.isFinite(funded.getTime()) || funded.getTime() > Date.now()) throw new Error('Enter a valid handover date that is not in the future.');
  const due = new Date(funded);
  due.setDate(due.getDate() + settings.REPAYMENT_DAYS);
  due.setHours(23, 59, 59, 999);
  const firestore = db();
  let borrowerEmail = loan.borrowerEmail ?? '';
  let borrowerId = loan.borrowerId ?? '';
  let borrowerName = loan.borrowerName ?? loan.borrowerDisplayName ?? 'Member';
  if (loan.borrowerUid) {
    const matching = await getDocs(query(collection(firestore, COLLECTIONS.users), where('uid', '==', loan.borrowerUid)));
    if (matching.empty) throw new Error('The member profile for this loan was not found.');
    const borrower = matching.docs[0].data();
    borrowerEmail = String(borrower.email ?? '');
    borrowerId = String(borrower.memberId ?? '');
    borrowerName = String(borrower.fullName ?? borrowerName);
  }
  if (!borrowerEmail) throw new Error('The borrower profile is unavailable.');
  const ref = doc(firestore, COLLECTIONS.loans, loan.id);
  const transactionRef = doc(collection(firestore, COLLECTIONS.transactions));
  await runTransaction(firestore, async (transaction) => {
    const snap = await transaction.get(ref);
    if (!snap.exists()) throw new Error('Loan request was not found.');
    const latest = fromDoc(snap.id, snap.data());
    if (effectiveLoanStatus(latest) !== 'approved') throw new Error('All required witnesses must approve before cash is handed over.');
    transaction.update(ref, {
      status: 'active', fundedAt: Timestamp.fromDate(funded), dueAt: Timestamp.fromDate(due),
      repaymentDays: settings.REPAYMENT_DAYS, remainingAmount: latest.amount,
    });
    transaction.set(transactionRef, {
      memberEmail: borrowerEmail, memberId: borrowerId, memberName: borrowerName,
      type: 'loan_given', amount: latest.amount, date, note: 'Cash loan handed over in person', loanId: latest.id,
      settingsSnapshot: { REPAYMENT_DAYS: settings.REPAYMENT_DAYS }, createdAt: serverTimestamp(), createdBy: adminEmail,
    });
    addAuditToTransaction(transaction, adminEmail, 'loan.cash_handed_over', { loanId: latest.id, memberId: borrowerId, amount: latest.amount, date });
  });
}
