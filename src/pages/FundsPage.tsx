import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDownToLine, ArrowUpFromLine, CircleAlert } from 'lucide-react';
import { formatINR } from '../constants/config';
import { useAuth } from '../context';
import type { WithdrawalRequest } from '../types';
import { AlertMessage, BusyState, EmptyState, PageHeading, StatusBadge } from '../components';
import { createWithdrawalRequest, getWithdrawalOverview, listWithdrawalRequests, reviewWithdrawalRequest } from '../services/withdrawals';

export function FundsPage() {
  const { profile } = useAuth();
  const [rows, setRows] = useState<WithdrawalRequest[]>([]);
  const [balance, setBalance] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'upi' | 'bank'>('upi');
  const [payoutName, setPayoutName] = useState('');
  const [payoutAddress, setPayoutAddress] = useState('');
  const [reason, setReason] = useState('');
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [reviewAction, setReviewAction] = useState<Record<string, 'approved' | 'rejected'>>({});
  const admin = profile?.role === 'admin';

  const refresh = async () => {
    if (!profile) return;
    try {
      if (admin) { setRows(await listWithdrawalRequests(true)); }
      else { const overview = await getWithdrawalOverview(profile); setRows(overview.requests); setBalance(overview.balance); }
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Funds could not be loaded.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void refresh(); }, [profile?.uid, profile?.role]);

  const submit = async (event: FormEvent) => {
    event.preventDefault(); if (!profile || admin) return;
    setBusy(true); setError(''); setMessage('');
    try {
      await createWithdrawalRequest(profile, { amount: Number(amount), payoutMethod: method, payoutName, payoutAddress, reason });
      setAmount(''); setPayoutName(''); setPayoutAddress(''); setReason('');
      setMessage('Withdrawal request submitted. An Admin will review it and arrange payment outside the app.'); await refresh();
    } catch (issue) { setError(issue instanceof Error ? issue.message : 'Request could not be submitted.'); }
    finally { setBusy(false); }
  };
  const review = async (request: WithdrawalRequest) => {
    if (!profile) return;
    const decision = reviewAction[request.id] ?? 'approved';
    setBusy(true); setError(''); setMessage('');
    try { await reviewWithdrawalRequest(request, decision, profile.email, reviewNotes[request.id] ?? ''); setMessage(`Withdrawal ${decision}. The decision and ledger record have been saved.`); await refresh(); }
    catch (issue) { setError(issue instanceof Error ? issue.message : 'Request could not be reviewed.'); }
    finally { setBusy(false); }
  };

  if (loading) return <BusyState label="Loading deposit and withdrawal details…" />;
  return <>
    <PageHeading title="Funds" subtitle={admin ? 'Review member withdrawal requests.' : 'Deposit through the existing payment flow or request a withdrawal.'} />
    {error && <AlertMessage>{error}</AlertMessage>}{message && <AlertMessage kind="success">{message}</AlertMessage>}
    {admin ? <section className="panel"><div className="panel-heading"><div><h2>Withdrawal requests</h2><p>Payments are performed externally by the Admin. Record a payout reference only after payment.</p></div></div>
      {rows.length === 0 ? <EmptyState title="No withdrawal requests" note="Member requests will appear here." /> : <div className="card-list">{rows.map((row) => <article className="list-row" key={row.id}><div className="list-row__main"><strong>{row.memberName} · {formatINR(row.amount)}</strong><span>{row.payoutMethod.toUpperCase()} · {row.payoutName} · {row.payoutAddress}</span><span>Reason: {row.reason}</span><StatusBadge tone={row.status === 'approved' ? 'ok' : row.status === 'rejected' ? 'late' : 'pending'}>{row.status}</StatusBadge>{row.payoutReference && <span>Reference: {row.payoutReference}</span>}{row.rejectReason && <span>Reason: {row.rejectReason}</span>}
        {row.status === 'pending' && <div className="form-stack"><select aria-label={`Decision for ${row.memberName}`} value={reviewAction[row.id] ?? 'approved'} onChange={(e) => setReviewAction((old) => ({ ...old, [row.id]: e.target.value as 'approved' | 'rejected' }))}><option value="approved">Approve after external payout</option><option value="rejected">Reject request</option></select><input aria-label={`Payout reference or rejection reason for ${row.memberName}`} value={reviewNotes[row.id] ?? ''} onChange={(e) => setReviewNotes((old) => ({ ...old, [row.id]: e.target.value }))} placeholder={(reviewAction[row.id] ?? 'approved') === 'approved' ? 'Payout reference (required)' : 'Rejection reason (required)'} maxLength={240} /><button className="button button--gold" disabled={busy || !(reviewNotes[row.id] ?? '').trim()} onClick={() => void review(row)}>{busy ? 'Saving…' : 'Record decision'}</button></div>}
      </div></article>)}</div>}</section> : <>
      <section className="panel"><div className="panel-heading"><div><h2>Deposit</h2><p>Submit an existing UPI payment claim for Admin verification.</p></div><ArrowDownToLine color="#5ce1ff" size={20} /></div><p className="muted">The app does not process payments or transfer money.</p><Link className="button button--gold" to="/pay">Open deposit / UPI claim flow</Link></section>
      <section className="panel"><div className="panel-heading"><div><h2>Withdraw</h2><p>Available after pending requests and outstanding active loan dues.</p></div><ArrowUpFromLine color="#5ce1ff" size={20} /></div><div className="stat-card"><span className="stat-card__label">Withdrawable balance</span><strong className="stat-card__value">{formatINR(balance)}</strong></div><div className="cash-disclosure"><CircleAlert size={16} /><span>Request only. The Admin pays externally. This app does not initiate a bank/UPI transfer. One pending request is allowed per member.</span></div>
        <form className="form-stack" onSubmit={(e) => void submit(e)}><label>Amount<input type="number" inputMode="decimal" min="0.01" step="0.01" max={balance} required value={amount} onChange={(e) => setAmount(e.target.value)} /></label><label>Payout method<select value={method} onChange={(e) => setMethod(e.target.value as 'upi' | 'bank')}><option value="upi">UPI ID</option><option value="bank">Bank details</option></select></label><label>Account holder / payee name<input required maxLength={100} value={payoutName} onChange={(e) => setPayoutName(e.target.value)} /></label><label>{method === 'upi' ? 'UPI ID' : 'Bank account details'}<input required maxLength={180} value={payoutAddress} onChange={(e) => setPayoutAddress(e.target.value)} placeholder={method === 'upi' ? 'name@bank' : 'Account number and IFSC'} /></label><label>Reason<textarea required minLength={4} maxLength={240} value={reason} onChange={(e) => setReason(e.target.value)} /></label><button className="button button--gold" disabled={busy || balance <= 0}>{busy ? 'Submitting…' : 'Submit withdrawal request'}</button></form>
      </section>
      <section className="panel"><h2>Your withdrawal history</h2>{rows.length === 0 ? <EmptyState title="No withdrawals yet" note="Your submitted requests and Admin decisions will appear here." /> : <div className="card-list">{rows.map((r) => <div className="list-row" key={r.id}><div className="list-row__main"><strong>{formatINR(r.amount)}</strong><span>Submitted {r.createdAt?.toDate().toLocaleString('en-IN') ?? 'recently'}</span>{r.payoutReference && <span>Payout reference: {r.payoutReference}</span>}{r.rejectReason && <span>Admin reason: {r.rejectReason}</span>}</div><StatusBadge tone={r.status === 'approved' ? 'ok' : r.status === 'rejected' ? 'late' : 'pending'}>{r.status}</StatusBadge></div>)}</div>}</section>
    </>}
  </>;
}
