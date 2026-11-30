import type { PaymentPurpose } from '../types';
import { indianWeekKey } from './finance';

export interface UpiLinkInput {
  upiId: string;
  payeeName: string;
  amount?: number;
  purpose?: PaymentPurpose;
}

export function validateUtr(value: string): string | null {
  return /^\d{12}$/.test(value) ? null : 'Enter the 12-digit UTR / UPI reference number.';
}

export function validateUpiId(value: string): string | null {
  if (value !== value.trim() || value !== value.toLowerCase() || /\s/.test(value)) {
    return 'Enter a lowercase UPI ID with no spaces (for example, name@bank).';
  }
  return /^[a-z0-9][a-z0-9._-]{1,98}@[a-z0-9][a-z0-9.-]{1,48}$/.test(value)
    ? null
    : 'Enter a valid lowercase UPI ID (for example, name@bank).';
}

export function formatUpiAmount(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0 || Math.round(amount * 100) !== amount * 100) {
    throw new Error('Enter a positive amount with no more than two decimal places.');
  }
  return amount.toFixed(2);
}

function noteFor(purpose?: PaymentPurpose): string {
  if (purpose === 'loan') return 'FRIENDS FUND loan';
  if (purpose === 'penalty') return 'FRIENDS FUND penalty';
  return 'FRIENDS FUND weekly';
}

export function buildUpiUri({ upiId, payeeName, amount, purpose }: UpiLinkInput): string {
  if (validateUpiId(upiId)) throw new Error('The Admin has not configured a valid UPI ID.');
  if (!payeeName.trim()) throw new Error('The Admin has not configured a payee name.');
  const fields: Array<[string, string]> = [
    ['pa', upiId],
    ['pn', payeeName.trim()],
  ];
  if (amount !== undefined) fields.push(['am', formatUpiAmount(amount)]);
  fields.push(['cu', 'INR'], ['tn', noteFor(purpose)]);
  return `upi://pay?${fields.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&')}`;
}

export function targetKeyForClaim(purpose: PaymentPurpose, key: string): string {
  if (!key || key.includes('/')) throw new Error('Choose a valid payment target.');
  return `${purpose}__${key}`;
}

export function targetLockIdForClaim(memberUid: string, purpose: PaymentPurpose, key: string): string {
  if (!memberUid || memberUid.includes('/')) throw new Error('Sign in again before submitting a payment claim.');
  return `target__${memberUid}__${targetKeyForClaim(purpose, key)}`;
}

export function weeklyReversedMarkerId(memberId: string, weekKey: string): string {
  if (!memberId || memberId.includes('/') || !weekKey || weekKey.includes('/')) throw new Error('Invalid weekly reversal target.');
  return `weekly__${memberId}__${weekKey}`;
}

export function formatUpiRupees(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);
}

export function isCurrentWeek(weekKey: string, date = new Date()): boolean {
  return weekKey === indianWeekKey(date);
}

export function validateWeeklyClaimAmount(amount: number, configuredAmount: number): string | null {
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(configuredAmount) || configuredAmount <= 0) {
    return 'Weekly claim amounts must be positive and valid.';
  }
  return amount === configuredAmount ? null : `Weekly claim must match the configured ${configuredAmount} contribution.`;
}
