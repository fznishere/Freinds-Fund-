import type { FundSettings } from '../constants/config';

export function normalizedEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function normalizedUsername(username: string): string {
  return username.trim().toLowerCase();
}

export function validateMemberInput(input: {
  fullName: string;
  phone: string;
  email: string;
  username: string;
}): string | null {
  if (!input.fullName.trim()) return 'Enter the member’s full name.';
  if (!/^[+0-9()\s-]{7,20}$/.test(input.phone.trim())) return 'Enter a valid phone number.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail(input.email))) return 'Enter a valid email address.';
  if (!/^[a-zA-Z0-9._-]{3,24}$/.test(input.username.trim())) return 'Username must be 3–24 letters, numbers, dots, underscores or hyphens.';
  return null;
}

export function validateAmount(amount: number, maximum: number): string | null {
  if (!Number.isFinite(amount) || amount <= 0) return 'Amount must be greater than zero.';
  if (amount > maximum) return `Amount cannot be more than ₹${maximum.toLocaleString('en-IN')}.`;
  return null;
}

export function validateLoanInput(amount: number, reason: string, settings: FundSettings): string | null {
  const amountError = validateAmount(amount, settings.MAX_LOAN);
  if (amountError) return amountError;
  if (!reason.trim()) return 'Add a short reason for the loan request.';
  return null;
}

export function validateSettingsUpdate(
  current: FundSettings,
  next: FundSettings,
): string | null {
  for (const [label, value] of Object.entries(next)) {
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
      return `${label} must be a whole number of zero or more.`;
    }
  }
  if (next.MAX_MEMBERS < current.activeMemberCount) {
    return `MAX_MEMBERS cannot be lower than the ${current.activeMemberCount} active members.`;
  }
  if (next.WEEKLY_CONTRIBUTION < 1) return 'Weekly contribution must be at least one rupee.';
  if (next.MAX_LOAN < 1) return 'Maximum loan must be at least one rupee.';
  if (next.WITNESSES_REQUIRED < 1) return 'At least one witness is required.';
  if (next.REPAYMENT_DAYS < 1) return 'Repayment days must be at least 1.';
  return null;
}
