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
  if (type === 'loan_given' || type === 'reversal' || type === 'withdrawal') return -value;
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
