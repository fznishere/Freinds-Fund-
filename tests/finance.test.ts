import { describe, expect, it } from 'vitest';
import { calculateFundBalance, calculateMemberWithdrawableBalance, calculatePenalty, deadlineStatus, indianWeekKey } from '../src/lib/finance';
import { validateAmount, validateLoanInput, validateMemberInput, validateSettingsUpdate } from '../src/lib/validation';
import { APP_CONFIG, formatINR } from '../src/constants/config';
import { validateUtr } from '../src/lib/upi';
import { MAX_HELP_DATA_URL_CHARS, MAX_HELP_FILE_BYTES, MAX_HELP_FILES, MAX_HELP_PHOTOS, MAX_HELP_PHOTO_BYTES, validateHelpAttachment, validateHelpAttachments, type HelpAttachment } from '../src/lib/help';
import { ensureNotificationPermission, notificationCapabilities, scheduleWeeklyReminder } from '../src/services/localNotifications';

const defaults = APP_CONFIG.defaultSettings;

describe('penalty calculation', () => {
  it('starts with the configured first penalty and increases by the configured step', () => {
    expect(calculatePenalty(0, defaults.PENALTY_FIRST, defaults.PENALTY_STEP)).toEqual({ delayNumber: 1, amount: defaults.PENALTY_FIRST });
    expect(calculatePenalty(1, defaults.PENALTY_FIRST, defaults.PENALTY_STEP)).toEqual({ delayNumber: 2, amount: defaults.PENALTY_FIRST + defaults.PENALTY_STEP });
    expect(calculatePenalty(2, defaults.PENALTY_FIRST, defaults.PENALTY_STEP)).toEqual({ delayNumber: 3, amount: defaults.PENALTY_FIRST + defaults.PENALTY_STEP * 2 });
  });
});

describe('ledger math', () => {
  it('adds cash received and subtracts loans given and reversals', () => {
    const result = calculateFundBalance([
      { type: 'weekly', amount: defaults.WEEKLY_CONTRIBUTION },
      { type: 'repayment', amount: defaults.WEEKLY_CONTRIBUTION },
      { type: 'penalty', amount: defaults.PENALTY_FIRST },
      { type: 'loan_given', amount: defaults.MAX_LOAN },
      { type: 'reversal', amount: defaults.PENALTY_STEP },
    ]);
    expect(result).toBe(defaults.WEEKLY_CONTRIBUTION * 2 + defaults.PENALTY_FIRST - defaults.MAX_LOAN - defaults.PENALTY_STEP);
  });
});

describe('member withdrawal eligibility', () => {
  it('uses weekly savings and subtracts reversals, withdrawals, pending requests, and active loans', () => {
    const balance = calculateMemberWithdrawableBalance([
      { type: 'weekly', amount: 500 }, { type: 'repayment', amount: 100 },
      { type: 'loan_given', amount: 200 }, { type: 'penalty', amount: 25 },
      { type: 'withdrawal', amount: 50 }, { type: 'reversal', amount: 25 },
    ], [{ amount: 75, status: 'pending' }, { amount: 20, status: 'rejected' }], [
      { status: 'active', amount: 120, remainingAmount: 80 }, { status: 'closed', amount: 30 },
    ]);
    expect(balance).toBe(270);
  });
  it('does not count loan disbursements, repayments, or penalties as withdrawable savings', () => {
    expect(calculateMemberWithdrawableBalance([
      { type: 'weekly', amount: 1000 }, { type: 'loan_given', amount: 500 },
      { type: 'repayment', amount: 100 }, { type: 'penalty', amount: 75 },
    ], [], [{ status: 'active', amount: 500, remainingAmount: 400 }])).toBe(600);
  });
  it('never exposes a negative balance and does not subtract approved requests twice', () => {
    expect(calculateMemberWithdrawableBalance([{ type: 'weekly', amount: 100 }], [{ amount: 80, status: 'approved' }], [{ status: 'active', amount: 200 }])).toBe(0);
    expect(calculateMemberWithdrawableBalance([{ type: 'weekly', amount: 500 }, { type: 'withdrawal', amount: 50 }], [{ amount: 50, status: 'approved' }], [])).toBe(450);
    expect(calculateMemberWithdrawableBalance([{ type: 'weekly', amount: 100 }], [], [])).toBe(100);
  });
});

describe('validation', () => {
  const settings = { ...defaults, activeMemberCount: 2 };
  it('rejects invalid amounts and loans over the configured maximum', () => {
    expect(validateAmount(0, settings.MAX_LOAN)).toBeTruthy();
    expect(validateLoanInput(settings.MAX_LOAN + 1, 'Emergency', settings)).toContain(formatINR(settings.MAX_LOAN));
    expect(validateLoanInput(settings.MAX_LOAN, 'Emergency', settings)).toBeNull();
  });
  it('validates member data and refuses to lower the member cap below current active count', () => {
    expect(validateMemberInput({ fullName: 'A', phone: '123', email: 'bad', username: 'x' })).toBeTruthy();
    expect(validateSettingsUpdate(settings, { ...settings, MAX_MEMBERS: settings.activeMemberCount - 1 })).toContain('active members');
  });
  it('uses a Monday week key for weekly contribution grouping', () => {
    expect(indianWeekKey(new Date(2026, 10, 12))).toBe('2026-11-09');
  });
  it('keeps a deadline valid through the due date and marks the next calendar day overdue', () => {
    const due = new Date(2026, 10, 12, 23, 59, 59, 999);
    expect(deadlineStatus(due, new Date(2026, 10, 12, 18))).toEqual({ daysLeft: 0, overdue: false });
    expect(deadlineStatus(due, new Date(2026, 10, 13, 9))).toEqual({ daysLeft: -1, overdue: true });
  });
});

describe('UPI and Help attachment validation', () => {
  it('accepts only a 12-digit UTR', () => {
    expect(validateUtr('123456789012')).toBeNull();
    expect(validateUtr('12345678901')).toBeTruthy();
    expect(validateUtr('12345678901x')).toBeTruthy();
  });

  it('rejects files at or above 500 KB and data URLs at or above the Firestore limit', () => {
    const dataUrl = 'data:application/pdf;base64,Zm9v';
    expect(validateHelpAttachment({ mimeType: 'application/pdf', size: MAX_HELP_FILE_BYTES - 1, dataUrl })).toBeNull();
    expect(validateHelpAttachment({ mimeType: 'application/pdf', size: MAX_HELP_FILE_BYTES, dataUrl })).toContain('500 KB');
    expect(validateHelpAttachment({ mimeType: 'application/pdf', size: 1, dataUrl: 'x'.repeat(MAX_HELP_DATA_URL_CHARS) })).toContain('too large');
  });

  it('caps requests at three compressed photos and one supported file', () => {
    const photo = (size: number): HelpAttachment => ({ name: 'photo.jpg', mimeType: 'image/jpeg', size, dataUrl: 'data:image/jpeg;base64,Zm9v', kind: 'photo' });
    const file = (): HelpAttachment => ({ name: 'receipt.pdf', mimeType: 'application/pdf', size: 128, dataUrl: 'data:application/pdf;base64,Zm9v', kind: 'file' });
    expect(validateHelpAttachments(Array.from({ length: MAX_HELP_PHOTOS }, () => photo(128)))).toBeNull();
    expect(validateHelpAttachments(Array.from({ length: MAX_HELP_PHOTOS + 1 }, () => photo(128)))).toContain('3 photos');
    expect(validateHelpAttachments(Array.from({ length: MAX_HELP_FILES }, file))).toBeNull();
    expect(validateHelpAttachments(Array.from({ length: MAX_HELP_FILES + 1 }, file))).toContain('1 file');
    expect(validateHelpAttachments([photo(MAX_HELP_PHOTO_BYTES + 1)])).toContain('350 KB');
  });
});

describe('notification permission safety', () => {
  it('does not claim local or remote notification capability in an unconfigured browser environment', async () => {
    const capabilities = notificationCapabilities();
    expect(capabilities.native).toBe(false);
    expect(capabilities.localAvailable).toBe(false);
    expect(capabilities.remotePushAvailable).toBe(false);
    await expect(ensureNotificationPermission()).resolves.toBe(false);
  });

  it('returns a clear error instead of crashing when local permission is unavailable', async () => {
    await expect(scheduleWeeklyReminder(1, 9, 0, 500)).rejects.toThrow('Notifications are unavailable or permission was not granted');
  });
});
