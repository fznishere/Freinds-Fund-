import { useEffect, useState, type FormEvent } from 'react';
import { ArrowUpRight, Building2, CreditCard, Wallet } from 'lucide-react';
import { formatINR } from '../constants/config';
import type { MemberWithdrawalBalance, UserProfile, Withdrawal, WithdrawalMethod, WithdrawalSettings } from '../types';
import { loadMemberWithdrawalBalance, listWithdrawals, submitWithdrawal } from '../services/withdrawals';
import { AlertMessage, EmptyState, StatusBadge } from '../components';

function statusTone(status: Withdrawal['status']): 'ok' | 'pending' | 'late' | 'neutral' {
  if (status === 'PAID') return 'ok';
  if (status === 'REJECTED' || status === 'CANCELLED') return 'late';
  if (status === 'APPROVED') return 'neutral';
  return 'pending';
}

export function WithdrawalPanel({ profile, settings }: { profile: UserProfile; settings: WithdrawalSettings }) {
  const [balance, setBalance] = useState<MemberWithdrawalBalance | null>(null);
  const [history, setHistory] = useState<Withdrawal[]>([]);
  const [method, setMethod] = useState<WithdrawalMethod>(settings.bankEnabled ? 'bank' : 'upi');
  const [amount, setAmount] = useState('');
  const [holderName, setHolderName] = useState(profile.fullName);
  const [accountNumber, setAccountNumber] = useState('');
  const [confirmAccountNumber, setConfirmAccountNumber] = useState('');
  const [ifscCode, setIfscCode] = useState('');
  const [upiId, setUpiId] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const refresh = async () => {
    if (!profile.uid) return;
    setLoading(true);
    try { setBalance(await loadMemberWithdrawalBalance(profile.uid)); setHistory(await listWithdrawals(profile.uid, false)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Withdrawal details could not be loaded.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void refresh(); }, [profile.uid]);

  const submit = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      if (method === 'bank' && accountNumber !== confirmAccountNumber) throw new Error('Account numbers do not match.');
      await submitWithdrawal({ member: profile, amount: Number(amount), method, holderName, accountNumber, confirmAccountNumber, ifscCode, upiId });
      setAmount(''); setAccountNumber(''); setConfirmAccountNumber(''); setIfscCode(''); setUpiId('');
      setMessage('Withdrawal request submitted successfully. Waiting for Admin approval.'); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'Withdrawal request could not be submitted.'); }
    finally { setBusy(false); }
  };

  if (!settings.enabled) return <section className="panel withdrawal-card"><div className="panel-heading"><div><h2>Withdrawal</h2><p>Withdrawals are currently disabled by the Admin.</p></div><Wallet size={19} /></div></section>;
  const available = Math.max(0, (balance?.assignedBalance ?? 0) - (balance?.reservedBalance ?? 0));
  return <section className="panel withdrawal-card">
    <div className="panel-heading"><div><p className="eyebrow">MEMBER PAYOUT</p><h2>Withdrawal</h2><p>Admin-controlled balance. No automatic balance is created from contributions or UTR payments.</p></div><ArrowUpRight size={20} color="#5ce1ff" /></div>
    {error && <AlertMessage>{error}</AlertMessage>}{message && <AlertMessage kind="success">{message}</AlertMessage>}
    <div className="withdrawal-balance-grid"><div><span>Available balance</span><strong>{formatINR(available)}</strong></div><div><span>Reserved</span><strong>{formatINR(balance?.reservedBalance ?? 0)}</strong></div><div><span>Paid total</span><strong>{formatINR(balance?.paidTotal ?? 0)}</strong></div></div>
    {balance?.eligible === false ? <AlertMessage>Withdrawal access is disabled for this member. Contact the Admin.</AlertMessage> : <form className="withdrawal-form" onSubmit={(event) => void submit(event)}>
      <label>Withdrawal amount (₹)<input type="number" min="0.01" step="0.01" max={available} required value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="Any positive amount" /></label>
      <div className="withdrawal-methods"><button type="button" className={`method-card ${method === 'bank' ? 'is-selected' : ''}`} disabled={!settings.bankEnabled} onClick={() => setMethod('bank')}><Building2 size={18} /><strong>Bank Account</strong><small>{settings.bankEnabled ? 'Account + IFSC' : 'Disabled'}</small></button><button type="button" className={`method-card ${method === 'upi' ? 'is-selected' : ''}`} disabled={!settings.upiEnabled} onClick={() => setMethod('upi')}><CreditCard size={18} /><strong>UPI</strong><small>{settings.upiEnabled ? 'Fast payout details' : 'Disabled'}</small></button></div>
      <label>Account / UPI holder name<input required maxLength={100} value={holderName} onChange={(event) => setHolderName(event.target.value)} /></label>
      {method === 'bank' ? <div className="form-grid"><label>Bank account number<input required inputMode="numeric" value={accountNumber} onChange={(event) => setAccountNumber(event.target.value.replace(/\D/g, ''))} /></label><label>Confirm account number<input required inputMode="numeric" value={confirmAccountNumber} onChange={(event) => setConfirmAccountNumber(event.target.value.replace(/\D/g, ''))} /></label><label>IFSC code<input required maxLength={11} autoCapitalize="characters" value={ifscCode} onChange={(event) => setIfscCode(event.target.value.toUpperCase())} placeholder="ABCD0123456" /></label></div> : <label>UPI ID<input required autoCapitalize="none" autoCorrect="off" value={upiId} onChange={(event) => setUpiId(event.target.value.toLowerCase())} placeholder="name@bank" /></label>}
      <button className="button button--gold" disabled={busy || loading || available <= 0}>{busy ? 'Submitting…' : 'Submit withdrawal request'}</button>
    </form>}
    <div className="panel-heading withdrawal-history-heading"><div><h3>Withdrawal history</h3><p>Every request remains visible with its current status.</p></div></div>
    {loading ? <div className="busy-state">Loading withdrawal history…</div> : history.length ? <div className="card-list">{history.map((item) => <div className="list-row" key={item.id}><div className="list-row__main"><strong>{formatINR(item.amount)} · {item.method === 'bank' ? 'Bank account' : 'UPI'}</strong><span>{item.createdAt?.toDate().toLocaleString('en-IN') ?? 'Submitted'}{item.rejectionReason ? ` · ${item.rejectionReason}` : ''}</span></div><StatusBadge tone={statusTone(item.status)}>{item.status}</StatusBadge></div>)}</div> : <EmptyState title="No withdrawal requests" note="Your submitted requests will appear here." />}
  </section>;
}
