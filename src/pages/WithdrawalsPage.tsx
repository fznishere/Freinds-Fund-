import { useEffect, useState, type FormEvent } from 'react';
import { ArrowDownToLine, Check, CircleX, CreditCard, Landmark, RefreshCw, WalletCards } from 'lucide-react';
import { formatINR } from '../constants/config';
import { useAuth } from '../context';
import type { UserProfile, WithdrawalMethod, WithdrawalRequest, WithdrawalSetting } from '../types';
import { AlertMessage, BusyState, EmptyState, PageHeading, StatusBadge } from '../components';
import { listMembers } from '../services/members';
import { approveWithdrawal, cancelWithdrawal, getWithdrawalSetting, listWithdrawalRequests, listWithdrawalSettings, markWithdrawalPaid, rejectWithdrawal, setMemberWithdrawableBalance, submitWithdrawalRequest } from '../services/withdrawals';

const dateLabel = (value: WithdrawalRequest['createdAt']) => value?.toDate ? value.toDate().toLocaleString('en-IN') : 'Just now';
const statusTone = (status: WithdrawalRequest['status']): 'ok' | 'pending' | 'late' | 'neutral' => status === 'paid' || status === 'approved' ? 'ok' : status === 'rejected' ? 'late' : status === 'pending' ? 'pending' : 'neutral';

function WithdrawalDetails({ request, admin = false }: { request: WithdrawalRequest; admin?: boolean }) {
  return <div className="withdrawal-details"><span>{request.method === 'bank' ? 'Bank account' : 'UPI'} · {request.holderName}</span>{admin && <span>{request.method === 'bank' ? `${request.accountNumber} · ${request.ifsc}` : request.upiId}</span>}</div>;
}

function MemberWithdrawals() {
  const { profile } = useAuth();
  const [setting, setSetting] = useState<WithdrawalSetting | null>(null);
  const [requests, setRequests] = useState<WithdrawalRequest[]>([]);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<WithdrawalMethod>('bank');
  const [holderName, setHolderName] = useState(profile?.fullName ?? '');
  const [accountNumber, setAccountNumber] = useState('');
  const [confirmAccountNumber, setConfirmAccountNumber] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [upiId, setUpiId] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const reload = async () => {
    if (!profile?.uid) return;
    setLoading(true); setError('');
    try { const [nextSetting, nextRequests] = await Promise.all([getWithdrawalSetting(profile.uid), listWithdrawalRequests(profile.uid, false)]); setSetting(nextSetting); setRequests(nextRequests); }
    catch (e) { setError(e instanceof Error ? e.message : 'Withdrawal records could not be loaded.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void reload(); }, [profile?.uid]);
  const available = Math.max(0, Number(setting?.availableBalance ?? 0) - Number(setting?.reservedBalance ?? 0));

  const submit = async (event: FormEvent) => {
    event.preventDefault(); if (!profile) return;
    setBusy(true); setError(''); setMessage('');
    try { await submitWithdrawalRequest(profile, { amount: Number(amount), method, holderName, accountNumber, confirmAccountNumber, ifsc, upiId }); setAmount(''); setAccountNumber(''); setConfirmAccountNumber(''); setIfsc(''); setUpiId(''); setMessage('Withdrawal request submitted successfully. Waiting for Admin approval.'); await reload(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Withdrawal request could not be submitted.'); }
    finally { setBusy(false); }
  };
  const cancel = async (id: string) => { if (!profile) return; setBusy(true); setError(''); try { await cancelWithdrawal(id, profile); await reload(); } catch (e) { setError(e instanceof Error ? e.message : 'Request could not be cancelled.'); } finally { setBusy(false); } };

  if (loading) return <BusyState label="Loading withdrawal settings…" />;
  return <>
    <PageHeading title="Withdrawal" subtitle="Request a payout from your Admin-configured withdrawable balance." action={<button className="button button--quiet button--small" onClick={() => void reload()}><RefreshCw size={14} />Refresh</button>} />
    {error && <AlertMessage>{error}</AlertMessage>}{message && <AlertMessage kind="success">{message}</AlertMessage>}
    <section className="withdrawal-balance-card"><div><p className="eyebrow">AVAILABLE TO WITHDRAW</p><strong>{formatINR(available)}</strong><span>Admin-controlled balance · pending requests are reserved</span></div><WalletCards size={32} /></section>
    <form className="panel withdrawal-form" onSubmit={(event) => void submit(event)}>
      <div className="panel-heading"><div><h2>New withdrawal request</h2><p>Approval confirms the request only; the Admin marks it paid after the actual payout.</p></div><ArrowDownToLine size={20} color="#5ce1ff" /></div>
      <div className="form-grid">
        <label className="field">Amount (₹)<input required type="number" min="0.01" step="0.01" max={available} value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0.00" /></label>
        <label className="field">Withdrawal method<select value={method} onChange={(event) => setMethod(event.target.value as WithdrawalMethod)}><option value="bank">Bank Account</option><option value="upi">UPI</option></select></label>
        <label className="field span-two">Account / UPI holder name<input required maxLength={100} value={holderName} onChange={(event) => setHolderName(event.target.value)} /></label>
        {method === 'bank' ? <>
          <label className="field">Bank account number<input required inputMode="numeric" maxLength={24} value={accountNumber} onChange={(event) => setAccountNumber(event.target.value.replace(/\D/g, ''))} /></label>
          <label className="field">Confirm account number<input required inputMode="numeric" maxLength={24} value={confirmAccountNumber} onChange={(event) => setConfirmAccountNumber(event.target.value.replace(/\D/g, ''))} /></label>
          <label className="field">IFSC code<input required maxLength={11} autoCapitalize="characters" value={ifsc} onChange={(event) => setIfsc(event.target.value.toUpperCase().replace(/\s/g, ''))} placeholder="ABCD0123456" /></label>
        </> : <label className="field span-two">UPI ID<input required maxLength={120} autoCapitalize="none" value={upiId} onChange={(event) => setUpiId(event.target.value.toLowerCase().replace(/\s/g, ''))} placeholder="name@bank" /></label>}
        <div className="span-two dialog-actions"><button className="button button--gold" disabled={busy || available <= 0}>{busy ? 'Submitting…' : 'Submit withdrawal request'}</button></div>
      </div>
    </form>
    <section className="panel"><div className="panel-heading"><div><h2>Withdrawal history</h2><p>Your request status and Admin notes.</p></div></div>{requests.length ? <div className="card-list">{requests.map((request) => <article className="withdrawal-row" key={request.id}><div className="list-row__main"><strong>{formatINR(request.amount)} · {request.method === 'bank' ? 'Bank' : 'UPI'}</strong><span>{dateLabel(request.createdAt)} · <WithdrawalDetails request={request} /></span>{request.rejectionReason && <small className="field-error">{request.rejectionReason}</small>}</div><div className="withdrawal-row__actions"><StatusBadge tone={statusTone(request.status)}>{request.status.toUpperCase()}</StatusBadge>{request.status === 'pending' && <button className="button button--quiet button--small" disabled={busy} onClick={() => void cancel(request.id, )}>Cancel</button>}</div></article>)}</div> : <EmptyState title="No withdrawal requests" note="Your approved Admin balance will appear above when configured." icon={<ArrowDownToLine size={20} />} />}</section>
  </>;
}

function AdminWithdrawals() {
  const { profile } = useAuth();
  const [members, setMembers] = useState<UserProfile[]>([]);
  const [settings, setSettings] = useState<WithdrawalSetting[]>([]);
  const [requests, setRequests] = useState<WithdrawalRequest[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const reload = async () => { setLoading(true); setError(''); try { const [memberRows, settingRows, requestRows] = await Promise.all([listMembers(), listWithdrawalSettings(), listWithdrawalRequests('', true)]); setMembers(memberRows.filter((member) => member.role === 'member')); setSettings(settingRows); setRequests(requestRows); } catch (e) { setError(e instanceof Error ? e.message : 'Withdrawal management could not be loaded.'); } finally { setLoading(false); } };
  useEffect(() => { void reload(); }, []);
  const settingFor = (member: UserProfile) => settings.find((row) => row.memberUid === member.uid);
  const adjust = async (member: UserProfile) => { if (!profile) return; const amount = values[member.uid ?? ''] ?? String(settingFor(member)?.availableBalance ?? 0); const reason = reasons[member.uid ?? ''] ?? ''; setBusyId(member.uid ?? member.email); setError(''); setMessage(''); try { await setMemberWithdrawableBalance(member, Number(amount), reason, profile.email); setMessage(`Withdrawable balance updated for ${member.fullName}.`); await reload(); } catch (e) { setError(e instanceof Error ? e.message : 'Balance adjustment could not be saved.'); } finally { setBusyId(''); } };
  const act = async (request: WithdrawalRequest, action: 'approve' | 'reject' | 'paid') => { if (!profile) return; setBusyId(request.id); setError(''); setMessage(''); try { if (action === 'approve') await approveWithdrawal(request.id, profile.email); else if (action === 'paid') await markWithdrawalPaid(request.id, profile.email); else await rejectWithdrawal(request.id, profile.email, reasons[request.id] ?? ''); setMessage('Withdrawal request updated.'); await reload(); } catch (e) { setError(e instanceof Error ? e.message : 'Withdrawal request could not be updated.'); } finally { setBusyId(''); } };
  if (loading) return <BusyState label="Loading Admin withdrawal controls…" />;
  return <>
    <PageHeading title="Withdrawal management" subtitle="Set each member’s fixed withdrawable balance and process payouts." action={<button className="button button--quiet button--small" onClick={() => void reload()}><RefreshCw size={14} />Refresh</button>} />
    {error && <AlertMessage>{error}</AlertMessage>}{message && <AlertMessage kind="success">{message}</AlertMessage>}
    <section className="panel"><div className="panel-heading"><div><h2>Member withdrawal settings</h2><p>Adjustments require a reason and never change weekly contributions or ledger balance.</p></div><Landmark size={20} color="#5ce1ff" /></div><div className="card-list">{members.map((member) => { const setting = settingFor(member); const key = member.uid ?? member.email; return <article className="admin-withdrawal-member" key={member.email}><div className="list-row__main"><strong>{member.fullName}</strong><span>{member.memberId} · {member.email}</span><small>Reserved: {formatINR(setting?.reservedBalance ?? 0)} · usable: {formatINR(Math.max(0, Number(setting?.availableBalance ?? 0) - Number(setting?.reservedBalance ?? 0)))}</small></div><div className="admin-withdrawal-controls"><input aria-label={`Withdrawable balance for ${member.fullName}`} type="number" min="0" step="0.01" value={values[key] ?? String(setting?.availableBalance ?? 0)} onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))} placeholder="Balance" /><input aria-label={`Reason for ${member.fullName}`} maxLength={240} value={reasons[key] ?? ''} onChange={(event) => setReasons((current) => ({ ...current, [key]: event.target.value }))} placeholder="Required adjustment reason" /><button className="button button--gold button--small" disabled={busyId === key} onClick={() => void adjust(member)}><CreditCard size={14} />{busyId === key ? 'Saving…' : 'Save balance'}</button></div></article>; })}</div></section>
    <section className="panel"><div className="panel-heading"><div><h2>Withdrawal requests</h2><p>Approval deducts the fixed balance once. Mark PAID only after the actual payout.</p></div></div>{requests.length ? <div className="card-list">{requests.map((request) => <article className="withdrawal-row" key={request.id}><div className="list-row__main"><strong>{request.memberName} · {formatINR(request.amount)}</strong><span>{request.memberId} · {dateLabel(request.createdAt)} · <WithdrawalDetails request={request} admin /></span>{request.status === 'pending' || request.status === 'approved' ? <input className="withdrawal-reason-input" maxLength={240} value={reasons[request.id] ?? ''} onChange={(event) => setReasons((current) => ({ ...current, [request.id]: event.target.value }))} placeholder={request.status === 'pending' ? 'Rejection reason (optional)' : 'Optional note'} /> : null}</div><div className="withdrawal-row__actions"><StatusBadge tone={statusTone(request.status)}>{request.status.toUpperCase()}</StatusBadge>{request.status === 'pending' && <><button className="button button--gold button--small" disabled={busyId === request.id} onClick={() => void act(request, 'approve')}><Check size={13} />Approve</button><button className="button button--danger button--small" disabled={busyId === request.id} onClick={() => void act(request, 'reject')}><CircleX size={13} />Reject</button></>}{request.status === 'approved' && <button className="button button--gold button--small" disabled={busyId === request.id} onClick={() => void act(request, 'paid')}>Mark PAID</button>}</div></article>)}</div> : <EmptyState title="No withdrawal requests" note="New member requests will appear here." icon={<ArrowDownToLine size={20} />} />}</section>
  </>;
}

export function WithdrawalsPage() {
  const { profile } = useAuth();
  return profile?.role === 'admin' ? <AdminWithdrawals /> : <MemberWithdrawals />;
}
