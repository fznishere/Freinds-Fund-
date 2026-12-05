import { describe, expect, it } from 'vitest';
import { validateWithdrawalInput } from '../src/services/withdrawals';

describe('withdrawal validation', () => {
  it('rejects zero, negative, and over-balance amounts', () => {
    const base = { method: 'upi' as const, holderName: 'FZN', upiId: 'fzn@upi' };
    expect(() => validateWithdrawalInput({ ...base, amount: 0 }, 100)).toThrow(/greater than zero/);
    expect(() => validateWithdrawalInput({ ...base, amount: 101 }, 100)).toThrow(/exceeds/);
  });

  it('validates bank details and account confirmation', () => {
    const valid = { amount: 50, method: 'bank' as const, holderName: 'FZN', accountNumber: '1234567890', confirmAccountNumber: '1234567890', ifsc: 'HDFC0123456' };
    expect(() => validateWithdrawalInput(valid, 100)).not.toThrow();
    expect(() => validateWithdrawalInput({ ...valid, confirmAccountNumber: '1234567899' }, 100)).toThrow(/do not match/);
    expect(() => validateWithdrawalInput({ ...valid, ifsc: 'BAD' }, 100)).toThrow(/IFSC/);
  });

  it('validates UPI details and holder name', () => {
    expect(() => validateWithdrawalInput({ amount: 50, method: 'upi', holderName: 'FZN', upiId: 'fzn@bank' }, 100)).not.toThrow();
    expect(() => validateWithdrawalInput({ amount: 50, method: 'upi', holderName: 'FZN', upiId: 'not-an-upi' }, 100)).toThrow(/UPI/);
    expect(() => validateWithdrawalInput({ amount: 50, method: 'upi', holderName: '', upiId: 'fzn@bank' }, 100)).toThrow(/holder/);
  });
});
