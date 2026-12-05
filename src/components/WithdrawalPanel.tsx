import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Banknote, Copy, WalletCards } from 'lucide-react';
import { formatINR } from '../constants/config';
import type { LedgerTransaction, LoanRecord, UserProfile, WithdrawalRequest } from '../types';
import { AlertMessage, EmptyState, StatusBadge } from '../components';
import { createWithdrawalRequest, listWithdrawalRequests, type WithdrawalInput } from '../services/withdrawals';

export function calculateWithdrawableAmount(transactions: LedgerTransaction[], requests: WithdrawalRequest[], loans: LoanRecord[]): number {
  const verifiedContributions = transactions.filter((row) => row.type === 'weekly').reduce((sum, row) => sum + Number(row.amount), 0);
  const approvedWithdrawals = requests.filter((row) => ['approved', 'completed'].includes(row.status)).reduce((sum, row) => sum + row.amount, 0);
  const pendingWithdrawals = requests.filter((row) => row.status === 'pending').reduce((sum, row) => sum + row.amount, 0);
  const outstandingLoanDue = loans.filter((row) => row.status === 'active').reduce((sum, row) => sum + Number(row.remainingAmount ?? row.amount), 0);
  return Math.max(0, verifiedContributions - approvedWithdrawals - pendingWithdrawals - outstandingLoanDue);
}

export function WithdrawalPanel({ profile, transactions, loans }: { profile: UserProfile; transactions: LedgerTransaction[]; loans: LoanRecord[] }) {
  const [requests, setRequests] = useState<WithdrawalRequest[]>([]);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'upi' | 'bank'>('upi');
  const [upiId, setUpiId] = useState(''); const [accountNumber, setAccountNumber] = useState(''); const [confirmAccountNumber, setConfirmAccountNumber] = useState(''); const [ifsc, setIfsc] = useState('');
  const [accountHolderName, setAccountHolderName] = useState(profile.fullName); const [note, setNote] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [message, setMessage] = useState('');
  const reload = async () => { if (profile.uid) setRequests(await listWithdrawalRequests(profile.uid, false)); };
  useEffect(() => { void reload().catch((issue) => setError(issue instanceof Error ? issue.message : 'Withdrawal history could not be loaded.')); }, [profile.uid]);
  const available = useMemo(() => calculateWithdrawableAmount(transactions, requests, loans), [transactions, requests, loans]);
  const pending = requests.some((row) => row.status === 'pending');
  const submit = async (event: FormEvent) => { event.preventDefault(); setBusy(true); setError(''); setMessage(''); const input: WithdrawalInput = { amount: Number(amount), method, upiId, accountNumber, confirmAccountNumber, ifsc, accountHolderName, note }; try { await createWithdrawalRequest(profile, input, available); setAmount(''); setNote(''); await reload(); setMessage('Withdrawal request submitted to Admin.'); } catch (issue) { setError(issue instanceof Error ? issue.message : 'Withdrawal request could not be submitted.'); } finally { setBusy(false); } };
  const copy = async (value: string) => { try { await navigator.clipboard.writeText(value); setMessage('Details copied.'); } catch { setMessage('Clipboard unavailable.'); } };
  return <div className="withdrawal-panel">
    <section className="panel withdrawal-balance"><div className="panel-heading"><div><p className="eyebrow">WITHDRAWABLE BALANCE</p><h2>{formatINR(available)}</h2><p>Verified contributions − approved withdrawals − pending requests − outstanding loan due.</p></div><WalletCards size={24} color="#5ce1ff" /></div></section>
    {error && <AlertMessage>{error}</AlertMessage>}{message && <AlertMessage kind="success">{message}</AlertMessage>}
    <section className="panel"><div className="panel-heading"><div><h2>Request withdrawal</h2><p>Members payees are handled manually by the Admin. One pending request at a time.</p></div><Banknote size={20} color="#5ce1ff" /></div>
      <form className="form-stack" onSubmit={(event) => void submit(event)}>
        <label>Amount<input required type="number" min="1" step="0.01" max={available} value={amount} onChange={(event) => setAmount(event.target.value)} disabled={pending} /></label>
        <label>Payout method<select value={method} onChange={(event) => setMethod(event.target.value as 'upi' | 'bank')} disabled={pending}><option value="upi">UPI ID</option><option value="bank">Bank account</option></select></label>
        {method === 'upi' ? <label>UPI ID<input required value={upiId} onChange={(event) => setUpiId(event.target.value)} placeholder="name@bank" disabled={pending} /></label> : <><label>Account number<input required inputMode="numeric" value={accountNumber} onChange={(event) => setAccountNumber(event.target.value.replace(/\D/g, '').slice(0, 18))} disabled={pending} /></label><label>Confirm account number<input required inputMode="numeric" value={confirmAccountNumber} onChange={(event) => setConfirmAccountNumber(event.target.value.replace(/\D/g, '').slice(0, 18))} disabled={pending} /></label><label>IFSC<input required value={ifsc} onChange={(event) => setIfsc(event.target.value.toUpperCase().slice(0, 11))} disabled={pending} /></label></>}
        <label>Account holder name<input required minLength={2} maxLength={100} value={accountHolderName} onChange={(event) => setAccountHolderName(event.target.value)} disabled={pending} /></label>
        <label>Optional note<textarea maxLength={240} value={note} onChange={(event) => setNote(event.target.value)} disabled={pending} /></label>
        <button className="button button--gold button--full" disabled={busy || pending || available <= 0}>{busy ? 'Submitting…' : pending ? 'Pending request already exists' : 'Submit withdrawal request'}</button>
      </form>
    </section>
    <section className="panel"><div className="panel-heading"><div><h2>Withdrawal history</h2><p>Your payout details are private to you and the Admin.</p></div></div>{requests.length ? <div className="card-list">{requests.map((row) => <article className="list-row" key={row.id}><div className="list-row__main"><strong>{formatINR(row.amount)} · {row.method.toUpperCase()}</strong><span>{row.method === 'upi' ? row.upiId : `A/C ending ${row.accountNumber.slice(-4)} · ${row.ifsc}`}</span>{row.rejectionReason && <span>Reason: {row.rejectionReason}</span>}</div><StatusBadge tone={row.status === 'approved' || row.status === 'completed' ? 'ok' : row.status === 'rejected' ? 'late' : 'pending'}>{row.status.toUpperCase()}</StatusBadge>{row.method === 'upi' && <button className="icon-button" type="button" aria-label="Copy UPI ID" onClick={() => void copy(row.upiId)}><Copy size={15} /></button>}</article>)}</div> : <EmptyState title="No withdrawal requests" note="Your approved withdrawable balance can be requested here." />}</section>
  </div>;
}
