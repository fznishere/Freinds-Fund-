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
  type Unsubscribe,
} from 'firebase/firestore';
import { APP_CONFIG, COLLECTIONS } from '../constants/config';
import { requireDb } from '../firebase';
import type { MemberWithdrawalBalance, UserProfile, Withdrawal, WithdrawalMethod, WithdrawalSettings } from '../types';
import { addAuditToTransaction } from './audit';
import { validateWithdrawalAmount } from '../lib/withdrawals';

const db = () => requireDb();
const settingsRef = () => doc(db(), COLLECTIONS.settings, APP_CONFIG.withdrawalSettingsDocumentId);
const balanceRef = (uid: string) => doc(db(), COLLECTIONS.withdrawalBalances, uid);
const withdrawalRef = (id?: string) => id ? doc(db(), COLLECTIONS.withdrawals, id) : doc(collection(db(), COLLECTIONS.withdrawals));

export const DEFAULT_WITHDRAWAL_SETTINGS: WithdrawalSettings = {
  enabled: false,
  bankEnabled: true,
  upiEnabled: true,
  updatedBy: '',
};

function fromWithdrawal(id: string, data: Record<string, unknown>): Withdrawal {
  return { id, ...data } as Withdrawal;
}

export async function loadWithdrawalSettings(): Promise<WithdrawalSettings> {
  const snapshot = await getDoc(settingsRef());
  if (!snapshot.exists()) return { ...DEFAULT_WITHDRAWAL_SETTINGS };
  const data = snapshot.data();
  return {
    enabled: data.enabled === true,
    bankEnabled: data.bankEnabled !== false,
    upiEnabled: data.upiEnabled !== false,
    updatedAt: data.updatedAt as WithdrawalSettings['updatedAt'],
    updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : '',
  };
}

export async function saveWithdrawalSettings(next: WithdrawalSettings, adminEmail: string): Promise<void> {
  await runTransaction(db(), async (transaction) => {
    const previous = await transaction.get(settingsRef());
    transaction.set(settingsRef(), {
      enabled: next.enabled === true,
      bankEnabled: next.bankEnabled === true,
      upiEnabled: next.upiEnabled === true,
      updatedAt: serverTimestamp(),
      updatedBy: adminEmail,
    }, { merge: false });
    addAuditToTransaction(transaction, adminEmail, 'withdrawal.settings_updated', {
      enabled: next.enabled === true,
      bankEnabled: next.bankEnabled === true,
      upiEnabled: next.upiEnabled === true,
      existed: previous.exists(),
    });
  });
}

export async function loadMemberWithdrawalBalance(uid: string): Promise<MemberWithdrawalBalance> {
  const snapshot = await getDoc(balanceRef(uid));
  if (!snapshot.exists()) return { uid, assignedBalance: 0, reservedBalance: 0, paidTotal: 0, eligible: true };
  return { uid, ...snapshot.data() } as MemberWithdrawalBalance;
}

export async function listMemberWithdrawalBalances(): Promise<MemberWithdrawalBalance[]> {
  const snapshot = await getDocs(collection(db(), COLLECTIONS.withdrawalBalances));
  return snapshot.docs.map((item) => ({ uid: item.id, ...item.data() }) as MemberWithdrawalBalance);
}

export async function adjustMemberWithdrawalBalance(uid: string, amount: number, reason: string, admin: UserProfile): Promise<void> {
  if (!Number.isFinite(amount) || amount === 0) throw new Error('Enter a non-zero balance adjustment.');
  const cleanReason = reason.trim();
  if (!cleanReason || cleanReason.length > 240) throw new Error('Enter a reason of 1–240 characters.');
  await runTransaction(db(), async (transaction) => {
    const target = await transaction.get(balanceRef(uid));
    const current = target.exists() ? target.data() : {};
    const assigned = Number(current.assignedBalance ?? 0);
    const reserved = Number(current.reservedBalance ?? 0);
    const next = assigned + amount;
    if (next < reserved || next < 0) throw new Error('Assigned balance cannot be below reserved funds or below zero.');
    transaction.set(balanceRef(uid), {
      uid,
      assignedBalance: next,
      reservedBalance: reserved,
      paidTotal: Number(current.paidTotal ?? 0),
      eligible: current.eligible !== false,
      updatedAt: serverTimestamp(),
      updatedBy: admin.email,
    }, { merge: true });
    addAuditToTransaction(transaction, admin.email, 'withdrawal.balance_adjusted', {
      memberUid: uid, amount, reason: cleanReason, previousAssignedBalance: assigned, nextAssignedBalance: next,
    });
  });
}

export async function setMemberWithdrawalEligibility(uid: string, eligible: boolean, adminEmail: string): Promise<void> {
  await runTransaction(db(), async (transaction) => {
    const target = await transaction.get(balanceRef(uid));
    const current = target.exists() ? target.data() : {};
    transaction.set(balanceRef(uid), {
      uid, assignedBalance: Number(current.assignedBalance ?? 0), reservedBalance: Number(current.reservedBalance ?? 0),
      paidTotal: Number(current.paidTotal ?? 0), eligible, updatedAt: serverTimestamp(), updatedBy: adminEmail,
    }, { merge: true });
    addAuditToTransaction(transaction, adminEmail, 'withdrawal.eligibility_updated', { memberUid: uid, eligible });
  });
}

export interface WithdrawalInput {
  member: UserProfile;
  amount: number;
  method: WithdrawalMethod;
  holderName: string;
  accountNumber?: string;
  confirmAccountNumber?: string;
  ifscCode?: string;
  upiId?: string;
}

function validateInput(input: WithdrawalInput, settings: WithdrawalSettings, balance: MemberWithdrawalBalance): void {
  if (!settings.enabled) throw new Error('Withdrawals are currently disabled by the Admin.');
  if (input.member.role !== 'member' || input.member.status !== 'active' || !input.member.uid) throw new Error('Only an active member can request a withdrawal.');
  if (balance.eligible === false) throw new Error('Withdrawal access is disabled for your account.');
  const amountError = validateWithdrawalAmount(input.amount, balance.assignedBalance - balance.reservedBalance);
  if (amountError) throw new Error(amountError);
  if (!input.holderName.trim() || input.holderName.trim().length > 100) throw new Error('Enter an account or UPI holder name (maximum 100 characters).');
  if (input.method === 'bank') {
    if (!settings.bankEnabled) throw new Error('Bank withdrawals are disabled by the Admin.');
    if (!input.accountNumber || !/^\d{6,24}$/.test(input.accountNumber)) throw new Error('Enter a valid bank account number.');
    if (input.accountNumber !== input.confirmAccountNumber) throw new Error('Account numbers do not match.');
    if (!input.ifscCode || !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(input.ifscCode.toUpperCase())) throw new Error('Enter a valid IFSC code.');
  } else {
    if (!settings.upiEnabled) throw new Error('UPI withdrawals are disabled by the Admin.');
    if (!input.upiId || !/^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(input.upiId.trim())) throw new Error('Enter a valid UPI ID.');
  }
}

export async function submitWithdrawal(input: WithdrawalInput): Promise<string> {
  const settings = await loadWithdrawalSettings();
  const uid = input.member.uid!;
  const balance = await loadMemberWithdrawalBalance(uid);
  validateInput(input, settings, balance);
  const request = withdrawalRef();
  const adminNotification = doc(collection(db(), COLLECTIONS.adminNotifications));
  await runTransaction(db(), async (transaction) => {
    const [settingsSnapshot, memberSnapshot, currentBalance, existing] = await Promise.all([
      transaction.get(settingsRef()), transaction.get(doc(db(), COLLECTIONS.users, input.member.email)), transaction.get(balanceRef(uid)), transaction.get(request),
    ]);
    if (!settingsSnapshot.exists() || settingsSnapshot.data().enabled !== true
      || (input.method === 'bank' && settingsSnapshot.data().bankEnabled !== true)
      || (input.method === 'upi' && settingsSnapshot.data().upiEnabled !== true)) throw new Error('This withdrawal method is currently disabled by the Admin.');
    if (!memberSnapshot.exists() || memberSnapshot.data().uid !== uid || memberSnapshot.data().status !== 'active') throw new Error('Your member profile is not active.');
    if (existing.exists()) throw new Error('This withdrawal request already exists.');
    if (!currentBalance.exists()) throw new Error('No Admin-assigned withdrawal balance is available.');
    const current = currentBalance.exists() ? currentBalance.data() : {};
    const assigned = Number(current.assignedBalance ?? 0);
    const reserved = Number(current.reservedBalance ?? 0);
    const liveBalance = { uid, assignedBalance: assigned, reservedBalance: reserved, paidTotal: Number(current.paidTotal ?? 0), eligible: current.eligible !== false };
    validateInput(input, { enabled: true, bankEnabled: settingsSnapshot.data().bankEnabled === true, upiEnabled: settingsSnapshot.data().upiEnabled === true, updatedBy: '' }, liveBalance);
    if (current.eligible === false || input.amount > assigned - reserved) throw new Error('The amount exceeds the current available balance. Refresh and try again.');
    transaction.set(request, {
      memberUid: uid, memberEmail: input.member.email, memberName: input.member.fullName, memberId: input.member.memberId,
      amount: input.amount, method: input.method, holderName: input.holderName.trim(),
      accountNumber: input.accountNumber || '', ifscCode: input.ifscCode?.toUpperCase() || '', upiId: input.upiId?.trim() || '',
      status: 'PENDING', createdAt: serverTimestamp(), approvedBy: '', approvedAt: null, completedBy: '', completedAt: null,
      rejectionReason: '', payoutReference: '', reservedAmount: input.amount,
    });
    transaction.update(balanceRef(uid), { reservedBalance: reserved + input.amount, updatedAt: serverTimestamp(), lastWithdrawalId: request.id });
    transaction.set(adminNotification, {
      title: 'New Withdrawal Request', body: `${input.member.fullName} requested ₹${input.amount.toLocaleString('en-IN')}.`, type: 'withdrawal_request', withdrawalId: request.id, isRead: false, createdAt: serverTimestamp(),
    });
  });
  return request.id;
}

export async function listWithdrawals(uid: string, isAdmin: boolean): Promise<Withdrawal[]> {
  const source = isAdmin ? collection(db(), COLLECTIONS.withdrawals) : query(collection(db(), COLLECTIONS.withdrawals), where('memberUid', '==', uid));
  const snapshot = await getDocs(source);
  return snapshot.docs.map((item) => fromWithdrawal(item.id, item.data())).sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0));
}

export function subscribeWithdrawals(uid: string, isAdmin: boolean, onRows: (rows: Withdrawal[]) => void, onError: (error: Error) => void): Unsubscribe {
  const source = isAdmin ? collection(db(), COLLECTIONS.withdrawals) : query(collection(db(), COLLECTIONS.withdrawals), where('memberUid', '==', uid));
  return onSnapshot(source, (snapshot) => onRows(snapshot.docs.map((item) => fromWithdrawal(item.id, item.data())).sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0))), onError);
}

export async function reviewWithdrawal(id: string, action: 'APPROVE' | 'REJECT' | 'CANCEL' | 'PAID', admin: UserProfile, reason = '', payoutReference = ''): Promise<void> {
  const request = withdrawalRef(id);
  await runTransaction(db(), async (transaction) => {
    const snapshot = await transaction.get(request);
    if (!snapshot.exists()) throw new Error('Withdrawal request not found.');
    const withdrawal = fromWithdrawal(id, snapshot.data());
    const balanceSnapshot = await transaction.get(balanceRef(withdrawal.memberUid));
    if (!balanceSnapshot.exists()) throw new Error('Member balance record is missing.');
    const financialHistory = doc(db(), COLLECTIONS.transactions, `withdrawal__${id}`);
    const historySnapshot = action === 'PAID' ? await transaction.get(financialHistory) : null;
    if (historySnapshot?.exists()) throw new Error('This payout has already been recorded.');
    const balance = balanceSnapshot.data();
    const reserved = Number(balance.reservedBalance ?? 0);
    const notification = doc(collection(db(), COLLECTIONS.notifications));
    if (action === 'APPROVE') {
      if (withdrawal.status !== 'PENDING') throw new Error('Only pending requests can be approved.');
      transaction.update(request, { status: 'APPROVED', approvedBy: admin.email, approvedAt: serverTimestamp() });
    } else if (action === 'REJECT' || action === 'CANCEL') {
      if (!['PENDING', 'APPROVED'].includes(withdrawal.status)) throw new Error('This request cannot be released again.');
      if (reserved < withdrawal.amount) throw new Error('Reserved balance is inconsistent; stop and investigate.');
      transaction.update(request, { status: action === 'REJECT' ? 'REJECTED' : 'CANCELLED', rejectionReason: reason.trim() });
      transaction.update(balanceRef(withdrawal.memberUid), { reservedBalance: reserved - withdrawal.amount, updatedAt: serverTimestamp(), updatedBy: admin.email });
    } else {
      if (withdrawal.status !== 'APPROVED') throw new Error('Only approved requests can be marked paid.');
      if (reserved < withdrawal.amount) throw new Error('Reserved balance is inconsistent; stop and investigate.');
      transaction.update(request, { status: 'PAID', completedBy: admin.email, completedAt: serverTimestamp(), payoutReference: payoutReference.trim() });
      transaction.update(balanceRef(withdrawal.memberUid), { assignedBalance: Number(balance.assignedBalance ?? 0) - withdrawal.amount, reservedBalance: reserved - withdrawal.amount, paidTotal: Number(balance.paidTotal ?? 0) + withdrawal.amount, updatedAt: serverTimestamp(), updatedBy: admin.email });
      transaction.set(financialHistory!, {
        memberEmail: withdrawal.memberEmail, memberId: withdrawal.memberId, memberName: withdrawal.memberName,
        type: 'withdrawal', amount: withdrawal.amount,
        date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()),
        note: `Withdrawal payout${payoutReference.trim() ? ` · ${payoutReference.trim()}` : ''}`,
        withdrawalId: id, method: withdrawal.method, createdAt: serverTimestamp(), createdBy: admin.email,
      });
    }
    const notificationBody = action === 'APPROVE'
      ? `Your withdrawal request for ₹${withdrawal.amount.toLocaleString('en-IN')} was approved. It is not paid until the Admin completes the payout.`
      : action === 'PAID'
        ? `Your withdrawal of ₹${withdrawal.amount.toLocaleString('en-IN')} has been marked paid.`
        : `Your withdrawal request for ₹${withdrawal.amount.toLocaleString('en-IN')} was ${action.toLowerCase()}.${reason.trim() ? ` Reason: ${reason.trim()}` : ''}`;
    transaction.set(notification, { memberEmail: withdrawal.memberEmail, title: `Withdrawal ${action}`, body: notificationBody, type: 'withdrawal_status', withdrawalId: id, isRead: false, createdAt: serverTimestamp() });
    addAuditToTransaction(transaction, admin.email, `withdrawal.${action.toLowerCase()}`, { withdrawalId: id, memberUid: withdrawal.memberUid, amount: withdrawal.amount, reason, payoutReference });
  });
}
