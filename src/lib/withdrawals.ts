import type { WithdrawalStatus } from '../types';

export function availableWithdrawalBalance(assignedBalance: number, reservedBalance: number): number {
  return Math.max(0, assignedBalance - reservedBalance);
}

export function validateWithdrawalAmount(amount: number, availableBalance: number): string | null {
  if (!Number.isFinite(amount) || amount <= 0) return 'Enter a positive withdrawal amount.';
  if (amount > availableBalance) return 'The amount exceeds your available balance.';
  return null;
}

export function isAllowedWithdrawalTransition(from: WithdrawalStatus, to: WithdrawalStatus): boolean {
  return (from === 'PENDING' && to === 'APPROVED')
    || ((from === 'PENDING' || from === 'APPROVED') && (to === 'REJECTED' || to === 'CANCELLED'))
    || (from === 'APPROVED' && to === 'PAID');
}

export function balancesAfterWithdrawal(status: WithdrawalStatus, amount: number, assignedBalance: number, reservedBalance: number, paidTotal: number) {
  if (status === 'PAID') return { assignedBalance: assignedBalance - amount, reservedBalance: reservedBalance - amount, paidTotal: paidTotal + amount };
  if (status === 'REJECTED' || status === 'CANCELLED') return { assignedBalance, reservedBalance: reservedBalance - amount, paidTotal };
  return { assignedBalance, reservedBalance, paidTotal };
}
