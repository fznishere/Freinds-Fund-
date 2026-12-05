import type { CashType } from '../types';

export interface PenaltyResult {
  delayNumber: number;
  amount: number;
}

export function calculatePenalty(
  previousMissedDeadlines: number,
  firstPenalty: number,
  step: number,
): PenaltyResult {
  const prior = Math.max(0, Math.floor(previousMissedDeadlines));
  return { delayNumber: prior + 1, amount: firstPenalty + prior * step };
}

export function signedLedgerAmount(type: CashType, amount: number): number {
  const value = Number.isFinite(amount) ? Math.abs(amount) : 0;
  if (type === 'loan_given' || type === 'withdrawal') return -value;
  if (type === 'reversal') return -value;
  return value;
}

export function calculateFundBalance(rows: Array<{ type: CashType; amount: number }>): number {
  return rows.reduce((balance, row) => balance + signedLedgerAmount(row.type, row.amount), 0);
}

export function indianWeekKey(date: Date): string {
  const local = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = (local.getDay() + 6) % 7;
  local.setDate(local.getDate() - day);
  return `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, '0')}-${String(local.getDate()).padStart(2, '0')}`;
}

export function localDateKey(date = new Date()): string {
  const local = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return `${local.getFullYear()}-${String(local.getMonth() + 1).padStart(2, '0')}-${String(local.getDate()).padStart(2, '0')}`;
}

export function deadlineStatus(dueAt: Date, now = new Date()): { daysLeft: number; overdue: boolean } {
  const dueDay = new Date(dueAt);
  dueDay.setHours(0, 0, 0, 0);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const dayDelta = Math.round((dueDay.getTime() - today.getTime()) / 86_400_000);
  const endOfDueDay = new Date(dueDay);
  endOfDueDay.setHours(23, 59, 59, 999);
  const overdue = now.getTime() > endOfDueDay.getTime();
  return { daysLeft: overdue ? -Math.max(1, Math.abs(dayDelta)) : dayDelta, overdue };
}

export function calculateMemberWithdrawableBalance(
  transactions: Array<{ type: CashType; amount: number }>,
  withdrawals: Array<{ amount: number; status: 'pending' | 'approved' | 'rejected' }>,
  loans: Array<{ status: string; remainingAmount?: number; amount: number }>,
): number {
  // Weekly contributions are member savings. Loan repayments reduce the active
  // loan balance below; counting them here would count the same repayment twice.
  // Penalties and loan disbursements are not refundable member savings.
  const ledgerAvailable = transactions.reduce((sum, row) => {
    if (!Number.isFinite(row.amount)) return sum;
    if (row.type === 'weekly') return sum + Math.abs(row.amount);
    if (row.type === 'reversal' || row.type === 'withdrawal') return sum - Math.abs(row.amount);
    return sum;
  }, 0);
  const pendingReservations = withdrawals.filter((row) => row.status === 'pending').reduce((sum, row) => sum + Math.max(0, Number(row.amount) || 0), 0);
  const outstandingLoans = loans.filter((loan) => loan.status === 'active').reduce((sum, loan) => sum + Math.max(0, Number(loan.remainingAmount ?? loan.amount) || 0), 0);
  return Math.max(0, ledgerAvailable - pendingReservations - outstandingLoans);
}
