import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { APP_CONFIG, COLLECTIONS, type FundSettings } from '../constants/config';
import type { PaymentClaim, PaymentPurpose, PaymentSettings, UserProfile } from '../types';
import { localDateKey } from '../lib/finance';
import { buildUpiUri, isCurrentWeek, targetKeyForClaim, targetLockIdForClaim, validateUtr, validateUpiId, validateWeeklyClaimAmount, weeklyReversedMarkerId } from '../lib/upi';
import { requireDb } from '../firebase';
import { addAuditToTransaction } from './audit';
import { applyCashEntryToTransaction, type CashEntryInput } from './ledger';

const firestore = () => requireDb();
const paymentSettingsRef = () => doc(firestore(), COLLECTIONS.settings, APP_CONFIG.paymentSettingsDocumentId);
const fundSettingsRef = () => doc(firestore(), COLLECTIONS.settings, APP_CONFIG.settingsDocumentId);
const fromClaimDoc = (id: string, data: Record<string, unknown>) => ({
  id,
  ...data,
  weekStart: typeof data.weekStart === 'string' ? data.weekStart : String(data.weekKey ?? ''),
  paymentDate: typeof data.paymentDate === 'string' ? data.paymentDate : String(data.paidDate ?? ''),
}) as PaymentClaim;

export const DEFAULT_PAYMENT_SETTINGS: PaymentSettings = { enabled: false, payeeName: '', upiId: '' };

export async function loadPaymentSettings(): Promise<PaymentSettings> {
  const snapshot = await getDoc(paymentSettingsRef());
  if (!snapshot.exists()) return { ...DEFAULT_PAYMENT_SETTINGS };
  const data = snapshot.data();
  return {
    enabled: data.enabled === true,
    payeeName: typeof data.payeeName === 'string' ? data.payeeName : '',
    upiId: typeof data.upiId === 'string' ? data.upiId : '',
    updatedAt: data.updatedAt,
    updatedBy: data.updatedBy,
  };
}

export async function savePaymentSettings(next: PaymentSettings, adminEmail: string): Promise<void> {
  const payeeName = next.payeeName.trim();
  const upiId = next.upiId.trim();
  if (upiId && validateUpiId(upiId)) throw new Error(validateUpiId(upiId)!);
  if (next.enabled && (!payeeName || validateUpiId(upiId))) {
    throw new Error(!payeeName ? 'Enter the payee name before enabling UPI payments.' : validateUpiId(upiId)!);
  }
  if (payeeName.length > 80 || upiId.length > 120) throw new Error('Keep the payee name and UPI ID within the allowed length.');
  await runTransaction(firestore(), async (transaction) => {
    const snapshot = await transaction.get(paymentSettingsRef());
    transaction.set(paymentSettingsRef(), {
      enabled: next.enabled === true,
      payeeName,
      upiId,
      updatedAt: serverTimestamp(),
      updatedBy: adminEmail,
    }, { merge: false });
    addAuditToTransaction(transaction, adminEmail, 'settings.upi_updated', {
      enabled: next.enabled === true,
      payeeName,
      upiId,
      existed: snapshot.exists(),
    });
  });
}

export interface PaymentClaimInput {
  member: UserProfile;
  purpose: PaymentPurpose;
  amount: number;
  utr: string;
  paidDate?: string;
  weekKey?: string;
  loanId?: string;
  penaltyId?: string;
}

export async function createPaymentClaim(input: PaymentClaimInput): Promise<void> {
  const utrError = validateUtr(input.utr);
  if (utrError) throw new Error(utrError);
  if (!input.member.uid || input.member.role !== 'member' || input.member.status !== 'active') throw new Error('Only an active member can submit a payment claim.');
  if (!Number.isFinite(input.amount) || input.amount <= 0 || Math.round(input.amount * 100) !== input.amount * 100) throw new Error('Enter a positive payment amount with no more than two decimal places.');
  if (input.paidDate && (!/^\d{4}-\d{2}-\d{2}$/.test(input.paidDate) || input.paidDate > localDateKey())) throw new Error('Choose a valid payment date that is not in the future.');

  const target = input.purpose === 'weekly' ? input.weekKey : input.purpose === 'loan' ? input.loanId : input.penaltyId;
  if (!target) throw new Error('Choose a payment target first.');
  if (input.purpose === 'weekly' && !isCurrentWeek(input.weekKey!)) throw new Error('Only the current unpaid week can be submitted for UPI review.');
  if (input.purpose === 'weekly') {
    const config = await getDoc(fundSettingsRef());
    if (!config.exists()) throw new Error('Fund settings could not be loaded.');
    const amountError = validateWeeklyClaimAmount(input.amount, Number(config.data().WEEKLY_CONTRIBUTION));
    if (amountError) throw new Error(amountError);
    const history = await getDocs(query(collection(firestore(), COLLECTIONS.transactions), where('memberEmail', '==', input.member.email)));
    if (history.docs.some((row) => row.data().weekKey === input.weekKey && ['weekly', 'reversal'].includes(String(row.data().type)))) {
      throw new Error('This week already has a ledger entry or reversal and cannot be claimed again.');
    }
  }
  const targetKey = targetKeyForClaim(input.purpose, target);
  const targetLockId = targetLockIdForClaim(input.member.uid, input.purpose, target);
  const db = firestore();
  // The claim document uses Firestore's 20-character auto ID. The UTR remains
  // a separate immutable lock so a bank reference cannot be reused.
  const claimRef = doc(collection(db, COLLECTIONS.paymentClaims));
  const utrLockRef = doc(db, COLLECTIONS.utrLocks, input.utr);
  const targetLockRef = doc(db, COLLECTIONS.utrLocks, targetLockId);
  const adminNotificationRef = doc(collection(db, COLLECTIONS.adminNotifications));
  const notificationEventRef = doc(collection(db, COLLECTIONS.notificationEvents));
  const batch = writeBatch(db);
  batch.set(claimRef, {
    memberUid: input.member.uid,
    memberName: input.member.fullName,
    memberEmail: input.member.email,
    memberId: input.member.memberId,
    purpose: input.purpose,
    weekKey: input.weekKey || '',
    weekStart: input.weekKey || '',
    loanId: input.loanId || '',
    penaltyId: input.penaltyId || '',
    targetKey,
    targetLockId,
    amount: input.amount,
    utr: input.utr,
    paidDate: input.paidDate || '',
    paymentDate: input.paidDate || '',
    status: 'pending',
    createdAt: serverTimestamp(),
    reviewedBy: '',
    reviewedAt: null,
    rejectReason: '',
  });
  batch.set(utrLockRef, {
    kind: 'utr', claimId: claimRef.id, memberUid: input.member.uid,
    targetLockId, createdAt: serverTimestamp(),
  });
  batch.set(targetLockRef, {
    kind: 'target', claimId: claimRef.id, memberUid: input.member.uid,
    purpose: input.purpose, targetKey, utr: input.utr, createdAt: serverTimestamp(),
  });
  batch.set(adminNotificationRef, {
    title: 'Payment Claim Review',
    body: `${input.member.fullName} ne Rs.50 ka claim bheja hai. UTR: ${input.utr}. Please verify karein.`,
    type: 'payment_claim_review',
    claimId: claimRef.id,
    isRead: false,
    createdAt: serverTimestamp(),
  });
  batch.set(notificationEventRef, {
    eventType: 'claim_submitted', claimId: claimRef.id, memberUid: input.member.uid,
    memberEmail: input.member.email, createdAt: serverTimestamp(),
  });
  await batch.commit();
}

export async function listPaymentClaims(uid: string, isAdmin: boolean): Promise<PaymentClaim[]> {
  if (!isAdmin && !uid) return [];
  const claims = collection(firestore(), COLLECTIONS.paymentClaims);
  const snapshot = await getDocs(isAdmin ? claims : query(claims, where('memberUid', '==', uid)));
  return snapshot.docs.map((item) => fromClaimDoc(item.id, item.data()))
    .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
}

export function subscribePaymentClaims(
  uid: string,
  isAdmin: boolean,
  onRows: (rows: PaymentClaim[]) => void,
  onNewPending: (count: number) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  if (!isAdmin && !uid) throw new Error('Sign in before loading payment requests.');
  const claims = collection(firestore(), COLLECTIONS.paymentClaims);
  const source = isAdmin ? claims : query(claims, where('memberUid', '==', uid));
  let firstSnapshot = true;
  return onSnapshot(source, (snapshot) => {
    if (!firstSnapshot) {
      const newlySubmitted = snapshot.docChanges().filter((change) => change.type === 'added' && change.doc.data().status === 'pending').length;
      if (newlySubmitted > 0) onNewPending(newlySubmitted);
    }
    firstSnapshot = false;
    onRows(snapshot.docs.map((item) => fromClaimDoc(item.id, item.data()))
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0)));
  }, onError);
}

function fundSettingsFrom(data: Record<string, unknown>): FundSettings {
  return {
    MAX_MEMBERS: Number(data.MAX_MEMBERS),
    WEEKLY_CONTRIBUTION: Number(data.WEEKLY_CONTRIBUTION),
    MAX_LOAN: Number(data.MAX_LOAN),
    WITNESSES_REQUIRED: Number(data.WITNESSES_REQUIRED),
    REPAYMENT_DAYS: Number(data.REPAYMENT_DAYS),
    PENALTY_FIRST: Number(data.PENALTY_FIRST),
    PENALTY_STEP: Number(data.PENALTY_STEP),
    activeMemberCount: Number(data.activeMemberCount ?? 0),
  };
}

function claimToCashInput(claim: PaymentClaim): CashEntryInput {
  const member: UserProfile = {
    id: claim.memberEmail,
    email: claim.memberEmail,
    uid: claim.memberUid,
    memberId: claim.memberId,
    fullName: claim.memberName,
    phone: '', username: '', joinedAt: '', role: 'member', status: 'active',
  };
  const date = claim.paidDate || localDateKey();
  if (claim.purpose === 'weekly') return {
    member, type: 'weekly', amount: claim.amount, date,
    weekKey: claim.weekKey,
    note: `Weekly contribution for week of ${claim.weekKey}`,
  };
  if (claim.purpose === 'loan') return {
    member, type: 'repayment', amount: claim.amount, date,
    loanId: claim.loanId, note: `Loan repayment ${claim.loanId.slice(0, 8)}`,
  };
  return {
    member, type: 'penalty', amount: claim.amount, date,
    penaltyId: claim.penaltyId, note: `Penalty payment ${claim.penaltyId.slice(0, 8)}`,
  };
}

export async function approvePaymentClaim(claimId: string, adminEmail: string): Promise<string> {
  const db = firestore();
  const claimRef = doc(db, COLLECTIONS.paymentClaims, claimId);
  const initialClaim = await getDoc(claimRef);
  if (!initialClaim.exists()) throw new Error('This payment claim no longer exists. Refresh the review list.');
  const initialData = initialClaim.data();
  const transactionRef = doc(db, COLLECTIONS.transactions, `upi__${String(initialData.utr)}`);
  let hasLegacyWeeklyHistory = false;
  if (initialData.purpose === 'weekly') {
    const history = await getDocs(query(collection(db, COLLECTIONS.transactions), where('memberEmail', '==', initialData.memberEmail)));
    hasLegacyWeeklyHistory = history.docs.some((row) => {
      const data = row.data();
      return data.weekKey === initialData.weekKey && ['weekly', 'reversal'].includes(String(data.type));
    });
  }

  await runTransaction(db, async (transaction) => {
    const claimSnapshot = await transaction.get(claimRef);
    if (!claimSnapshot.exists()) throw new Error('This payment claim no longer exists. Refresh the review list.');
    const claim = fromClaimDoc(claimSnapshot.id, claimSnapshot.data());
    if (claim.status !== 'pending' || claim.id !== claimId) throw new Error('This claim has already been reviewed or is invalid.');
    const utr = claim.utr;
    const utrLockRef = doc(db, COLLECTIONS.utrLocks, utr);

    const [configSnapshot, memberSnapshot, utrLockSnapshot, ledgerSnapshot] = await Promise.all([
      transaction.get(fundSettingsRef()),
      transaction.get(doc(db, COLLECTIONS.users, claim.memberEmail)),
      transaction.get(utrLockRef),
      transaction.get(transactionRef),
    ]);
    if (!configSnapshot.exists()) throw new Error('Fund settings could not be loaded.');
    if (!memberSnapshot.exists() || memberSnapshot.data().uid !== claim.memberUid || memberSnapshot.data().role !== 'member' || memberSnapshot.data().status !== 'active') {
      throw new Error('The member profile is no longer active. Reject this claim with a reason.');
    }
    if (!utrLockSnapshot.exists() || utrLockSnapshot.data().claimId !== utr) throw new Error('The UTR lock is missing. Refresh the review list before approving.');
    if (ledgerSnapshot.exists()) throw new Error('A ledger entry already exists for this UTR. Refresh the review list before approving.');
    const targetLockRef = doc(db, COLLECTIONS.utrLocks, claim.targetLockId);
    const targetLockSnapshot = await transaction.get(targetLockRef);
    if (!targetLockSnapshot.exists() || targetLockSnapshot.data().claimId !== utr) throw new Error('The payment-target lock is missing. Refresh the review list before approving.');

    const settings = fundSettingsFrom(configSnapshot.data());
    const input = claimToCashInput(claim);
    if (claim.purpose === 'weekly') {
      if (!isCurrentWeek(claim.weekKey)) throw new Error('This is not the current week. Reject the stale claim instead of approving it.');
      if (hasLegacyWeeklyHistory) throw new Error('This week already has a ledger entry or reversal and cannot be approved again.');
      if (claim.amount !== settings.WEEKLY_CONTRIBUTION) throw new Error('The configured weekly amount changed after this claim. Reject it and ask the member to submit again.');
      const reversedTarget = await transaction.get(doc(db, COLLECTIONS.reversalLocks, weeklyReversedMarkerId(claim.memberId, claim.weekKey)));
      if (reversedTarget.exists()) throw new Error('This week was already reversed and cannot be approved again.');
    } else if (claim.purpose === 'loan') {
      const loanSnapshot = await transaction.get(doc(db, COLLECTIONS.loans, claim.loanId));
      if (!loanSnapshot.exists()) throw new Error('This loan no longer exists.');
      const loan = loanSnapshot.data();
      const remaining = Number(loan.remainingAmount ?? loan.amount);
      if (loan.status !== 'active' || (loan.borrowerUid !== claim.memberUid && loan.borrowerEmail !== claim.memberEmail) || claim.amount > remaining) {
        throw new Error('This loan is no longer active or the requested amount exceeds its outstanding balance.');
      }
    } else {
      const penaltySnapshot = await transaction.get(doc(db, COLLECTIONS.penalties, claim.penaltyId));
      if (!penaltySnapshot.exists()) throw new Error('This penalty no longer exists.');
      const penalty = penaltySnapshot.data();
      if (penalty.status !== 'due' || penalty.memberEmail !== claim.memberEmail || Number(penalty.amount) !== claim.amount) {
        throw new Error('This penalty is already paid or the claim amount no longer matches.');
      }
    }

    await applyCashEntryToTransaction(transaction, input, adminEmail, settings, transactionRef, { utr, claimId });
    transaction.update(claimRef, {
      status: 'approved', reviewedBy: adminEmail, reviewedAt: serverTimestamp(), rejectReason: '',
    });
    transaction.set(doc(collection(db, COLLECTIONS.notifications)), {
      memberUid: claim.memberUid, memberEmail: claim.memberEmail, type: 'upi_claim_approved',
      claimId: claim.id, title: 'Payment approved', body: `Your payment of ₹${claim.amount} is approved`,
      isRead: false, createdAt: serverTimestamp(),
    });
    transaction.delete(targetLockRef);
    addAuditToTransaction(transaction, adminEmail, 'upi.payment_approved', {
      claimId: utr, utr, memberUid: claim.memberUid, memberId: claim.memberId,
      purpose: claim.purpose, amount: claim.amount, weekKey: claim.weekKey,
      loanId: claim.loanId, penaltyId: claim.penaltyId, transactionId: transactionRef.id,
    });
  });
  return transactionRef.id;
}

export async function rejectPaymentClaim(claimId: string, reason: string, adminEmail: string): Promise<void> {
  const cleanReason = reason.trim();
  if (!cleanReason || cleanReason.length > 240) throw new Error('Enter a short rejection reason (1–240 characters).');
  const db = firestore();
  const claimRef = doc(db, COLLECTIONS.paymentClaims, claimId);

  await runTransaction(db, async (transaction) => {
    const claimSnapshot = await transaction.get(claimRef);
    if (!claimSnapshot.exists()) throw new Error('This payment claim no longer exists. Refresh the review list.');
    const claim = fromClaimDoc(claimSnapshot.id, claimSnapshot.data());
    if (claim.status !== 'pending' || claim.id !== claimId) throw new Error('This claim has already been reviewed.');
    const utr = claim.utr;
    const utrLockRef = doc(db, COLLECTIONS.utrLocks, utr);
    const targetLockRef = doc(db, COLLECTIONS.utrLocks, claim.targetLockId);
    const [utrLockSnapshot, targetLockSnapshot] = await Promise.all([
      transaction.get(utrLockRef), transaction.get(targetLockRef),
    ]);
    if (!utrLockSnapshot.exists() || !targetLockSnapshot.exists()) throw new Error('The payment locks are missing. Refresh the review list.');
    transaction.update(claimRef, {
      status: 'rejected', reviewedBy: adminEmail, reviewedAt: serverTimestamp(), rejectReason: cleanReason,
    });
    transaction.set(doc(collection(db, COLLECTIONS.notifications)), {
      memberUid: claim.memberUid, memberEmail: claim.memberEmail, type: 'upi_claim_rejected',
      claimId: claim.id, title: 'Payment claim rejected', body: `Your payment claim was rejected: ${cleanReason}`,
      isRead: false, createdAt: serverTimestamp(),
    });
    // The rejected claim remains keyed by its UTR forever, preventing that UTR from being submitted twice.
    // Releasing both active locks lets the member submit a corrected, different UTR for the same target.
    transaction.delete(utrLockRef);
    transaction.delete(targetLockRef);
    addAuditToTransaction(transaction, adminEmail, 'upi.payment_rejected', {
      claimId: utr, utr, memberUid: claim.memberUid, memberId: claim.memberId,
      purpose: claim.purpose, amount: claim.amount, reason: cleanReason,
    });
  });
}

export function paymentUpiUri(settings: PaymentSettings, amount?: number, purpose?: PaymentPurpose): string {
  return buildUpiUri({ upiId: settings.upiId, payeeName: settings.payeeName, amount, purpose });
}
